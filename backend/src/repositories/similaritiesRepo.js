// Queries on movie_similarities (written by the MinHash LSH job).
const MAX_SIMILAR = 5;

function createSimilaritiesRepo(db) {
  const similarities = db.collection('movie_similarities');

  return {
    // Uses the movieId + rank index.
    async findForMovie(movieId) {
      return similarities
        .find({ movieId }, { projection: { _id: 0 } })
        .sort({ rank: 1 })
        .limit(MAX_SIMILAR)
        .toArray();
    },
  };
}

module.exports = { createSimilaritiesRepo, MAX_SIMILAR };
