import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMovieSearch } from '../../hooks/useMovie';
import { useGenres } from '../../hooks/useAnalytics';
import MovieCard from '../../components/MovieCard';
import { ErrorBox, Loading, Pager } from '../../components/common';

const SORTS = [
  ['relevance', 'Relevance (with search) / id'],
  ['popular', 'Most popular (tag count)'],
  ['title', 'Title A–Z'],
  ['year', 'Newest first'],
  ['rating', 'TMDB score'],
];

// Filters live in the URL, so a search can be shared and the back button works.
export default function Search() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const genre = params.get('genre') ?? '';
  const year = params.get('year') ?? '';
  const sort = params.get('sort') ?? 'relevance';
  const page = Number(params.get('page') ?? 1);

  const [draft, setDraft] = useState(q);
  useEffect(() => setDraft(q), [q]);

  const genres = useGenres('genre');
  const { data, error, isLoading, isFetching } = useMovieSearch({ q, genre, year, sort, page, limit: 24 });

  const update = (changes) => {
    const next = new URLSearchParams(params);
    Object.entries({ page: 1, ...changes }).forEach(([k, v]) => (v === '' || v === null ? next.delete(k) : next.set(k, v)));
    if (next.get('page') === '1') next.delete('page');
    setParams(next);
  };

  return (
    <div>
      <header className="page-header">
        <h1>Catalog</h1>
        <p className="muted">Searches <code>GET /api/movies</code> (MongoDB text index on titles, whole words).</p>
      </header>

      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); update({ q: draft.trim() }); }}>
        <label className="field">Title
          <input type="search" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="e.g. toy story" />
        </label>
        <label className="field">Genre
          <select value={genre} onChange={(e) => update({ genre: e.target.value })}>
            <option value="">All genres</option>
            {genres.data?.map((g) => <option key={g.genre} value={g.genre}>{g.genre}</option>)}
          </select>
        </label>
        <label className="field">Year
          <input type="number" min="1874" max="2100" value={year} style={{ width: 100 }}
            onChange={(e) => update({ year: e.target.value })} />
        </label>
        <label className="field">Sort
          <select value={sort} onChange={(e) => update({ sort: e.target.value })}>
            {SORTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <button type="submit" className="primary">Search</button>
        {(q || genre || year || sort !== 'relevance') && (
          <button type="button" onClick={() => setParams({})}>Reset</button>
        )}
        {isFetching && !isLoading && <span className="muted small">Updating…</span>}
      </form>

      <ErrorBox error={error} />
      {isLoading && <Loading />}
      {data && data.data.length === 0 && <div className="empty">No movies match these filters.</div>}
      {data && data.data.length > 0 && (
        <>
          <div className="movie-grid" style={{ opacity: isFetching ? 0.6 : 1 }}>
            {data.data.map((m) => <MovieCard key={m.movieId} movie={m} />)}
          </div>
          <Pager meta={data.meta} page={page} onPage={(p) => update({ page: p })} />
        </>
      )}
    </div>
  );
}
