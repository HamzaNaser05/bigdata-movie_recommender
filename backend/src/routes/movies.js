// /api/movies routes
const express = require('express');
const { parseMovieId, parseOptionalInt, parseString, parseEnum } = require('../middleware/validate');
const { notFound } = require('../middleware/errorHandler');
const { parsePagination, paginationMeta } = require('../utils/pagination');
const { toMovieShort, toMovieFull } = require('../utils/movieMapper');
const { sendCached } = require('./cached');

const SORT_OPTIONS = ['relevance', 'popular', 'title', 'year', 'rating'];
// Short TTL for "LSH has nothing for this movie yet", so new results show up soon.
const EMPTY_SIMILAR_TTL = 60;

function createMoviesRouter({ repos, cache, ttl }) {
  const router = express.Router();

  router.get('/', async (req, res) => {
    const q = parseString(req.query.q, 'q', { maxLength: 100 });
    const genre = parseString(req.query.genre, 'genre', { maxLength: 50 });
    const tag = parseString(req.query.tag, 'tag', { maxLength: 100 });
    const cast = parseString(req.query.cast, 'cast', { maxLength: 100 });
    const year = parseOptionalInt(req.query.year, 'year', { min: 1800, max: 2100 });
    const sort = parseEnum(req.query.sort, 'sort', SORT_OPTIONS, 'relevance');
    const pagination = parsePagination(req.query);

    const key = `movies:list:${JSON.stringify([q, genre, tag, cast, year, sort, pagination.page, pagination.limit])}`;
    const body = await sendCached(res, cache, key, ttl.movieList, async () => {
      let movieIds;
      if (tag) {
        movieIds = await repos.movies.movieIdsWithTag(tag);
        if (movieIds.length === 0) return { data: [], meta: paginationMeta(pagination, 0) };
      }
      const { items, total } = await repos.movies.search({ q, genre, year, cast, movieIds, sort, ...pagination });
      return { data: items.map(toMovieShort), meta: paginationMeta(pagination, total) };
    });
    res.json(body);
  });

  router.get('/:id', async (req, res) => {
    const movieId = parseMovieId(req.params.id);

    const movie = await sendCached(res, cache, `movie:${movieId}`, ttl.movie, async () => {
      const found = await repos.movies.findById(movieId);
      return found ? toMovieFull(found.movie, found.tagsDoc) : null;
    });
    if (!movie) throw notFound(`Movie ${movieId} not found`);
    res.json({ data: movie });
  });

  router.get('/:id/similar', async (req, res) => {
    const movieId = parseMovieId(req.params.id);

    const ttlFor = (body) => (body.data.length === 0 ? EMPTY_SIMILAR_TTL : ttl.similar);
    const body = await sendCached(res, cache, `similar:${movieId}`, ttlFor, async () => {
      const rows = await repos.similarities.findForMovie(movieId);

      if (rows.length === 0) {
        return (await repos.movies.exists(movieId)) ? { data: [], meta: { generatedAt: null } } : null;
      }

      const moviesById = await repos.movies.findShortByIds(rows.map((r) => r.similarMovieId));
      const data = rows
        .filter((r) => moviesById.has(r.similarMovieId))
        .map((r) => ({
          rank: r.rank,
          similarityScore: r.similarityScore,
          movie: toMovieShort(moviesById.get(r.similarMovieId)),
        }));
      const generatedAt = rows.reduce(
        (latest, r) => (r.generatedAt > latest ? r.generatedAt : latest),
        rows[0].generatedAt,
      );
      return { data, meta: { generatedAt: generatedAt ? new Date(generatedAt).toISOString() : null } };
    });
    if (!body) throw notFound(`Movie ${movieId} not found`);
    res.json(body);
  });

  return router;
}

module.exports = { createMoviesRouter, SORT_OPTIONS };
