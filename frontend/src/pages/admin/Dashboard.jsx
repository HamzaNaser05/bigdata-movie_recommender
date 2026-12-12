import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api/rest';
import { useHealth, useGenres, useYears, useBenchmarks, useTrending, useAlerts } from '../../hooks/useAnalytics';
import { ErrorBox, StatusPill, formatNumber } from '../../components/common';
import GenreChart from '../../components/GenreChart';
import TrendingList, { AlertsList, WindowLabel } from '../../components/TrendingList';

function Stat({ label, value, to }) {
  const body = (
    <>
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
    </>
  );
  return <div className="card">{to ? <Link to={to} style={{ color: 'inherit' }}>{body}</Link> : body}</div>;
}

export default function Dashboard() {
  const health = useHealth();
  const movies = useQuery({ queryKey: ['movies-total'], queryFn: ({ signal }) => api.movies({ limit: 1 }, { signal }) });
  const genres = useGenres();
  const years = useYears();
  const benchmarks = useBenchmarks();
  const trending = useTrending(5);
  const alerts = useAlerts(5);

  return (
    <div className="stack">
      <header className="page-header">
        <h1>Dashboard</h1>
        <p className="muted">System health, live trending and batch analytics at a glance.</p>
      </header>

      <section className="card">
        <h2>Backend health</h2>
        {health.data ? (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <StatusPill state={health.data.status} label="API" />
            <StatusPill state={health.data.mongo} label="MongoDB" />
            <StatusPill state={health.data.redis} label="Redis" />
          </div>
        ) : (
          <ErrorBox error={health.error} />
        )}
      </section>

      <div className="grid grid-4">
        <Stat label="Movies" value={formatNumber(movies.data?.meta.total)} to="/admin/catalog" />
        <Stat label="Genres" value={formatNumber(genres.data?.length)} to="/admin/analytics" />
        <Stat label="Release years" value={formatNumber(years.data?.length)} to="/admin/analytics" />
        <Stat label="Benchmark results" value={formatNumber(benchmarks.data?.length)} to="/admin/benchmarks" />
      </div>

      <ErrorBox error={movies.error || genres.error} />

      <div className="grid grid-2">
        <section className="card">
          <div className="card-head">
            <h2>Trending now</h2>
            <Link to="/admin/live" className="small" style={{ marginLeft: 'auto' }}>All live data ›</Link>
          </div>
          <WindowLabel meta={trending.data?.meta} />
          <TrendingList items={trending.data?.data} />
        </section>
        <section className="card">
          <div className="card-head">
            <h2>Latest alerts</h2>
            <Link to="/admin/live" className="small" style={{ marginLeft: 'auto' }}>All alerts ›</Link>
          </div>
          <AlertsList alerts={alerts.data} />
        </section>
      </div>

      {genres.data && <GenreChart genres={genres.data.slice(0, 10)} title="Top 10 genres by number of ratings" />}
    </div>
  );
}
