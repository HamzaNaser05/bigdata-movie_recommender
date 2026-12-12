// /api/benchmarks routes (exact vs approximate algorithm runs)
const express = require('express');
const { parseIntParam, parseString } = require('../middleware/validate');
const { sendCached } = require('./cached');

function createBenchmarksRouter({ repos, cache, ttl }) {
  const router = express.Router();

  router.get('/', async (req, res) => {
    const algorithm = parseString(req.query.algorithm, 'algorithm', { maxLength: 50 });
    const limit = parseIntParam(req.query.limit, 'limit', { min: 1, max: 500, defaultValue: 100 });

    const key = `benchmarks:${JSON.stringify([algorithm ?? null, limit])}`;
    const data = await sendCached(res, cache, key, ttl.benchmarks, () =>
      repos.benchmarks.list({ algorithm, limit }),
    );
    res.json({ data });
  });

  return router;
}

module.exports = { createBenchmarksRouter };
