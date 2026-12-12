// In-memory catalog facts that are too slow to compute per request:
// - popularity: total tag count per movie (proxy, because MongoDB has no per-movie rating counts)
// - the most popular movies (short documents), used for the viewer home rows
// - the tag vocabulary with movie counts, used for tag suggestions
// Loaded at startup and refreshed periodically; batch data changes rarely.
const { SHORT_PROJECTION } = require('../utils/movieMapper');

const TOP_MOVIES = 3000;
// User tags that are not useful to suggest (media formats, explicit content).
const HIDDEN_TAG = /^(bd-r|bd-video|dvd|dvd-video|clv|nudity|r:|netflix|in netflix queue|seen|watched|owned)/;

function emptyState() {
  return { popularity: new Map(), rankedIds: [], topMovies: [], tags: [], loadedAt: null };
}

function createCatalog(db, { logger = console, refreshMs = 30 * 60 * 1000 } = {}) {
  let state = emptyState();
  let timer = null;

  async function load() {
    const started = Date.now();
    const movieTags = db.collection('movie_tags');

    const [popularityRows, tagRows] = await Promise.all([
      movieTags
        .aggregate([
          { $project: { _id: 0, movieId: 1, total: { $sum: '$tags.count' } } },
          { $sort: { total: -1, movieId: 1 } },
        ])
        .toArray(),
      movieTags
        .aggregate([
          { $unwind: '$tags' },
          { $group: { _id: '$tags.tag', movies: { $sum: 1 } } },
          { $sort: { movies: -1, _id: 1 } },
        ])
        .toArray(),
    ]);

    const popularity = new Map(popularityRows.map((r) => [r.movieId, Number(r.total)]));
    const topIds = popularityRows.slice(0, TOP_MOVIES).map((r) => r.movieId);
    const topDocs = await db
      .collection('movies_metadata')
      .find({ movieId: { $in: topIds } }, { projection: { ...SHORT_PROJECTION, backdrop_path: 1, overview: 1 } })
      .toArray();
    const byId = new Map(topDocs.map((d) => [d.movieId, d]));

    state = {
      popularity,
      rankedIds: popularityRows.map((r) => r.movieId),
      topMovies: topIds.map((id) => byId.get(id)).filter(Boolean),
      tags: tagRows.map((t) => ({ tag: t._id, movies: t.movies })),
      loadedAt: new Date(),
    };
    logger.info(
      `[catalog] loaded ${popularity.size} popularity scores, ${state.tags.length} tags in ${Date.now() - started} ms`,
    );
  }

  return {
    load,

    start() {
      timer = setInterval(() => {
        load().catch((err) => logger.warn(`[catalog] refresh failed: ${err.message}`));
      }, refreshMs);
      timer.unref?.();
    },

    stop() {
      clearInterval(timer);
    },

    get loadedAt() {
      return state.loadedAt;
    },

    popularity(movieId) {
      return state.popularity.get(movieId) ?? 0;
    },

    // Every tagged movie id, most popular first (untagged movies are not included).
    rankedIds() {
      return state.rankedIds;
    },

    // Most popular movies first, as raw short documents (with backdrop_path and overview).
    topMovies() {
      return state.topMovies;
    },

    // Tags starting with the query first, then tags containing it; most-used first.
    suggestTags(query, limit = 10) {
      const q = query.toLowerCase();
      const visible = state.tags.filter((t) => !HIDDEN_TAG.test(t.tag));
      if (!q) return visible.slice(0, limit);
      const starts = visible.filter((t) => t.tag.startsWith(q));
      const contains = visible.filter((t) => !t.tag.startsWith(q) && t.tag.includes(q));
      return [...starts, ...contains].slice(0, limit);
    },
  };
}

// For tests and for running without a catalog.
function createStaticCatalog({ popularity = {}, topMovies = [], tags = [] } = {}) {
  const pop = new Map(Object.entries(popularity).map(([k, v]) => [Number(k), v]));
  return {
    load: async () => {},
    start() {},
    stop() {},
    loadedAt: new Date(0),
    popularity: (id) => pop.get(id) ?? 0,
    rankedIds: () => [...pop.keys()].sort((a, b) => pop.get(b) - pop.get(a) || a - b),
    topMovies: () => topMovies,
    suggestTags(query, limit = 10) {
      const q = query.toLowerCase();
      return tags.filter((t) => t.tag.includes(q)).slice(0, limit);
    },
  };
}

module.exports = { createCatalog, createStaticCatalog, HIDDEN_TAG };
