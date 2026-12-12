// Search by title, cast member or tag. The active search lives in the URL:
//   /search?q=matrix   /search?cast=Tom%20Hanks   /search?tag=pixar
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useCastSuggestions, useDebounced, useMovieGrid, useTagSuggestions } from '../../hooks/useViewer';
import { TileGrid } from '../../components/viewer/Tiles';

const MODES = [
  { id: 'q', label: 'Title', placeholder: 'Search movie titles, e.g. "matrix"' },
  { id: 'cast', label: 'Cast', placeholder: 'Type an actor, e.g. "tom hanks"' },
  { id: 'tag', label: 'Tag', placeholder: 'Type a tag, e.g. "time travel"' },
];

function activeSearch(params) {
  for (const m of MODES) {
    const value = params.get(m.id);
    if (value) return { mode: m.id, value };
  }
  return { mode: null, value: '' };
}

function Suggestions({ mode, text, onPick }) {
  const debounced = useDebounced(text.trim());
  const cast = useCastSuggestions(mode === 'cast' ? debounced : '');
  const tags = useTagSuggestions(mode === 'tag' ? debounced : '');

  const items = mode === 'cast'
    ? (debounced.length >= 2 ? cast.data ?? [] : []).map((c) => ({ value: c.name, label: c.name, count: c.movies }))
    : mode === 'tag' && debounced
      ? (tags.data ?? []).map((t) => ({ value: t.tag, label: t.tag, count: t.movies }))
      : [];

  if (!items.length) return null;
  return (
    <ul className="suggestions" role="listbox">
      {items.map((s) => (
        <li key={s.value}>
          <button type="button" role="option" aria-selected="false" onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(s.value)}>
            <span>{s.label}</span>
            <span className="viewer-muted">{s.count} {s.count === 1 ? 'movie' : 'movies'}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function PopularTags({ onPick }) {
  const { data } = useTagSuggestions('');
  if (!data?.length) return null;
  return (
    <section>
      <h2 className="section-title">Popular tags</h2>
      <div className="chip-row">
        {data.map((t) => <button key={t.tag} className="vchip" onClick={() => onPick(t.tag)}>{t.tag}</button>)}
      </div>
    </section>
  );
}

export default function Search() {
  const [params, setParams] = useSearchParams();
  const current = activeSearch(params);
  const [mode, setMode] = useState(current.mode ?? 'q');
  const [text, setText] = useState(current.value);
  const [focused, setFocused] = useState(false);
  const inputRef = useRef(null);

  // Follow URL changes (e.g. clicking a cast chip on a movie page).
  useEffect(() => {
    if (current.mode) {
      setMode(current.mode);
      setText(current.value);
    }
  }, [current.mode, current.value]);

  const run = (m, value) => {
    const v = value.trim();
    setParams(v ? { [m]: v } : {});
    setText(v);
    setFocused(false);
    inputRef.current?.blur();
  };

  const grid = useMovieGrid({ [current.mode ?? 'q']: current.value, sort: current.mode === 'q' ? 'relevance' : 'popular' },
    { enabled: Boolean(current.mode) });
  const movies = grid.data?.pages.flatMap((p) => p.data) ?? [];
  const total = grid.data?.pages[0]?.meta.total;
  const modeInfo = MODES.find((m) => m.id === mode);
  const label = { q: 'Titles matching', cast: 'Movies with', tag: 'Movies tagged' }[current.mode];

  return (
    <div className="viewer-page">
      <h1>Search</h1>

      <form className="search-panel" onSubmit={(e) => { e.preventDefault(); run(mode, text); }}>
        <div className="mode-tabs" role="tablist" aria-label="Search by">
          {MODES.map((m) => (
            <button key={m.id} type="button" role="tab" aria-selected={mode === m.id}
              className={mode === m.id ? 'active' : ''}
              onClick={() => { setMode(m.id); setText(''); inputRef.current?.focus(); }}>
              {m.label}
            </button>
          ))}
        </div>
        <div className="search-field">
          <input ref={inputRef} type="search" value={text} placeholder={modeInfo.placeholder}
            onChange={(e) => setText(e.target.value)}
            onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
            aria-label={`Search by ${modeInfo.label.toLowerCase()}`} autoComplete="off" />
          <button type="submit" className="btn btn-light">Search</button>
          {focused && mode !== 'q' && <Suggestions mode={mode} text={text} onPick={(v) => run(mode, v)} />}
        </div>
      </form>

      {!current.mode && <PopularTags onPick={(t) => run('tag', t)} />}

      {current.mode && (
        <section>
          <h2 className="section-title">
            {label} <span className="accent">“{current.value}”</span>
            {total !== undefined && <span className="viewer-muted"> · {total.toLocaleString()}</span>}
          </h2>
          {grid.error && <div className="viewer-error"><p>{grid.error.message}</p></div>}
          {grid.isLoading && <div className="viewer-muted">Searching…</div>}
          {!grid.isLoading && movies.length === 0 && (
            <div className="viewer-empty">
              No movies found.
              {current.mode === 'cast' && ' Cast names must match exactly; pick one from the suggestions.'}
              {current.mode === 'q' && ' Title search matches whole words.'}
            </div>
          )}
          <TileGrid movies={movies} />
          {grid.hasNextPage && (
            <div className="center">
              <button className="btn btn-glass" onClick={() => grid.fetchNextPage()} disabled={grid.isFetchingNextPage}>
                {grid.isFetchingNextPage ? 'Loading…' : 'Load more'}
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
