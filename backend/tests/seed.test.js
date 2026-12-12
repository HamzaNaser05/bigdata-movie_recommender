// The seed documents must follow the validator rules in infra/mongo/init_mongo_indexes.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Int32, Long, Double } = require('mongodb');
const {
  buildWindowedStats, buildTrendingAlerts, buildSimilarities, buildBenchmarks, jaccard,
} = require('../scripts/seed-dev');

let state = 1;
const random = () => ((state = (state * 48271) % 2147483647) / 2147483647);
const now = new Date('2026-12-12T10:07:30Z');
const movies = Array.from({ length: 40 }, (_, i) => ({ movieId: i + 1, genres: i % 2 ? ['Drama'] : ['Comedy', 'Drama'] }));

test('windowed_stats seed uses contract types and 5-minute aligned windows', () => {
  const docs = buildWindowedStats(movies, random, now);
  assert.equal(docs.length, 6 * 40);
  for (const d of docs) {
    assert.ok(d.movieId instanceof Int32);
    assert.ok(d.ratingCount instanceof Long && d.ratingCount.toNumber() >= 1);
    assert.ok(d.averageRating instanceof Double);
    assert.ok(d.averageRating.valueOf() >= 0.5 && d.averageRating.valueOf() <= 5);
    assert.ok(d.approxDistinctUsers instanceof Long);
    assert.ok(d.windowEnd > d.windowStart);
    assert.equal(d.windowEnd.getTime() - d.windowStart.getTime(), 15 * 60 * 1000);
    assert.equal(d.windowEnd.getTime() % (5 * 60 * 1000), 0);
    assert.equal(d.seed, true);
  }
  assert.equal(docs[0].windowEnd.toISOString(), '2026-12-12T10:05:00.000Z');
});

test('trending_alerts seed follows the alert rule and validator minimums', () => {
  const alerts = buildTrendingAlerts(buildWindowedStats(movies, random, now));
  assert.ok(alerts.length > 0);
  for (const a of alerts) {
    assert.ok(a.ratingCount.toNumber() >= 51);
    assert.ok(a.averageRating.valueOf() >= 4 && a.averageRating.valueOf() <= 5);
    assert.ok(a.createdAt instanceof Date);
  }
});

test('movie_similarities seed: max 5 per movie, ranks 1-5, never itself', () => {
  const docs = buildSimilarities(movies.slice(0, 3), movies, now);
  for (const base of [1, 2, 3]) {
    const rows = docs.filter((d) => d.movieId.valueOf() === base);
    assert.ok(rows.length <= 5);
    assert.deepEqual(rows.map((r) => r.rank.valueOf()), rows.map((_, i) => i + 1));
  }
  for (const d of docs) {
    assert.notEqual(d.movieId.valueOf(), d.similarMovieId.valueOf());
    assert.ok(d.similarityScore.valueOf() >= 0 && d.similarityScore.valueOf() <= 1);
  }
  assert.equal(jaccard(['A', 'B'], ['B', 'C']), 1 / 3);
});

test('benchmark_results seed: unique runIds, HLL shape matches HllBenchmark.scala', () => {
  const docs = buildBenchmarks(random, now);
  assert.equal(new Set(docs.map((d) => d.runId)).size, docs.length);

  const hll = docs.find((d) => d.algorithm === 'HyperLogLog++');
  assert.deepEqual(Object.keys(hll.metrics).sort(),
    ['averageTimeMs', 'estimatedCount', 'exactCount', 'relativeError', 'relativeErrorPercent']);
  assert.equal(docs.find((d) => d.algorithm === 'Exact Count').parameters.rsd, null);
  assert.equal(docs.filter((d) => d.algorithm === 'MinHashLSH').length, 3);
});
