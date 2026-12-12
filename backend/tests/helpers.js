// Fake repositories and a quiet logger for route tests (no MongoDB needed).
const { createApp } = require('../src/app');

const silentLogger = { info() {}, warn() {}, error() {} };

const TOY_STORY = {
  movieId: 1,
  title: 'Toy Story',
  genres: ['Adventure', 'Animation', 'Children', 'Comedy', 'Fantasy'],
  year: 1995,
  tmdbId: 862,
  overview: 'Toys come alive.',
  release_date: new Date('1995-11-22T00:00:00Z'),
  vote_average: 7.99,
  poster_path: '/poster.jpg',
  backdrop_path: '/backdrop.jpg',
  cast: ['Tom Hanks', 'Tim Allen'],
};

const JUMANJI = {
  movieId: 2,
  title: 'Jumanji',
  genres: ['Adventure', 'Children', 'Fantasy'],
  year: 1995,
  vote_average: 7.2,
  poster_path: null,
};

function fakeRepos(overrides = {}) {
  const movies = new Map([
    [1, TOY_STORY],
    [2, JUMANJI],
  ]);
  const calls = { search: [] };

  const repos = {
    movies: {
      async search(args) {
        calls.search.push(args);
        return { items: [...movies.values()], total: movies.size };
      },
      async findById(id) {
        if (!movies.has(id)) return null;
        return { movie: movies.get(id), tagsDoc: id === 1 ? { tags: [{ tag: 'pixar', count: 12 }] } : null };
      },
      async exists(id) {
        return movies.has(id);
      },
      async findShortByIds(ids) {
        return new Map(ids.filter((id) => movies.has(id)).map((id) => [id, movies.get(id)]));
      },
      async movieIdsWithTag(tag) {
        calls.tag = tag;
        return tag === 'pixar' ? [1] : [];
      },
      async suggestCast(q, limit) {
        calls.suggestCast = { q, limit };
        return [{ name: 'Tom Hanks', movies: 88 }];
      },
    },
    streaming: {
      async latestWindowTop(limit) {
        calls.trendingLimit = limit;
        return {
          windowStart: new Date('2026-12-12T10:00:00Z'),
          windowEnd: new Date('2026-12-12T10:15:00Z'),
          rows: [
            { movieId: 2, ratingCount: 300, averageRating: 4.1, approxDistinctUsers: 290, updatedAt: new Date('2026-12-12T10:14:00Z') },
            { movieId: 1, ratingCount: 200, averageRating: 4.5, approxDistinctUsers: 195, updatedAt: new Date('2026-12-12T10:14:05Z') },
          ],
        };
      },
      async recentAlerts(args) {
        calls.alerts = args;
        return [{
          movieId: 1, windowStart: new Date('2026-12-12T10:00:00Z'), windowEnd: new Date('2026-12-12T10:15:00Z'),
          ratingCount: 200, averageRating: 4.5, createdAt: new Date('2026-12-12T10:14:05Z'),
        }];
      },
    },
    similarities: {
      async findForMovie(id) {
        if (id !== 1) return [];
        return [
          { movieId: 1, similarMovieId: 2, similarityScore: 0.6, rank: 1, generatedAt: new Date('2026-12-08T15:00:00Z') },
          // Unknown movie: must be dropped from the response.
          { movieId: 1, similarMovieId: 999, similarityScore: 0.5, rank: 2, generatedAt: new Date('2026-12-08T15:00:00Z') },
        ];
      },
    },
    analytics: {
      async genres(sort) {
        calls.genresSort = sort;
        return [{ genre: 'Drama', movieCount: 10, ratingCount: 100, averageRating: 3.7 }];
      },
      async years(range) {
        calls.yearsRange = range;
        return [{ year: 1995, movieCount: 2, ratingCount: 20, averageRating: 3.9 }];
      },
    },
    benchmarks: {
      async list(args) {
        calls.benchmarks = args;
        return [{ runId: 'r1', algorithm: 'HyperLogLog++', datasetSize: 10, parameters: {}, metrics: {} }];
      },
    },
    ...overrides,
  };
  return { repos, calls };
}

function buildApp(options = {}) {
  const { repos, calls } = fakeRepos(options.repoOverrides);
  const app = createApp({ repos, logger: silentLogger, ...options.app });
  return { app, calls };
}

module.exports = { buildApp, fakeRepos, silentLogger, TOY_STORY };
