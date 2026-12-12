import { useSearchParams } from 'react-router-dom';
import { useGenres } from '../../hooks/useAnalytics';
import { useMovieGrid } from '../../hooks/useViewer';
import { TileGrid } from '../../components/viewer/Tiles';

const SORTS = [
  ['popular', 'Most popular'],
  ['year', 'Newest'],
  ['rating', 'TMDB score'],
  ['title', 'A–Z'],
];

export default function Browse() {
  const [params, setParams] = useSearchParams();
  const genre = params.get('genre') ?? '';
  const sort = params.get('sort') ?? 'popular';
  const genres = useGenres('movieCount');
  const grid = useMovieGrid({ genre, sort });

  const set = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const movies = grid.data?.pages.flatMap((p) => p.data) ?? [];
  const total = grid.data?.pages[0]?.meta.total;

  return (
    <div className="viewer-page">
      <div className="page-title-row">
        <h1>{genre || 'All movies'}</h1>
        <label className="viewer-select">
          <span className="sr-only">Sort</span>
          <select value={sort} onChange={(e) => set('sort', e.target.value === 'popular' ? '' : e.target.value)}>
            {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
      </div>

      <div className="chip-row" role="group" aria-label="Genres">
        <button className={`vchip ${!genre ? 'active' : ''}`} onClick={() => set('genre', '')}>All</button>
        {genres.data?.map((g) => (
          <button key={g.genre} className={`vchip ${genre === g.genre ? 'active' : ''}`} onClick={() => set('genre', g.genre)}>
            {g.genre}
          </button>
        ))}
      </div>

      {total !== undefined && <p className="viewer-muted">{total.toLocaleString()} movies</p>}
      {grid.error && <div className="viewer-error"><p>{grid.error.message}</p></div>}
      <TileGrid movies={movies} />
      {grid.isLoading && <div className="viewer-muted center">Loading…</div>}
      {grid.hasNextPage && (
        <div className="center">
          <button className="btn btn-glass" onClick={() => grid.fetchNextPage()} disabled={grid.isFetchingNextPage}>
            {grid.isFetchingNextPage ? 'Loading…' : 'Load more'}
          </button>
        </div>
      )}
    </div>
  );
}
