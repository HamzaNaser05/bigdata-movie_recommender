
const TRENDING_SORT = {
  ratingCount: -1,
  averageRating: -1,
  movieId: 1,
};

function createStreamingRepo(db) {
  const stats = db.collection('windowed_stats');
  const alerts = db.collection('trending_alerts');

  return {
    async latestWindowTop(limit) {
      const newest = await stats
          .find(
              { seed: { $ne: true } },
              { projection: { _id: 0, windowStart: 1, windowEnd: 1 } }
          )
          .sort({ windowEnd: -1 })
          .limit(1)
          .next();

      if (!newest) return null;

      const rows = await stats
          .find(
              {
                windowStart: newest.windowStart,
                windowEnd: newest.windowEnd,
                seed: { $ne: true },
              },
              { projection: { _id: 0, seed: 0 } }
          )
          .sort(TRENDING_SORT)
          .limit(limit)
          .toArray();

      return {
        windowStart: newest.windowStart,
        windowEnd: newest.windowEnd,
        rows,
      };
    },

    async recentAlerts({ since, limit }) {
      const filter = {
        seed: { $ne: true },
        ...(since ? { createdAt: { $gt: since } } : {}),
      };

      return alerts
          .find(filter, { projection: { _id: 0, seed: 0 } })
          .sort({ createdAt: -1, movieId: 1 })
          .limit(limit)
          .toArray();
    },
  };
}

module.exports = { createStreamingRepo, TRENDING_SORT };
