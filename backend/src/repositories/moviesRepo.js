// Queries on movies_metadata and movie_tags.
const { SHORT_PROJECTION } = require('../utils/movieMapper');

const SORTS = {
  title: { title: 1, movieId: 1 },
  year: { year: -1, movieId: 1 }, // newest first, unknown years last
  rating: { vote_average: -1, movieId: 1 }, // TMDB score, missing scores last
  movieId: { movieId: 1 },
};

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const titleCase = (s) => s.replace(/(^|\s)(\S)/g, (_m, space, ch) => space + ch.toUpperCase());

function createMoviesRepo(db, { catalog } = {}) {
  const movies = db.collection('movies_metadata');
  const tags = db.collection('movie_tags');

  async function findShortByIds(movieIds) {
    if (movieIds.length === 0) return new Map();
    const docs = await movies
      .find({ movieId: { $in: [...new Set(movieIds)] } }, { projection: SHORT_PROJECTION })
      .toArray();
    return new Map(docs.map((d) => [d.movieId, d]));
  }

  return {
    findShortByIds,

    /**
     * movieIds: optional pre-filter (e.g. movies with a tag).
     * sort "popular" ranks by the catalog's popularity score, the others use MongoDB sorts.
     */
    async search({ q, genre, year, cast, movieIds, sort, skip, limit }) {
      const filter = {};
      if (q) filter.$text = { $search: q };
      if (genre) filter.genres = genre;
      if (year !== undefined) filter.year = year;
      if (cast) filter.cast = cast; // exact name, uses the cast index
      if (movieIds) filter.movieId = { $in: movieIds };

      if (sort === 'popular' && catalog && Object.keys(filter).length === 0) {
        // No filter: page straight from the precomputed ranking. The ranking holds the
        // ~51k tagged movies, more than the deepest page (MAX_PAGE) can reach.
        const ranked = catalog.rankedIds();
        if (skip + limit <= ranked.length) {
          const pageIds = ranked.slice(skip, skip + limit);
          const [byId, total] = await Promise.all([findShortByIds(pageIds), movies.estimatedDocumentCount()]);
          return { items: pageIds.map((id) => byId.get(id)).filter(Boolean), total };
        }
      }

      if (sort === 'popular' && catalog) {
        // Fetch only ids (covered by indexes for most filters), rank in memory, then load one page.
        const ids = (await movies.find(filter, { projection: { _id: 0, movieId: 1 } }).toArray()).map((d) => d.movieId);
        ids.sort((a, b) => catalog.popularity(b) - catalog.popularity(a) || a - b);
        const pageIds = ids.slice(skip, skip + limit);
        const byId = await findShortByIds(pageIds);
        return { items: pageIds.map((id) => byId.get(id)).filter(Boolean), total: ids.length };
      }

      let projection = SHORT_PROJECTION;
      let sortSpec;
      if (sort === 'relevance' && q) {
        projection = { ...SHORT_PROJECTION, score: { $meta: 'textScore' } };
        sortSpec = { score: { $meta: 'textScore' }, movieId: 1 };
      } else {
        sortSpec = SORTS[sort] ?? SORTS.movieId;
      }

      const [items, total] = await Promise.all([
        movies.find(filter, { projection }).sort(sortSpec).skip(skip).limit(limit).toArray(),
        movies.countDocuments(filter),
      ]);
      return { items, total };
    },

    // Ids of movies whose top-5 tags include this tag (tags are stored lowercase).
    async movieIdsWithTag(tag) {
      const docs = await tags
        .find({ 'tags.tag': tag.toLowerCase() }, { projection: { _id: 0, movieId: 1 } })
        .toArray();
      return docs.map((d) => d.movieId);
    },

    async findById(movieId) {
      const [movie, tagsDoc] = await Promise.all([
        movies.findOne({ movieId }, { projection: { _id: 0 } }),
        tags.findOne({ movieId }, { projection: { _id: 0, tags: 1 } }),
      ]);
      return movie ? { movie, tagsDoc } : null;
    },

    async exists(movieId) {
      return (await movies.countDocuments({ movieId }, { limit: 1 })) > 0;
    },

    /**
     * Cast names starting with the query, most movies first.
     * Anchored regexes can use the cast index; we try the query as typed and in Title Case.
     */
    async suggestCast(query, limit = 10) {
      const variants = [...new Set([query, titleCase(query)])].map((v) => new RegExp(`^${escapeRegex(v)}`));
      return movies
        .aggregate([
          { $match: { cast: { $in: variants } } },
          { $unwind: '$cast' },
          { $match: { cast: { $in: variants } } },
          { $group: { _id: '$cast', movies: { $sum: 1 } } },
          { $sort: { movies: -1, _id: 1 } },
          { $limit: limit },
          { $project: { _id: 0, name: '$_id', movies: 1 } },
        ])
        .toArray();
    },
  };
}

module.exports = { createMoviesRepo, escapeRegex, titleCase };
