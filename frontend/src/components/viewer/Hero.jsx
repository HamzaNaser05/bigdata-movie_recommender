// Full-bleed hero with a big backdrop, rotating through a few featured movies.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

const ROTATE_MS = 9000;

function prefersReducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

export function HeroBackdrop({ imageUrl, children, className = '' }) {
  return (
    <section className={`hero ${className}`}>
      {imageUrl && <img className="hero-image" src={imageUrl} alt="" />}
      <div className="hero-shade" />
      <div className="hero-content">{children}</div>
    </section>
  );
}

export default function HeroCarousel({ movies }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused || movies.length < 2 || prefersReducedMotion()) return undefined;
    const t = setInterval(() => setIndex((i) => (i + 1) % movies.length), ROTATE_MS);
    return () => clearInterval(t);
  }, [paused, movies.length]);

  if (!movies.length) return <div className="hero hero-empty" />;
  const movie = movies[index];

  return (
    <div className="hero-carousel" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      {/* Stack every image so switching cross-fades without reloading. */}
      <div className="hero-stack" aria-hidden="true">
        {movies.map((m, i) => (
          <img key={m.movieId} src={m.heroImageUrl} alt="" className={`hero-image ${i === index ? 'active' : ''}`} />
        ))}
      </div>
      <HeroBackdrop className="hero-front">
        <span className="hero-kicker">Popular on MovieRec · #{index + 1}</span>
        <h1 className="hero-title">{movie.title}</h1>
        <div className="hero-meta">
          {movie.year && <span>{movie.year}</span>}
          {movie.voteAverage !== null && <span className="hero-score">★ {movie.voteAverage.toFixed(1)}</span>}
          {movie.genres.slice(0, 3).map((g) => <span key={g} className="hero-genre">{g}</span>)}
        </div>
        <p className="hero-overview">{movie.overview}</p>
        <div className="hero-actions">
          <Link to={`/title/${movie.movieId}`} className="btn btn-light">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2.2" /><path d="M12 11v6M12 7.5v.5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>
            More info
          </Link>
          <Link to={`/title/${movie.movieId}#similar`} className="btn btn-glass">More like this</Link>
        </div>
        {movies.length > 1 && (
          <div className="hero-dots" role="tablist" aria-label="Featured movies">
            {movies.map((m, i) => (
              <button key={m.movieId} role="tab" aria-selected={i === index} aria-label={m.title}
                className={i === index ? 'active' : ''} onClick={() => setIndex(i)} />
            ))}
          </div>
        )}
      </HeroBackdrop>
    </div>
  );
}
