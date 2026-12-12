// Runtime configuration from environment variables.
// Defaults target host development against `docker compose up` (Mongo on 27018, Redis on 6379).

function intFromEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number.parseInt(raw, 10);
  if (Number.isNaN(value)) throw new Error(`${name} must be an integer, got "${raw}"`);
  return value;
}

function loadConfig() {
  return {
    port: intFromEnv('PORT', 4000),
    mongoUri: process.env.MONGO_URI || 'mongodb://localhost:27018/?directConnection=true',
    mongoDatabase: process.env.MONGO_DATABASE || 'movierec',
    // An empty REDIS_URL disables caching; unset uses the local default.
    redisUrl: process.env.REDIS_URL === undefined ? 'redis://localhost:6379' : process.env.REDIS_URL,
    corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
    cacheTtlSeconds: {
      movie: intFromEnv('CACHE_TTL_MOVIE', 3600),
      similar: intFromEnv('CACHE_TTL_SIMILAR', 3600),
      movieList: intFromEnv('CACHE_TTL_MOVIE_LIST', 60),
      analytics: intFromEnv('CACHE_TTL_ANALYTICS', 600),
      benchmarks: intFromEnv('CACHE_TTL_BENCHMARKS', 60),
      home: intFromEnv('CACHE_TTL_HOME', 60),
      trending: intFromEnv('CACHE_TTL_TRENDING', 5),
    },
    catalogRefreshMinutes: intFromEnv('CATALOG_REFRESH_MINUTES', 30),
  };
}

module.exports = { loadConfig };
