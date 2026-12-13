
const MAX_SIMILAR = 5;

function createSimilaritiesRepo(db) {
  const similarities = db.collection('movie_similarities');

  return {
    async findForMovie(movieId) {
      return similarities
          .find(
              { movieId, seed: { $ne: true } },
              { projection: { _id: 0, seed: 0 } }
          )
          .sort({ rank: 1 })
          .limit(MAX_SIMILAR)
          .toArray();
    },
  };
}

module.exports = { createSimilaritiesRepo, MAX_SIMILAR };
