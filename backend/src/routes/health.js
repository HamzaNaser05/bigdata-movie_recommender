// /api/health: is MongoDB reachable, is Redis reachable?
const express = require('express');

function createHealthRouter({ checkMongo, cache }) {
  const router = express.Router();

  router.get('/', async (_req, res) => {
    const [mongoUp, redisUp] = await Promise.all([checkMongo(), cache.ping()]);
    const mongo = mongoUp ? 'up' : 'down';
    const redis = !cache.enabled ? 'disabled' : redisUp ? 'up' : 'down';

    let status = 'ok';
    if (!mongoUp) status = 'down';
    else if (redis === 'down') status = 'degraded';

    res.status(mongoUp ? 200 : 503).json({ status, mongo, redis });
  });

  return router;
}

module.exports = { createHealthRouter };
