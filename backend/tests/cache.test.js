const { test } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createCache, KEY_PREFIX } = require('../src/services/redisCache');
const { buildApp, silentLogger } = require('./helpers');

function fakeRedis() {
  const store = new Map();
  const ttls = new Map();
  return {
    store,
    ttls,
    down: false,
    async get(key) {
      if (this.down) throw new Error('connection refused');
      return store.has(key) ? store.get(key) : null;
    },
    async set(key, value, { EX }) {
      if (this.down) throw new Error('connection refused');
      store.set(key, value);
      ttls.set(key, EX);
    },
    async ping() {
      if (this.down) throw new Error('connection refused');
      return 'PONG';
    },
    async quit() {},
  };
}

test('getOrSet: MISS loads and stores, then HIT serves from Redis', async () => {
  const redis = fakeRedis();
  const cache = createCache(redis, { logger: silentLogger });
  let loads = 0;
  const loader = async () => ({ n: ++loads });

  assert.deepEqual(await cache.getOrSet('k', 30, loader), { value: { n: 1 }, status: 'MISS' });
  assert.deepEqual(await cache.getOrSet('k', 30, loader), { value: { n: 1 }, status: 'HIT' });
  assert.equal(loads, 1);
  assert.equal(redis.ttls.get(`${KEY_PREFIX}k`), 30);
});

test('getOrSet: null results are not cached, TTL can depend on the value', async () => {
  const redis = fakeRedis();
  const cache = createCache(redis, { logger: silentLogger });

  await cache.getOrSet('missing', 30, async () => null);
  assert.equal(redis.store.size, 0);

  await cache.getOrSet('empty', (v) => (v.length === 0 ? 5 : 30), async () => []);
  assert.equal(redis.ttls.get(`${KEY_PREFIX}empty`), 5);
});

test('getOrSet: Redis failures fall back to the loader (BYPASS)', async () => {
  const redis = fakeRedis();
  redis.down = true;
  const cache = createCache(redis, { logger: silentLogger });

  assert.deepEqual(await cache.getOrSet('k', 30, async () => 'fresh'), { value: 'fresh', status: 'BYPASS' });
  assert.equal(await cache.ping(), false);
});

test('routes use the cache: second request is a HIT with the same body', async () => {
  const cache = createCache(fakeRedis(), { logger: silentLogger });
  const { app } = buildApp({ app: { cache } });

  const first = await request(app).get('/api/movies/1');
  const second = await request(app).get('/api/movies/1');
  assert.equal(first.headers['x-cache'], 'MISS');
  assert.equal(second.headers['x-cache'], 'HIT');
  assert.deepEqual(second.body, first.body);
});
