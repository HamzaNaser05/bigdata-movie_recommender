// Redis cache-aside helper.
// The cache "fails open": if Redis is missing or down, requests go straight to MongoDB.
const { createClient } = require('redis');

const KEY_PREFIX = 'movierec:v2:';
function createNoopCache() {
  return {
    enabled: false,
    async getOrSet(_key, _ttl, loader) {
      return { value: await loader(), status: 'BYPASS' };
    },
    async ping() {
      return false;
    },
    async close() {},
  };
}

// Wraps any client with get/set(EX)/ping/quit, so tests can pass a fake.
function createCache(client, { logger = console } = {}) {
  let warned = false;
  const warnOnce = (err) => {
    if (!warned) {
      logger.warn(`[cache] Redis unavailable, serving without cache: ${err.message}`);
      warned = true;
    }
  };

  return {
    enabled: true,

    async getOrSet(key, ttlSeconds, loader) {
      // Live requests must read the latest MongoDB results
      // when triggered by a WebSocket notification.
      if (
          key.startsWith('trending:') ||
          key.startsWith('alerts:')
      ) {
        return {
          value: await loader(),
          status: 'BYPASS',
        };
      }

      const fullKey = KEY_PREFIX + key;

      try {
        const cached = await client.get(fullKey);
        if (cached !== null) {
          warned = false;
          return { value: JSON.parse(cached), status: 'HIT' };
        }
      } catch (err) {
        warnOnce(err);
        return { value: await loader(), status: 'BYPASS' };
      }

      const value = await loader();

      // Never cache "not found" results: the data may appear after the next Spark run.
      // ttlSeconds may be a function of the value, e.g. a shorter TTL for empty results.
      const ttl = typeof ttlSeconds === 'function' ? ttlSeconds(value) : ttlSeconds;
      if (value !== null && value !== undefined && ttl > 0) {
        try {
          await client.set(fullKey, JSON.stringify(value), { EX: ttl });
        } catch (err) {
          warnOnce(err);
        }
      }
      return { value, status: 'MISS' };
    },

    async ping() {
      try {
        return (await client.ping()) === 'PONG';
      } catch {
        return false;
      }
    },

    async close() {
      try {
        await client.quit();
      } catch {
        // already closed
      }
    },
  };
}

async function connectRedis(redisUrl, { logger = console } = {}) {
  if (!redisUrl) {
    logger.info('[cache] REDIS_URL is empty, caching disabled');
    return createNoopCache();
  }

  const client = createClient({
    url: redisUrl,
    socket: {
      connectTimeout: 3000,
      // Keep retrying in the background, at most every 5 s.
      reconnectStrategy: (retries) => Math.min(retries * 500, 5000),
    },
    // Fail fast instead of queueing commands while disconnected.
    disableOfflineQueue: true,
  });
  client.on('error', () => {}); // errors surface through getOrSet

  try {
    await client.connect();
  } catch (err) {
    logger.warn(`[cache] could not connect to Redis (${err.message}), will keep retrying`);
  }
  return createCache(client, { logger });
}

module.exports = { connectRedis, createCache, createNoopCache, KEY_PREFIX };
