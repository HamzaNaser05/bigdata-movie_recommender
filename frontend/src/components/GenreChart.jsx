import { BarChartCard, SERIES, compact } from './charts';
import { formatNumber, formatRating } from './common';

const METRICS = {
  ratingCount: { label: 'Ratings', format: formatNumber, axis: compact },
  averageRating: { label: 'Average rating (0.5–5)', format: (v) => formatRating(v), axis: (v) => v.toFixed(1) },
  movieCount: { label: 'Movies', format: formatNumber, axis: compact },
};

// One metric per chart (never two scales on one axis).
export default function GenreChart({ genres, metric = 'ratingCount', title }) {
  const m = METRICS[metric];
  const data = [...genres]
    .filter((g) => g[metric] !== null)
    .sort((a, b) => b[metric] - a[metric]);

  return (
    <BarChartCard
      title={title ?? `${m.label} by genre`}
      data={data}
      xKey="genre"
      xLabel="Genre"
      layout="vertical"
      height={Math.max(220, data.length * 24)}
      yFormat={m.axis}
      series={[{ key: metric, label: m.label, color: SERIES[0], format: m.format }]}
    />
  );
}
