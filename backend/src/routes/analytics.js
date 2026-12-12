// /api/analytics routes (batch results from Spark SQL)
const express = require('express');
const { parseEnum, parseOptionalInt } = require('../middleware/validate');
const { badRequest } = require('../middleware/errorHandler');
const { GENRE_SORTS } = require('../repositories/analyticsRepo');
const { sendCached } = require('./cached');

function createAnalyticsRouter({ repos, cache, ttl }) {
  const router = express.Router();

  router.get('/genres', async (req, res) => {
    const sort = parseEnum(req.query.sort, 'sort', Object.keys(GENRE_SORTS), 'ratingCount');
    const data = await sendCached(res, cache, `analytics:genres:${sort}`, ttl.analytics, () =>
      repos.analytics.genres(sort),
    );
    res.json({ data });
  });

  router.get('/years', async (req, res) => {
    const from = parseOptionalInt(req.query.from, 'from', { min: 1800, max: 2100 });
    const to = parseOptionalInt(req.query.to, 'to', { min: 1800, max: 2100 });
    if (from !== undefined && to !== undefined && from > to) {
      throw badRequest('from must be <= to');
    }
    const data = await sendCached(res, cache, `analytics:years:${from ?? ''}:${to ?? ''}`, ttl.analytics, () =>
      repos.analytics.years({ from, to }),
    );
    res.json({ data });
  });

  return router;
}

module.exports = { createAnalyticsRouter };
