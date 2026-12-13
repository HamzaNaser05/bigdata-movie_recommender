
import { Link, useParams } from 'react-router-dom';
import { useMovie, useSimilarMovies } from '../../hooks/useMovie';
import MovieCard, { Poster } from '../../components/MovieCard';
import { ErrorBox, Loading } from '../../components/common';

function SimilarMovies({ id }) {
    const { data, error, isLoading } = useSimilarMovies(id);
    return (
        <section className="card">
            <h2>Similar movies</h2>
            <p className="muted small" style={{ marginTop: 0 }}>
                From <code>movie_similarities</code> (MinHash LSH)
                {data?.meta.generatedAt && ` · generated ${new Date(data.meta.generatedAt).toLocaleString()}`}
            </p>
            <ErrorBox error={error} />
            {isLoading && <Loading />}
            {data && data.data.length === 0 && <div className="empty">No recommendations for this movie yet.</div>}
            {data && data.data.length > 0 && (
                <div className="movie-grid">
                    {data.data.map((s) => (
                        <MovieCard
                            key={s.movie.movieId}
                            movie={s.movie}
                            extra={
                                <span className="pill" title="Jaccard similarity">
                  #{s.rank} · Similarity: {(s.similarityScore * 100).toFixed(2)}%
                </span>
                            }
                        />
                    ))}
                </div>
            )}
        </section>
    );
}

export default function MovieDetail() {
    const { id } = useParams();
    const { data: movie, error, isLoading } = useMovie(id);

    if (isLoading) return <Loading />;
    if (error) {
        return (
            <div className="stack">
                <ErrorBox error={error} />
                <Link to="/admin/catalog">← Back to catalog</Link>
            </div>
        );
    }

    return (
        <div className="stack">
            <div className="detail-hero" style={movie.backdropUrl ? { backgroundImage: `url(${movie.backdropUrl})` } : undefined}>
                <div className="detail-hero-inner">
                    <Poster url={movie.posterUrlLarge} title={movie.title} />
                    <div className="stack" style={{ gap: 10 }}>
                        <div>
                            <h1>{movie.title} {movie.year && <span className="muted">({movie.year})</span>}</h1>
                            <div className="muted small">
                                {movie.releaseDate ? new Date(movie.releaseDate).toLocaleDateString() : 'Release date unknown'}
                                {' · '}MovieLens id {movie.movieId}{movie.tmdbId && ` · TMDB id ${movie.tmdbId}`}
                            </div>
                        </div>
                        <div className="chips">
                            {movie.genres.map((g) => <Link key={g} className="chip" to={`/admin/catalog?genre=${encodeURIComponent(g)}`}>{g}</Link>)}
                        </div>
                        {movie.voteAverage !== null && (
                            <div><span className="score">{movie.voteAverage.toFixed(1)}</span> <span className="muted">/ 10 TMDB</span></div>
                        )}
                        <p style={{ margin: 0, maxWidth: 720 }}>{movie.overview ?? <em className="muted">No overview available.</em>}</p>
                    </div>
                </div>
            </div>

            <div className="grid grid-2">
                <section className="card">
                    <h2>Cast</h2>
                    {movie.cast.length ? (
                        <div className="chips">{movie.cast.map((c) => <span className="chip" key={c}>{c}</span>)}</div>
                    ) : <span className="muted">No cast information.</span>}
                </section>
                <section className="card">
                    <h2>Top tags</h2>
                    {movie.tags.length ? (
                        <div className="chips">{movie.tags.map((t) => <span className="chip" key={t.tag}>{t.tag} · {t.count}</span>)}</div>
                    ) : <span className="muted">No user tags.</span>}
                </section>
            </div>

            <SimilarMovies id={id} />
        </div>
    );
}
