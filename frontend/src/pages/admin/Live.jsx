import { useTrending, useAlerts } from '../../hooks/useAnalytics';
import TrendingList, { AlertsList, WindowLabel } from '../../components/TrendingList';
import { BarChartCard, SERIES } from '../../components/charts';
import { ErrorBox, formatNumber } from '../../components/common';

export default function Live() {
  const trending = useTrending(10);
  const alerts = useAlerts(30);
  const items = trending.data?.data ?? [];

  return (
    <div className="stack">
      <header className="page-header">
        <h1>Live trending</h1>
        <p className="muted">
            From the Spark streaming job: 15-minute windows sliding
            every 5 minutes. Live updates via WebSocket with automatic
            polling fallback.
        </p>
      </header>
      <ErrorBox error={trending.error || alerts.error} />

      <section className="card">
        <div className="card-head">
          <h2>Top 10 in the latest window</h2>
          <span style={{ marginLeft: 'auto' }}><WindowLabel meta={trending.data?.meta} /></span>
        </div>
        <TrendingList items={items} />
      </section>

      {items.length > 0 && (
        <BarChartCard
          title="Exact ratings vs approximate unique users"
          subtitle="Unique users are estimated with HyperLogLog++; they should sit just below the rating count."
          data={items.slice(0, 10).map((t) => ({ title: t.movie.title.slice(0, 22), ...t }))}
          xKey="title" xLabel="Movie" layout="vertical" height={340}
          series={[
            { key: 'ratingCount', label: 'Ratings', color: SERIES[0], format: formatNumber },
            { key: 'approxDistinctUsers', label: '~Unique users', color: SERIES[1], format: formatNumber },
          ]}
          labelFormatter={(l) => l}
        />
      )}

      <section className="card">
        <h2>Trending alerts</h2>
        <p className="muted small" style={{ marginTop: 0 }}>
          Raised when a movie gets more than 50 ratings with an average of at least 4.0 in one window.
        </p>
        <AlertsList alerts={alerts.data} />
      </section>
    </div>
  );
}
