const { test } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { buildApp } = require('./helpers');
const { buildHome } = require('../src/routes/discover');
const { createStaticCatalog, HIDDEN_TAG } = require('../src/services/catalog');
const { titleCase, escapeRegex } = require('../src/repositories/moviesRepo');

const movie = (id, extra = {}) => ({
  movieId: id, title: `Movie ${id}`, year: 2020, genres: ['Comedy'], vote_average: 7,
  poster_path: `/p${id}.jpg`, backdrop_path: `/b${id}.jpg`, overview: `Overview ${id}`, ...extra,
});

test('buildHome: hero has art and overview, rows skip movies without a backdrop', () => {
  const top = [
    movie(1, { backdrop_path: null }),
    movie(2, { overview: null }),
    ...Array.from({ length: 30 }, (_, i) => movie(i + 3, { genres: i % 2 ? ['Action'] : ['Comedy'], year: 1990 + i })),
  ];
  const home = buildHome(top, { now: new Date('2026-12-12T00:00:00Z') });

  assert.equal(home.hero.length, 5);
  for (const h of home.hero) {
    assert.ok(h.heroImageUrl.includes('/original/'));
    assert.ok(h.overview);
  }
  assert.equal(new Set(home.hero.map((h) => h.movieId)).size, 5, 'hero picks are distinct');

  const popular = home.rows.find((r) => r.id === 'popular');
  assert.equal(popular.movies.length, 20);
  assert.ok(!popular.movies.some((m) => m.movieId === 1), 'movie without backdrop is skipped');
  assert.ok(home.rows.find((r) => r.id === 'genre:Action').movies.every((m) => m.genres.includes('Action')));
  assert.ok(home.rows.find((r) => r.id === 'recent').movies.every((m) => m.year >= 2016));
  assert.equal(home.rows.find((r) => r.id === 'genre:Horror'), undefined, 'empty rows are dropped');
});

test('buildHome: trending row comes first when streaming data exists', () => {
  const trending = { data: [{ rank: 1, movie: { movieId: 9, title: 'T' } }] };
  const home = buildHome([movie(1)], { trending });
  assert.equal(home.rows[0].id, 'trending');
  assert.equal(home.rows[0].movies[0].rank, 1);
});

test('GET /api/home returns hero and rows', async () => {
  const catalog = createStaticCatalog({ topMovies: Array.from({ length: 10 }, (_, i) => movie(i + 1)) });
  const { app } = buildApp({ app: { catalog } });
  const res = await request(app).get('/api/home');
  assert.equal(res.status, 200);
  assert.ok(res.body.data.hero.length > 0);
  assert.equal(res.body.data.rows[0].id, 'trending');
});

test('GET /api/tags suggests from the catalog; GET /api/cast needs 2+ characters', async () => {
  const catalog = createStaticCatalog({ tags: [{ tag: 'pixar', movies: 40 }, { tag: 'space', movies: 30 }] });
  const { app, calls } = buildApp({ app: { catalog } });

  const tags = await request(app).get('/api/tags?q=pix');
  assert.deepEqual(tags.body.data, [{ tag: 'pixar', movies: 40 }]);

  const cast = await request(app).get('/api/cast?q=tom&limit=5');
  assert.equal(cast.status, 200);
  assert.deepEqual(calls.suggestCast, { q: 'tom', limit: 5 });
  assert.equal((await request(app).get('/api/cast?q=t')).status, 400);
});

test('GET /api/trending ranks rows and attaches movies', async () => {
  const { app, calls } = buildApp();
  const res = await request(app).get('/api/trending?limit=5');
  assert.equal(res.status, 200);
  assert.equal(calls.trendingLimit, 5);
  assert.deepEqual(res.body.data.map((d) => [d.rank, d.movie.movieId, d.ratingCount]), [[1, 2, 300], [2, 1, 200]]);
  assert.deepEqual(res.body.meta, {
    windowStart: '2026-12-12T10:00:00.000Z', windowEnd: '2026-12-12T10:15:00.000Z', updatedAt: '2026-12-12T10:14:05.000Z',
  });
});

test('GET /api/trending is empty before any streaming data', async () => {
  const { app } = buildApp({ repoOverrides: { streaming: { latestWindowTop: async () => null } } });
  const res = await request(app).get('/api/trending');
  assert.deepEqual(res.body, { data: [], meta: { windowStart: null, windowEnd: null, updatedAt: null } });
});

test('GET /api/alerts validates since and attaches movies', async () => {
  const { app, calls } = buildApp();
  const res = await request(app).get('/api/alerts?since=2026-12-12T10:00:00Z&limit=10');
  assert.equal(res.status, 200);
  assert.equal(calls.alerts.limit, 10);
  assert.equal(calls.alerts.since.toISOString(), '2026-12-12T10:00:00.000Z');
  assert.equal(res.body.data[0].movie.title, 'Toy Story');
  assert.equal((await request(app).get('/api/alerts?since=yesterday')).status, 400);
});

test('helpers: title case, regex escaping, hidden tags', () => {
  assert.equal(titleCase('tom hanks'), 'Tom Hanks');
  assert.equal(escapeRegex('a.b*(c)'), 'a\\.b\\*\\(c\\)');
  assert.ok(HIDDEN_TAG.test('bd-r'));
  assert.ok(HIDDEN_TAG.test('nudity (topless)'));
  assert.ok(!HIDDEN_TAG.test('pixar'));
});
