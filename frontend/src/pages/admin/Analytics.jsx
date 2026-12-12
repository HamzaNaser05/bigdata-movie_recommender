import { useState } from 'react';
import { useGenres, useYears } from '../../hooks/useAnalytics';
import GenreChart from '../../components/GenreChart';
import { BarChartCard, SERIES, compact } from '../../components/charts';
import { ErrorBox, Loading, formatNumber, formatRating } from '../../components/common';

export default function Analytics() {
  const [metric, setMetric] = useState('ratingCount');
  const [from, setFrom] = useState(1950);
  const [to, setTo] = useState(2023);
  const genres = useGenres();
  // Only send years the API accepts, so half-typed values don't cause 400s.
  const validYear = (y) => (y >= 1800 && y <= 2100 ? y : undefined);
  const range = { from: validYear(from), to: validYear(to) };
  if (range.from && range.to && range.from > range.to) range.to = undefined;
  const years = useYears(range);

  return (
    <div className="stack">
      <header className="page-header">
        <h1>Analytics</h1>
        <p className="muted">
          Spark batch results from <code>genre_analytics</code> and <code>year_analytics</code>.
          Genre totals are not additive: a movie can have several genres.
        </p>
      </header>

      <div className="toolbar" style={{ marginBottom: 0 }}>
        <label className="field">Genre metric
          <select value={metric} onChange={(e) => setMetric(e.target.value)}>
            <option value="ratingCount">Number of ratings</option>
            <option value="averageRating">Average rating</option>
            <option value="movieCount">Number of movies</option>
          </select>
        </label>
        <label className="field">Years from
          <input type="number" value={from} onChange={(e) => setFrom(Number(e.target.value))} style={{ width: 100 }} />
        </label>
        <label className="field">to
          <input type="number" value={to} onChange={(e) => setTo(Number(e.target.value))} style={{ width: 100 }} />
        </label>
      </div>

      <ErrorBox error={genres.error || years.error} />
      {genres.isLoading && <Loading />}
      {genres.data && <GenreChart genres={genres.data} metric={metric} />}

      {years.data && (
        <div className="grid grid-2">
          <BarChartCard
            title="Ratings by release year"
            data={years.data}
            xKey="year"
            xLabel="Year"
            yFormat={compact}
            series={[{ key: 'ratingCount', label: 'Ratings', color: SERIES[0], format: formatNumber }]}
          />
          <BarChartCard
            title="Movies by release year"
            data={years.data}
            xKey="year"
            xLabel="Year"
            yFormat={compact}
            series={[{ key: 'movieCount', label: 'Movies', color: SERIES[0], format: formatNumber }]}
          />
          <BarChartCard
            title="Average rating by release year"
            subtitle="MovieLens scale 0.5–5. Years with few ratings swing more."
            data={years.data.filter((y) => y.averageRating !== null)}
            xKey="year"
            xLabel="Year"
            yFormat={(v) => v.toFixed(1)}
            series={[{ key: 'averageRating', label: 'Average rating', color: SERIES[0], format: (v) => formatRating(v) }]}
          />
        </div>
      )}
    </div>
  );
}
