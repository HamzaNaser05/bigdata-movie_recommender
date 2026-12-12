// Turn MongoDB documents into the API shapes from docs/api-contract.md.
const {
  posterUrl, posterUrlLarge, backdropUrl, backdropUrlSmall, backdropUrlOriginal,
} = require('../services/tmdbImages');

// Fields needed for the short form; use as a MongoDB projection.
const SHORT_PROJECTION = {
  _id: 0,
  movieId: 1,
  title: 1,
  year: 1,
  genres: 1,
  vote_average: 1,
  poster_path: 1,
  backdrop_path: 1,
};

function toMovieShort(doc) {
  return {
    movieId: doc.movieId,
    title: doc.title,
    year: doc.year ?? null,
    genres: doc.genres ?? [],
    voteAverage: doc.vote_average ?? null,
    posterUrl: posterUrl(doc.poster_path),
    // Landscape image for row cards; null for about 10,000 movies.
    backdropUrl: backdropUrlSmall(doc.backdrop_path),
  };
}

// Short form plus what a full-screen hero needs.
function toMovieHero(doc) {
  return {
    ...toMovieShort(doc),
    overview: doc.overview ?? null,
    heroImageUrl: backdropUrlOriginal(doc.backdrop_path),
  };
}

function toMovieFull(doc, tagsDoc) {
  return {
    ...toMovieShort(doc),
    tmdbId: doc.tmdbId ?? null,
    overview: doc.overview ?? null,
    releaseDate: doc.release_date ? doc.release_date.toISOString() : null,
    posterUrlLarge: posterUrlLarge(doc.poster_path),
    backdropUrl: backdropUrl(doc.backdrop_path),
    heroImageUrl: backdropUrlOriginal(doc.backdrop_path),
    cast: doc.cast ?? [],
    tags: (tagsDoc?.tags ?? []).map((t) => ({ tag: t.tag, count: Number(t.count) })),
  };
}

module.exports = { SHORT_PROJECTION, toMovieShort, toMovieHero, toMovieFull };
