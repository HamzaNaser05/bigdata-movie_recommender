// Viewer building blocks: landscape tiles, horizontal rows, grids.
import { useRef, useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';

export function MovieTile({ movie, rank }) {
  const [failed, setFailed] = useState(false);
  const image = movie.backdropUrl && !failed ? movie.backdropUrl : null;

  return (
    <Link to={`/title/${movie.movieId}`} className={`tile ${rank ? 'tile-ranked' : ''}`} aria-label={movie.title}>
      {rank && <span className="tile-rank" aria-hidden="true">{rank}</span>}
      <span className="tile-frame">
        {image ? (
          <img src={image} alt="" loading="lazy" onError={() => setFailed(true)} />
        ) : movie.posterUrl ? (
          <img src={movie.posterUrl} alt="" loading="lazy" className="tile-poster-fallback" />
        ) : (
          <span className="tile-blank" />
        )}
        <span className="tile-caption">
          <span className="tile-title">{movie.title}</span>
          <span className="tile-meta">
            {movie.year ?? ''}
            {movie.voteAverage !== null && movie.voteAverage !== undefined && <> · ★ {movie.voteAverage.toFixed(1)}</>}
          </span>
        </span>
      </span>
    </Link>
  );
}

// A row that scrolls sideways with snap points, arrow buttons and keyboard arrows.
export function Row({ title, subtitle, movies, ranked = false, moreLink }) {
  const scroller = useRef(null);
  const [edges, setEdges] = useState({ start: true, end: false });

  const update = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    setEdges({ start: el.scrollLeft < 8, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 8 });
  }, []);

  useEffect(() => {
    update();
    const el = scroller.current;
    const ro = new ResizeObserver(update);
    if (el) ro.observe(el);
    return () => ro.disconnect();
  }, [update, movies]);

  const page = (dir) => {
    const el = scroller.current;
    el?.scrollBy({ left: dir * el.clientWidth * 0.9, behavior: 'smooth' });
  };

  return (
    <section className="row" aria-label={title}>
      <div className="row-head">
        <h2>{title}</h2>
        {subtitle && <span className="row-sub">{subtitle}</span>}
        {moreLink && <Link to={moreLink} className="row-more">Explore all ›</Link>}
      </div>
      <div className="row-body">
        <button className="row-arrow left" onClick={() => page(-1)} disabled={edges.start} aria-label={`Scroll ${title} left`}>‹</button>
        <div
          className="row-scroller"
          ref={scroller}
          onScroll={update}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') { e.preventDefault(); page(1); }
            if (e.key === 'ArrowLeft') { e.preventDefault(); page(-1); }
          }}
        >
          {movies.map((m) => <MovieTile key={m.movieId} movie={m} rank={ranked ? m.rank : undefined} />)}
        </div>
        <button className="row-arrow right" onClick={() => page(1)} disabled={edges.end} aria-label={`Scroll ${title} right`}>›</button>
      </div>
    </section>
  );
}

export function TileGrid({ movies }) {
  return (
    <div className="tile-grid">
      {movies.map((m) => <MovieTile key={m.movieId} movie={m} />)}
    </div>
  );
}

export function RowSkeleton() {
  return (
    <section className="row" aria-hidden="true">
      <div className="row-head"><span className="skeleton skeleton-title" /></div>
      <div className="row-scroller">
        {Array.from({ length: 6 }, (_, i) => <span key={i} className="tile skeleton-tile" />)}
      </div>
    </section>
  );
}
