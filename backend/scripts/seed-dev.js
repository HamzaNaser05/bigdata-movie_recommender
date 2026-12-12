#!/usr/bin/env node
// Fill the collections that other jobs have not written yet with FAKE data, so the
// backend and frontend can be built before streaming / LSH / benchmarks are ready.
//
//   npm run seed          seed windowed_stats, trending_alerts, movie_similarities, benchmark_results
//   npm run seed:clear    delete only the seeded documents
//
// Safety rules:
// - Every seeded document has `seed: true`, and --clear deletes only those.
// - A collection that already holds real (non-seed) documents is skipped.
// - Documents use the BSON types from docs/data-contracts.md, so they pass the validators.
// - Movie ids come from the real movies_metadata collection.

const { MongoClient, Int32, Long, Double } = require('mongodb');
const { loadConfig } = require('../src/config');

const SEED_COLLECTIONS = ['windowed_stats', 'trending_alerts', 'movie_similarities', 'benchmark_results'];

const WINDOW_MINUTES = 15;
const SLIDE_MINUTES = 5;
const WINDOW_COUNT = 6;
const MOVIES_PER_WINDOW = 40;
// Well-known movies first, so the demo has something recognisable.
const FEATURED_MOVIE_IDS = [1, 2, 260, 296, 318, 356, 480, 593, 2571, 4993, 58559, 79132];

// Seeded pseudo-random numbers for the generated values (the movie pool itself is sampled).
function createRandom(seed = 42) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const round = (value, digits) => Number(value.toFixed(digits));
const minutes = (n) => n * 60 * 1000;

function jaccard(a, b) {
  const setA = new Set(a);
  const setB = new Set(b);
  const intersection = [...setA].filter((x) => setB.has(x)).length;
  const union = new Set([...setA, ...setB]).size;
  return union === 0 ? 0 : intersection / union;
}

async function pickMovies(db, random) {
  const movies = db.collection('movies_metadata');
  const projection = { _id: 0, movieId: 1, genres: 1 };

  const featured = await movies.find({ movieId: { $in: FEATURED_MOVIE_IDS } }, { projection }).toArray();
  // A pool of recent movies with posters, so the UI looks reasonable.
  const pool = await movies
    .aggregate([
      { $match: { poster_path: { $ne: null }, year: { $gte: 1990 }, 'genres.0': { $exists: true } } },
      { $sample: { size: 3000 } },
      { $project: projection },
    ])
    .toArray();

  if (featured.length + pool.length < MOVIES_PER_WINDOW + 10) {
    throw new Error('movies_metadata has too few movies; run `make import-movies` first');
  }
  const featuredIds = new Set(featured.map((m) => m.movieId));
  const rest = pool.filter((m) => !featuredIds.has(m.movieId));
  // Stable order for the deterministic generator.
  rest.sort((a, b) => a.movieId - b.movieId);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return { featured, rest };
}

function buildWindowedStats(movies, random, now) {
  // Windows end on 5-minute boundaries, like Spark's sliding windows.
  const latestEnd = Math.floor(now.getTime() / minutes(SLIDE_MINUTES)) * minutes(SLIDE_MINUTES);
  const docs = [];

  for (let w = 0; w < WINDOW_COUNT; w++) {
    const windowEnd = new Date(latestEnd - w * minutes(SLIDE_MINUTES));
    const windowStart = new Date(windowEnd.getTime() - minutes(WINDOW_MINUTES));

    for (let i = 0; i < MOVIES_PER_WINDOW; i++) {
      const movie = movies[i];
      // Earlier movies in the list are more popular, with noise.
      const ratingCount = Math.max(1, Math.round((2000 / (i + 1)) * (0.6 + random() * 0.8)));
      const averageRating = round(2.5 + random() * 2.45, 2);
      const approxDistinctUsers = Math.max(1, Math.round(ratingCount * (0.85 + random() * 0.15)));

      docs.push({
        movieId: new Int32(movie.movieId),
        windowStart,
        windowEnd,
        ratingCount: Long.fromNumber(ratingCount),
        averageRating: new Double(averageRating),
        approxDistinctUsers: Long.fromNumber(approxDistinctUsers),
        updatedAt: now,
        seed: true,
      });
    }
  }
  return docs;
}

function buildTrendingAlerts(statsDocs) {
  // Same rule as TrendingAnalytics.detectTrendingAlerts: ratingCount > 50 and average >= 4.0.
  return statsDocs
    .filter((d) => d.ratingCount.toNumber() > 50 && d.averageRating.valueOf() >= 4.0)
    .map((d) => ({
      movieId: d.movieId,
      windowStart: d.windowStart,
      windowEnd: d.windowEnd,
      ratingCount: d.ratingCount,
      averageRating: d.averageRating,
      createdAt: new Date(Math.min(d.windowEnd.getTime(), d.updatedAt.getTime())),
      seed: true,
    }));
}

function buildSimilarities(baseMovies, pool, now) {
  // Stand-in for LSH: rank by Jaccard similarity of genre sets.
  const docs = [];
  for (const base of baseMovies) {
    const top = pool
      .filter((m) => m.movieId !== base.movieId)
      .map((m) => ({ movieId: m.movieId, score: jaccard(base.genres, m.genres) }))
      .filter((m) => m.score > 0)
      .sort((a, b) => b.score - a.score || a.movieId - b.movieId)
      .slice(0, 5);

    top.forEach((m, index) => {
      docs.push({
        movieId: new Int32(base.movieId),
        similarMovieId: new Int32(m.movieId),
        similarityScore: new Double(round(m.score, 4)),
        rank: new Int32(index + 1),
        generatedAt: now,
        seed: true,
      });
    });
  }
  return docs;
}

function buildBenchmarks(random, now) {
  const docs = [];
  const runStamp = now.toISOString().replace(/[-:.TZ]/g, '');

  // Same shape as HllBenchmark.scala writes today.
  for (const size of [100_000, 1_000_000, 10_000_000]) {
    const exactCount = size / 2;
    const exactTime = size / 4000;
    docs.push(hllDoc(`seed-hll-${runStamp}-${size}-exact`, 'Exact Count', size, null, exactCount, exactCount, exactTime));

    for (const rsd of [0.01, 0.05]) {
      const error = (random() - 0.5) * 2 * rsd;
      const estimated = Math.round(exactCount * (1 + error));
      const time = exactTime * (rsd === 0.01 ? 0.45 : 0.3);
      docs.push(hllDoc(`seed-hll-${runStamp}-${size}-hll-${rsd}`, 'HyperLogLog++', size, rsd, exactCount, estimated, time));
    }
  }

  // Shape from docs/data-contracts.md §3.5 (the LSH job is not written yet).
  for (const numHashTables of [3, 5, 10]) {
    docs.push({
      runId: `seed-lsh-${runStamp}-${numHashTables}`,
      algorithm: 'MinHashLSH',
      datasetSize: Long.fromNumber(87_585),
      parameters: { numHashTables: new Int32(numHashTables), source: 'seed' },
      metrics: {
        precision: new Double(round(0.7 + numHashTables * 0.02 + random() * 0.02, 4)),
        recall: new Double(round(0.55 + numHashTables * 0.035 + random() * 0.02, 4)),
        exactRuntimeMs: new Double(52_000),
        approximateRuntimeMs: new Double(round(4_000 + numHashTables * 900 + random() * 300, 1)),
      },
      createdAt: now,
      seed: true,
    });
  }
  return docs;

  function hllDoc(runId, algorithm, size, rsd, exactCount, estimatedCount, timeMs) {
    const relativeError = exactCount === 0 ? 0 : Math.abs(estimatedCount - exactCount) / exactCount;
    return {
      runId,
      algorithm,
      datasetSize: Long.fromNumber(size),
      parameters: {
        source: 'seed',
        rsd: rsd === null ? null : new Double(rsd),
        repetitions: new Int32(3),
        warmupRuns: new Int32(1),
      },
      metrics: {
        exactCount: Long.fromNumber(exactCount),
        estimatedCount: Long.fromNumber(estimatedCount),
        relativeError: new Double(relativeError),
        relativeErrorPercent: new Double(relativeError * 100),
        averageTimeMs: new Double(round(timeMs, 2)),
      },
      createdAt: now,
      seed: true,
    };
  }
}

async function clearSeed(db) {
  for (const name of SEED_COLLECTIONS) {
    const { deletedCount } = await db.collection(name).deleteMany({ seed: true });
    console.log(`  ${name}: removed ${deletedCount} seeded documents`);
  }
}

async function seed(db) {
  const random = createRandom();
  const now = new Date();
  const { featured, rest } = await pickMovies(db, random);

  const trendingMovies = [...featured, ...rest].slice(0, MOVIES_PER_WINDOW);
  const stats = buildWindowedStats(trendingMovies, random, now);
  const plan = {
    windowed_stats: stats,
    trending_alerts: buildTrendingAlerts(stats),
    movie_similarities: buildSimilarities([...featured, ...rest.slice(0, 200)], [...featured, ...rest], now),
    benchmark_results: buildBenchmarks(random, now),
  };

  for (const [name, docs] of Object.entries(plan)) {
    const collection = db.collection(name);
    const realCount = await collection.countDocuments({ seed: { $ne: true } }, { limit: 1 });
    if (realCount > 0) {
      console.log(`  ${name}: has real data, skipped`);
      continue;
    }
    await collection.deleteMany({ seed: true });
    if (docs.length > 0) await collection.insertMany(docs, { ordered: true });
    console.log(`  ${name}: inserted ${docs.length} seeded documents`);
  }
}

async function main() {
  const clear = process.argv.includes('--clear');
  const config = loadConfig();
  const client = new MongoClient(config.mongoUri, { serverSelectionTimeoutMS: 5000 });

  try {
    await client.connect();
    const db = client.db(config.mongoDatabase);
    console.log(`${clear ? 'Clearing' : 'Seeding'} fake data in "${config.mongoDatabase}"`);
    await (clear ? clearSeed(db) : seed(db));
    console.log('Done.');
  } finally {
    await client.close();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Seed failed:', err.errInfo ? JSON.stringify(err.errInfo, null, 2) : err.message);
    process.exit(1);
  });
}

module.exports = { buildWindowedStats, buildTrendingAlerts, buildSimilarities, buildBenchmarks, jaccard };
