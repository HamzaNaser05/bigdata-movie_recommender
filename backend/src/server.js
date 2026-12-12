// Entry point: connect to MongoDB and Redis, start HTTP, shut down cleanly.
const http = require('node:http');
const { loadConfig } = require('./config');
const { connectMongo, pingMongo } = require('./services/mongo');
const { connectRedis } = require('./services/redisCache');
const { createRepositories } = require('./repositories');
const { createApp } = require('./app');
const { createCatalog } = require('./services/catalog');

async function main() {
  const config = loadConfig();

  const { client: mongoClient, db } = await connectMongo(config);
  console.log(`[server] MongoDB connected (database "${config.mongoDatabase}")`);

  const cache = await connectRedis(config.redisUrl);

  // Popularity ranking and tag vocabulary, kept in memory (a few hundred ms to load).
  const catalog = createCatalog(db, { refreshMs: config.catalogRefreshMinutes * 60 * 1000 });
  await catalog.load();
  catalog.start();

  const app = createApp({
    repos: createRepositories(db, { catalog }),
    cache,
    catalog,
    checkMongo: () => pingMongo(db),
    corsOrigin: config.corsOrigin,
    ttl: config.cacheTtlSeconds,
  });

  // Plain http server so the WebSocket server (Phase 4) can share the port.
  const server = http.createServer(app);
  server.listen(config.port, () => {
    console.log(`[server] listening on http://localhost:${config.port}/api`);
  });

  let shuttingDown = false;
  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[server] ${signal} received, shutting down`);
    server.close();
    server.closeIdleConnections?.();
    catalog.stop();
    await Promise.allSettled([cache.close(), mongoClient.close()]);
    process.exit(0);
  }
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[server] failed to start:', err.message);
  process.exit(1);
});
