// Shared helper: answer from the cache (or loader) and report the cache status in X-Cache.
async function sendCached(res, cache, key, ttlSeconds, loader) {
  const { value, status } = await cache.getOrSet(key, ttlSeconds, loader);
  res.setHeader('X-Cache', status);
  return value;
}

module.exports = { sendCached };
