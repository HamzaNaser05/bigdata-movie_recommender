const http = require('node:http');
const { loadConfig } = require('./config');
const { connectMongo, pingMongo } = require('./services/mongo');
const { connectRedis } = require('./services/redisCache');
const { createRepositories } = require('./repositories');
const { createApp } = require('./app');
const { createCatalog } = require('./services/catalog');
const { startLiveUpdates } = require('./services/changeStream');
const { createKafkaMonitor } = require('./services/kafkaConsumer');

async function main() {
  const config = loadConfig();

  const { client: mongoClient, db } = await connectMongo(config);

  console.log(
      `[server] MongoDB connected (database "${config.mongoDatabase}")`
  );

  const cache = await connectRedis(config.redisUrl);

  const catalog = createCatalog(db, {
    refreshMs: config.catalogRefreshMinutes * 60 * 1000,
  });

  await catalog.load();
  catalog.start();

  const kafkaMonitor = createKafkaMonitor({
    brokers: (
        process.env.KAFKA_BOOTSTRAP_SERVERS || 'localhost:9094'
    ).split(',').map((broker) => broker.trim()).filter(Boolean),

    topic: process.env.KAFKA_TOPIC || 'movie-ratings',
  });

  const app = createApp({
    repos: createRepositories(db, { catalog }),
    cache,
    catalog,
    kafkaMonitor,
    checkMongo: () => pingMongo(db),
    corsOrigin: config.corsOrigin,
    ttl: config.cacheTtlSeconds,
  });

  const server = http.createServer(app);

  const liveUpdates = startLiveUpdates(server, db);

  kafkaMonitor.setOnUpdate(() => {
    liveUpdates.broadcast({
      type: 'kafka-update',
      timestamp: new Date().toISOString(),
    });
  });

  server.listen(config.port, () => {
    console.log(
        `[server] listening on http://localhost:${config.port}/api`
    );

    console.log(
        `[server] WebSocket available at ws://localhost:${config.port}/ws`
    );
  });

  // Kafka monitoring must not block normal backend startup.
  void kafkaMonitor.start().catch((err) => {
    console.error('[kafka-monitor]', err.message);
  });

  let shuttingDown = false;

  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;

    console.log(`[server] ${signal} received, shutting down`);

    server.close();
    server.closeIdleConnections?.();

    catalog.stop();

    await Promise.allSettled([
      kafkaMonitor.close(),
      liveUpdates.close(),
    ]);

    await Promise.allSettled([
      cache.close(),
      mongoClient.close(),
    ]);

    process.exit(0);
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[server] failed to start:', err.message);
  process.exit(1);
});