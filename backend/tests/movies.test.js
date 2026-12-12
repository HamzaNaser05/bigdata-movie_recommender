const { test } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { buildApp } = require('./helpers');

test('GET /api/movies returns short movies with pagination meta', async () => {
  const { app, calls } = buildApp();
  const res = await request(app).get('/api/movies?q=toy&genre=Comedy&year=1995&page=2&limit=5');

  assert.equal(res.status, 200);
  assert.deepEqual(res.body.meta, { page: 2, limit: 5, total: 2, totalPages: 1 });
  assert.deepEqual(res.body.data[0], {
    movieId: 1,
    title: 'Toy Story',
    year: 1995,
    genres: ['Adventure', 'Animation', 'Children', 'Comedy', 'Fantasy'],
    voteAverage: 7.99,
    posterUrl: 'https://image.tmdb.org/t/p/w342/poster.jpg',
    backdropUrl: 'https://image.tmdb.org/t/p/w780/backdrop.jpg',
  });
  assert.equal(res.body.data[1].posterUrl, null);
  assert.deepEqual(calls.search[0], {
    q: 'toy', genre: 'Comedy', year: 1995, cast: undefined, movieIds: undefined,
    sort: 'relevance', page: 2, limit: 5, skip: 5,
  });
  assert.equal(res.headers['x-cache'], 'BYPASS');
});

test('GET /api/movies filters by tag and cast, and sorts by popularity', async () => {
  const { app, calls } = buildApp();
  const res = await request(app).get('/api/movies?tag=pixar&cast=Tom%20Hanks&sort=popular');
  assert.equal(res.status, 200);
  assert.equal(calls.tag, 'pixar');
  assert.deepEqual(calls.search[0].movieIds, [1]);
  assert.equal(calls.search[0].cast, 'Tom Hanks');
  assert.equal(calls.search[0].sort, 'popular');
});

test('GET /api/movies with an unknown tag returns an empty page without searching', async () => {
  const { app, calls } = buildApp();
  const res = await request(app).get('/api/movies?tag=nothing-like-this');
  assert.deepEqual(res.body, { data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } });
  assert.equal(calls.search.length, 0);
});

test('GET /api/movies rejects bad parameters with 400', async () => {
  const { app } = buildApp();
  for (const query of ['limit=0', 'limit=101', 'page=abc', 'year=12', 'sort=popularity', 'page=1&page=2']) {
    const res = await request(app).get(`/api/movies?${query}`);
    assert.equal(res.status, 400, query);
    assert.equal(res.body.error.code, 'BAD_REQUEST', query);
  }
});

test('GET /api/movies/:id returns the full movie with tags and image URLs', async () => {
  const { app } = buildApp();
  const res = await request(app).get('/api/movies/1');

  assert.equal(res.status, 200);
  const movie = res.body.data;
  assert.equal(movie.title, 'Toy Story');
  assert.equal(movie.releaseDate, '1995-11-22T00:00:00.000Z');
  assert.equal(movie.backdropUrl, 'https://image.tmdb.org/t/p/w1280/backdrop.jpg');
  assert.equal(movie.posterUrlLarge, 'https://image.tmdb.org/t/p/w780/poster.jpg');
  assert.deepEqual(movie.tags, [{ tag: 'pixar', count: 12 }]);
  assert.deepEqual(movie.cast, ['Tom Hanks', 'Tim Allen']);
  assert.equal('poster_path' in movie, false, 'database field names must not leak');
});

test('GET /api/movies/:id fills missing fields with null or []', async () => {
  const { app } = buildApp();
  const movie = (await request(app).get('/api/movies/2')).body.data;
  assert.equal(movie.overview, null);
  assert.equal(movie.releaseDate, null);
  assert.equal(movie.backdropUrl, null);
  assert.deepEqual(movie.cast, []);
  assert.deepEqual(movie.tags, []);
});

test('GET /api/movies/:id handles unknown and invalid ids', async () => {
  const { app } = buildApp();
  assert.equal((await request(app).get('/api/movies/999')).status, 404);
  for (const id of ['abc', '0', '-1', '1.5', '99999999999']) {
    assert.equal((await request(app).get(`/api/movies/${id}`)).status, 400, id);
  }
});

test('GET /api/movies/:id/similar fills in movies and drops unknown ones', async () => {
  const { app } = buildApp();
  const res = await request(app).get('/api/movies/1/similar');

  assert.equal(res.status, 200);
  assert.equal(res.body.data.length, 1);
  assert.equal(res.body.data[0].rank, 1);
  assert.equal(res.body.data[0].similarityScore, 0.6);
  assert.equal(res.body.data[0].movie.title, 'Jumanji');
  assert.equal(res.body.meta.generatedAt, '2026-12-08T15:00:00.000Z');
});

test('GET /api/movies/:id/similar is empty for a known movie without LSH results, 404 for unknown', async () => {
  const { app } = buildApp();
  const empty = await request(app).get('/api/movies/2/similar');
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.body, { data: [], meta: { generatedAt: null } });

  assert.equal((await request(app).get('/api/movies/999/similar')).status, 404);
});
