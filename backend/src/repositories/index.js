const { createMoviesRepo } = require('./moviesRepo');
const { createSimilaritiesRepo } = require('./similaritiesRepo');
const { createAnalyticsRepo } = require('./analyticsRepo');
const { createBenchmarksRepo } = require('./benchmarksRepo');
const { createStreamingRepo } = require('./streamingRepo');

function createRepositories(db, { catalog } = {}) {
  return {
    movies: createMoviesRepo(db, { catalog }),
    similarities: createSimilaritiesRepo(db),
    analytics: createAnalyticsRepo(db),
    benchmarks: createBenchmarksRepo(db),
    streaming: createStreamingRepo(db),
  };
}

module.exports = { createRepositories };
