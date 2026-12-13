
function createBenchmarksRepo(db) {
  const benchmarks = db.collection('benchmark_results');

  return {
    async list({ algorithm, limit }) {
      const filter = {
        seed: { $ne: true },
        'parameters.source': { $nin: ['seed', 'synthetic'] },
        ...(algorithm ? { algorithm } : {}),
      };

      return benchmarks
          .find(filter, { projection: { _id: 0, seed: 0 } })
          .sort({ createdAt: -1, runId: 1 })
          .limit(limit)
          .toArray();
    },
  };
}

module.exports = { createBenchmarksRepo };
