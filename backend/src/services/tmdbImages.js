// TMDB image URLs. MongoDB stores relative paths like "/abc.jpg"; images need no API key.
const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p/';

function tmdbImageUrl(path, size) {
  if (!path) return null;
  return `${TMDB_IMAGE_BASE}${size}${path.startsWith('/') ? '' : '/'}${path}`;
}

const posterUrl = (path) => tmdbImageUrl(path, 'w342');
const posterUrlLarge = (path) => tmdbImageUrl(path, 'w780');
const backdropUrl = (path) => tmdbImageUrl(path, 'w1280');
const backdropUrlSmall = (path) => tmdbImageUrl(path, 'w780');
// Full-screen hero backgrounds.
const backdropUrlOriginal = (path) => tmdbImageUrl(path, 'original');

module.exports = { tmdbImageUrl, posterUrl, posterUrlLarge, backdropUrl, backdropUrlSmall, backdropUrlOriginal };
