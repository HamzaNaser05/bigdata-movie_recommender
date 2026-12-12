// /api/trending and /api/alerts: results of the Spark streaming job.
const express = require('express');
const { parseIntParam } = require('../middleware/validate');
const { badRequest } = require('../middleware/errorHandler');
const { toMovieShort } = require('../utils/movieMapper');
const { sendCached } = require('./cached');

const iso = (d) => (d ? new Date(d).toISOString() : null);

// Trending rows with movie details attached; used by /trending and /home.
async function loadTrending(repos, limit) {
  const window = await repos.streaming.latestWindowTop(limit);
  if (!window) return { data: [], meta: { windowStart: null, windowEnd: null, updatedAt: null } };

  const moviesById = await repos.movies.findShortByIds(window.rows.map((r) => r.movieId));
  const data = window.rows
    .filter((r) => moviesById.has(r.movieId))
    .map((r, index) => ({
      rank: index + 1,
      ratingCount: r.ratingCount,
      averageRating: r.averageRating,
      approxDistinctUsers: r.approxDistinctUsers,
      movie: toMovieShort(moviesById.get(r.movieId)),
    }));
  const updatedAt = window.rows.reduce((latest, r) => (r.updatedAt > latest ? r.updatedAt : latest), null);
  return { data, meta: { windowStart: iso(window.windowStart), windowEnd: iso(window.windowEnd), updatedAt: iso(updatedAt) } };
}

function createStreamingRouter({ repos, cache, ttl }) {
  const router = express.Router();

  router.get('/trending', async (req, res) => {
    const limit = parseIntParam(req.query.limit, 'limit', { min: 1, max: 50, defaultValue: 10 });
    const body = await sendCached(res, cache, `trending:${limit}`, ttl.trending, () => loadTrending(repos, limit));
    res.json(body);
  });

  router.get('/alerts', async (req, res) => {
    const limit = parseIntParam(req.query.limit, 'limit', { min: 1, max: 200, defaultValue: 50 });
    let since;
    if (req.query.since !== undefined) {
      since = new Date(String(req.query.since));
      if (Number.isNaN(since.getTime())) throw badRequest('since must be an ISO 8601 date');
    }

    const key = `alerts:${since ? since.toISOString() : ''}:${limit}`;
    const body = await sendCached(res, cache, key, ttl.trending, async () => {
      const alerts = await repos.streaming.recentAlerts({ since, limit });
      const moviesById = await repos.movies.findShortByIds(alerts.map((a) => a.movieId));
      return {
        data: alerts.map((a) => ({
          movieId: a.movieId,
          windowStart: iso(a.windowStart),
          windowEnd: iso(a.windowEnd),
          ratingCount: a.ratingCount,
          averageRating: a.averageRating,
          createdAt: iso(a.createdAt),
          movie: moviesById.has(a.movieId) ? toMovieShort(moviesById.get(a.movieId)) : null,
        })),
      };
    });
    res.json(body);
  });

  return router;
}

module.exports = { createStreamingRouter, loadTrending };
