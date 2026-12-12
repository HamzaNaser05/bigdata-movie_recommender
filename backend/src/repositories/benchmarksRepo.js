// Queries on benchmark_results. Documents are passed through as stored, because
// parameters/metrics differ per algorithm (see docs/api-contract.md).

function createBenchmarksRepo(db) {
  const benchmarks = db.collection('benchmark_results');

  return {
    // Uses the algorithm + createdAt index when algorithm is given.
    async list({ algorithm, limit }) {
      const filter = algorithm ? { algorithm } : {};
      return benchmarks
        .find(filter, { projection: { _id: 0, seed: 0 } })
        .sort({ createdAt: -1, runId: 1 })
        .limit(limit)
        .toArray();
    },
  };
}

module.exports = { createBenchmarksRepo };
