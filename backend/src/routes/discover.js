// Viewer-facing discovery: the home screen, tag suggestions and cast suggestions.
const express = require('express');
const { parseIntParam, parseString } = require('../middleware/validate');
const { badRequest } = require('../middleware/errorHandler');
const { toMovieShort, toMovieHero } = require('../utils/movieMapper');
const { loadTrending } = require('./streaming');
const { sendCached } = require('./cached');

const ROW_SIZE = 20;
const TRENDING_LIMIT = 10;
const HERO_COUNT = 5;
const GENRE_ROWS = ['Action', 'Comedy', 'Animation', 'Sci-Fi', 'Drama', 'Thriller', 'Horror', 'Romance', 'Crime', 'Documentary'];

const hasArt = (m) => Boolean(m.backdrop_path);

// Builds the home rows from the in-memory popularity ranking. Exported for tests.
function buildHome(topMovies, { trending, now = new Date() } = {}) {
  const withArt = topMovies.filter(hasArt);

  // Rotate the hero picks daily among the 40 most popular movies with art and an overview.
  const heroPool = withArt.filter((m) => m.overview).slice(0, 40);
  const day = Math.floor(now.getTime() / 86_400_000);
  const hero = heroPool.length
    ? Array.from({ length: Math.min(HERO_COUNT, heroPool.length) }, (_, i) => heroPool[(day * HERO_COUNT + i) % heroPool.length])
    : [];

  const rows = [];
  if (trending?.data.length) {
    rows.push({
      id: 'trending',
      title: 'Trending now',
      subtitle: 'Most rated in the latest 15-minute window',
      movies: trending.data.map((t) => ({ ...t.movie, rank: t.rank })),
    });
  }
  rows.push({ id: 'popular', title: 'Popular on MovieRec', movies: withArt.slice(0, ROW_SIZE).map(toMovieShort) });

  const recentFrom = now.getUTCFullYear() - 10;
  rows.push({
    id: 'recent',
    title: 'Recent hits',
    movies: withArt.filter((m) => m.year >= recentFrom).slice(0, ROW_SIZE).map(toMovieShort),
  });
  rows.push({
    id: 'acclaimed',
    title: 'Critically acclaimed',
    movies: withArt
      .slice(0, 1000)
      .filter((m) => m.vote_average !== null && m.vote_average !== undefined)
      .sort((a, b) => b.vote_average - a.vote_average)
      .slice(0, ROW_SIZE)
      .map(toMovieShort),
  });
  for (const genre of GENRE_ROWS) {
    rows.push({
      id: `genre:${genre}`,
      title: genre,
      genre,
      movies: withArt.filter((m) => m.genres?.includes(genre)).slice(0, ROW_SIZE).map(toMovieShort),
    });
  }

  return { hero: hero.map(toMovieHero), rows: rows.filter((r) => r.movies.length > 0) };
}

function createDiscoverRouter({ repos, cache, ttl, catalog }) {
  const router = express.Router();

  router.get('/home', async (_req, res) => {
    const body = await sendCached(res, cache, 'home', ttl.home, async () => {
      const trending = await loadTrending(repos, TRENDING_LIMIT);
      return { data: buildHome(catalog.topMovies(), { trending }) };
    });
    res.json(body);
  });

  router.get('/tags', async (req, res) => {
    const q = parseString(req.query.q, 'q', { maxLength: 50 }) ?? '';
    const limit = parseIntParam(req.query.limit, 'limit', { min: 1, max: 50, defaultValue: 10 });
    // In memory, no cache needed.
    res.json({ data: catalog.suggestTags(q, limit) });
  });

  router.get('/cast', async (req, res) => {
    const q = parseString(req.query.q, 'q', { maxLength: 50 });
    if (!q || q.length < 2) throw badRequest('q must have at least 2 characters');
    const limit = parseIntParam(req.query.limit, 'limit', { min: 1, max: 50, defaultValue: 10 });

    const data = await sendCached(res, cache, `cast:${q}:${limit}`, ttl.analytics, () =>
      repos.movies.suggestCast(q, limit),
    );
    res.json({ data });
  });

  return router;
}

module.exports = { createDiscoverRouter, buildHome, GENRE_ROWS };
