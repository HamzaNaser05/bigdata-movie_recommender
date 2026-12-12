// Queries on genre_analytics and year_analytics (written by the Spark batch job).
const PROJECTION = { _id: 0, movieCount: 1, ratingCount: 1, averageRating: 1, updatedAt: 1 };

const GENRE_SORTS = {
  ratingCount: { ratingCount: -1, genre: 1 },
  averageRating: { averageRating: -1, genre: 1 },
  movieCount: { movieCount: -1, genre: 1 },
  genre: { genre: 1 },
};

function createAnalyticsRepo(db) {
  const genres = db.collection('genre_analytics');
  const years = db.collection('year_analytics');

  return {
    async genres(sort = 'ratingCount') {
      return genres
        .find({}, { projection: { ...PROJECTION, genre: 1 } })
        .sort(GENRE_SORTS[sort] ?? GENRE_SORTS.ratingCount)
        .toArray();
    },

    async years({ from, to } = {}) {
      const filter = {};
      if (from !== undefined || to !== undefined) {
        filter.year = {};
        if (from !== undefined) filter.year.$gte = from;
        if (to !== undefined) filter.year.$lte = to;
      }
      return years
        .find(filter, { projection: { ...PROJECTION, year: 1 } })
        .sort({ year: 1 })
        .toArray();
    },
  };
}

module.exports = { createAnalyticsRepo, GENRE_SORTS };
