// Express app: middleware + routes (kept separate from server.js so tests can use it
// with fake repositories and no real MongoDB/Redis).
const express = require('express');
const { createCors } = require('./middleware/cors');
const { notFoundHandler, createErrorHandler } = require('./middleware/errorHandler');
const { createHealthRouter } = require('./routes/health');
const { createMoviesRouter } = require('./routes/movies');
const { createAnalyticsRouter } = require('./routes/analytics');
const { createBenchmarksRouter } = require('./routes/benchmarks');
const { createStreamingRouter } = require('./routes/streaming');
const { createDiscoverRouter } = require('./routes/discover');
const { createNoopCache } = require('./services/redisCache');
const { createStaticCatalog } = require('./services/catalog');

const DEFAULT_TTL = {
  movie: 3600, similar: 3600, movieList: 60, analytics: 600, benchmarks: 60, home: 60, trending: 5,
};

function createApp({
  repos,
  cache = createNoopCache(),
  catalog = createStaticCatalog(),
  checkMongo = async () => true,
  corsOrigin = '*',
  ttl = DEFAULT_TTL,
  logger = console,
}) {
  const app = express();
  app.disable('x-powered-by');

  app.use(createCors(corsOrigin));

  const deps = { repos, cache, ttl: { ...DEFAULT_TTL, ...ttl }, catalog };
  const api = express.Router();
  api.use('/health', createHealthRouter({ checkMongo, cache }));
  api.use('/movies', createMoviesRouter(deps));
  api.use('/analytics', createAnalyticsRouter(deps));
  api.use('/benchmarks', createBenchmarksRouter(deps));
  api.use('/', createStreamingRouter(deps)); // /trending, /alerts
  api.use('/', createDiscoverRouter(deps)); // /home, /tags, /cast
  app.use('/api', api);

  app.use(notFoundHandler);
  app.use(createErrorHandler({ logger }));
  return app;
}

module.exports = { createApp };
