const { test } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { buildApp, silentLogger } = require('./helpers');

test('GET /api/analytics/genres passes the sort and returns data', async () => {
  const { app, calls } = buildApp();
  const res = await request(app).get('/api/analytics/genres?sort=averageRating');
  assert.equal(res.status, 200);
  assert.equal(res.body.data[0].genre, 'Drama');
  assert.equal(calls.genresSort, 'averageRating');

  assert.equal((await request(app).get('/api/analytics/genres?sort=bogus')).status, 400);
});

test('GET /api/analytics/years validates the range', async () => {
  const { app, calls } = buildApp();
  const res = await request(app).get('/api/analytics/years?from=1990&to=2000');
  assert.equal(res.status, 200);
  assert.deepEqual(calls.yearsRange, { from: 1990, to: 2000 });

  assert.equal((await request(app).get('/api/analytics/years?from=2000&to=1990')).status, 400);
});

test('GET /api/benchmarks applies defaults and filters', async () => {
  const { app, calls } = buildApp();
  await request(app).get('/api/benchmarks');
  assert.deepEqual(calls.benchmarks, { algorithm: undefined, limit: 100 });

  const res = await request(app).get('/api/benchmarks?algorithm=HyperLogLog%2B%2B&limit=5');
  assert.equal(res.status, 200);
  assert.deepEqual(calls.benchmarks, { algorithm: 'HyperLogLog++', limit: 5 });
  assert.equal((await request(app).get('/api/benchmarks?limit=501')).status, 400);
});

test('GET /api/health reports Mongo and Redis status', async () => {
  const fakeCache = (up) => ({ enabled: true, ping: async () => up, getOrSet: async () => ({}) });

  let res = await request(buildApp({ app: { cache: fakeCache(true) } }).app).get('/api/health');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { status: 'ok', mongo: 'up', redis: 'up' });

  res = await request(buildApp({ app: { cache: fakeCache(false) } }).app).get('/api/health');
  assert.deepEqual(res.body, { status: 'degraded', mongo: 'up', redis: 'down' });

  res = await request(buildApp({ app: { checkMongo: async () => false } }).app).get('/api/health');
  assert.equal(res.status, 503);
  assert.deepEqual(res.body, { status: 'down', mongo: 'down', redis: 'disabled' });
});

test('unknown routes return a 404 error envelope', async () => {
  const res = await request(buildApp().app).get('/api/nope');
  assert.equal(res.status, 404);
  assert.equal(res.body.error.code, 'NOT_FOUND');
});

test('MongoDB connection errors become 503, other errors 500', async () => {
  const failing = (name) => ({
    movies: { findById: async () => { const e = new Error('boom'); e.name = name; throw e; } },
  });

  let res = await request(buildApp({ repoOverrides: failing('MongoServerSelectionError') }).app).get('/api/movies/1');
  assert.equal(res.status, 503);
  assert.equal(res.body.error.code, 'UNAVAILABLE');

  res = await request(buildApp({ repoOverrides: failing('TypeError') }).app).get('/api/movies/1');
  assert.equal(res.status, 500);
  assert.deepEqual(res.body, { error: { code: 'INTERNAL', message: 'Internal server error' } });
});

test('CORS allows only the configured origin', async () => {
  const { app } = buildApp({ app: { corsOrigin: 'http://localhost:5173', logger: silentLogger } });

  let res = await request(app).get('/api/health').set('Origin', 'http://localhost:5173');
  assert.equal(res.headers['access-control-allow-origin'], 'http://localhost:5173');

  res = await request(app).get('/api/health').set('Origin', 'http://evil.example');
  assert.equal(res.headers['access-control-allow-origin'], undefined);

  res = await request(app).options('/api/movies');
  assert.equal(res.status, 204);
});
