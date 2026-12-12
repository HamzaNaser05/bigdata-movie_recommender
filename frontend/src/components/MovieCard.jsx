import { useState } from 'react';
import { Link } from 'react-router-dom';

// Poster with a text fallback: about 2,300 movies have no poster.
export function Poster({ url, title, className = 'poster' }) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) {
    return <div className={className} role="img" aria-label={`No poster for ${title}`}>{title}</div>;
  }
  return <img className={className} src={url} alt={`Poster for ${title}`} loading="lazy" onError={() => setFailed(true)} />;
}

export default function MovieCard({ movie, extra }) {
  return (
    <Link to={`/admin/movies/${movie.movieId}`} className="movie-card">
      <Poster url={movie.posterUrl} title={movie.title} />
      <span className="title">{movie.title || <em className="muted">Untitled</em>}</span>
      <span className="muted small">
        {movie.year ?? 'Unknown year'}
        {movie.voteAverage !== null && ` · TMDB ${movie.voteAverage.toFixed(1)}`}
      </span>
      {extra}
    </Link>
  );
}
