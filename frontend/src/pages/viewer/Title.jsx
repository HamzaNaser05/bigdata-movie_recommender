import { useEffect } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useMovie, useSimilarMovies } from '../../hooks/useMovie';
import { HeroBackdrop } from '../../components/viewer/Hero';
import { Row } from '../../components/viewer/Tiles';

function Similar({ id }) {
  const { data } = useSimilarMovies(id);
  const location = useLocation();

  useEffect(() => {
    if (location.hash === '#similar' && data) {
      document.getElementById('similar')?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [location.hash, data]);

  return (
    <div id="similar">
      {data?.data.length ? (
        <Row title="More like this" subtitle="Similar audiences (MinHash LSH)" movies={data.data.map((s) => s.movie)} />
      ) : (
        data && <p className="viewer-muted rows-pad">No recommendations for this title yet.</p>
      )}
    </div>
  );
}

export default function Title() {
  const { id } = useParams();
  const { data: movie, error, isLoading } = useMovie(id);

  if (isLoading) return <div className="hero hero-empty" />;
  if (error) {
    return (
      <div className="viewer-page">
        <div className="viewer-error">
          <h2>{error.status === 404 ? 'Title not found' : 'Something went wrong'}</h2>
          <p>{error.message}</p>
          <Link to="/" className="btn btn-light">Back to home</Link>
        </div>
      </div>
    );
  }

  return (
    <>
      <HeroBackdrop imageUrl={movie.heroImageUrl} className="hero-title-page">
        <h1 className="hero-title">{movie.title}</h1>
        <div className="hero-meta">
          {movie.year && <span>{movie.year}</span>}
          {movie.voteAverage !== null && <span className="hero-score">★ {movie.voteAverage.toFixed(1)} TMDB</span>}
          {movie.genres.map((g) => (
            <Link key={g} to={`/movies?genre=${encodeURIComponent(g)}`} className="hero-genre">{g}</Link>
          ))}
        </div>
        <p className="hero-overview full">{movie.overview ?? 'No overview available.'}</p>
        <div className="hero-actions">
          <a href="#similar" className="btn btn-light">More like this</a>
        </div>
      </HeroBackdrop>

      <div className="title-details">
        <section>
          <h2 className="section-title">Cast</h2>
          {movie.cast.length ? (
            <div className="chip-row">
              {movie.cast.map((c) => (
                <Link key={c} className="vchip" to={`/search?cast=${encodeURIComponent(c)}`}>{c}</Link>
              ))}
            </div>
          ) : <p className="viewer-muted">No cast information.</p>}
        </section>
        <section>
          <h2 className="section-title">Tags</h2>
          {movie.tags.length ? (
            <div className="chip-row">
              {movie.tags.map((t) => (
                <Link key={t.tag} className="vchip" to={`/search?tag=${encodeURIComponent(t.tag)}`}>#{t.tag}</Link>
              ))}
            </div>
          ) : <p className="viewer-muted">No user tags yet.</p>}
        </section>
        <section className="title-facts">
          {movie.releaseDate && <div><span>Released</span>{new Date(movie.releaseDate).toLocaleDateString()}</div>}
          <div><span>Genres</span>{movie.genres.join(', ') || '—'}</div>
          <div><span>MovieLens id</span>{movie.movieId}</div>
        </section>
      </div>

      <div className="rows">
        <Similar id={id} />
      </div>
    </>
  );
}
