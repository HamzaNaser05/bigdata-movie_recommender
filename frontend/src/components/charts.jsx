// Chart building blocks on Recharts, following the dataviz rules:
// thin bars with 4px rounded data ends, recessive grid, hover tooltips,
// a legend for 2+ series, and a table view for every chart.
import { useState } from 'react';
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
} from 'recharts';

export const SERIES = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)'];

const axisProps = {
  tick: { fill: 'var(--text-secondary)', fontSize: 12 },
  tickLine: false,
  axisLine: { stroke: 'var(--border)' },
};

function ChartTooltip({ active, payload, label, series, labelFormatter }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="chart-tooltip">
      <strong>{labelFormatter ? labelFormatter(label) : label}</strong>
      {payload.map((p) => {
        const s = series.find((x) => x.key === p.dataKey);
        return (
          <div className="row" key={p.dataKey}>
            <span className="swatch" style={{ background: s?.color }} />
            <span>{s?.label}:</span>
            <strong>{s?.format ? s.format(p.value) : p.value}</strong>
          </div>
        );
      })}
    </div>
  );
}

export function Legend({ series }) {
  if (series.length < 2) return null;
  return (
    <div className="legend">
      {series.map((s) => (
        <span key={s.key}><i style={{ background: s.color }} />{s.label}</span>
      ))}
    </div>
  );
}

function DataTable({ data, xKey, xLabel, series }) {
  return (
    <div className="table-wrap" style={{ maxHeight: 320, overflowY: 'auto' }}>
      <table>
        <thead>
          <tr>
            <th>{xLabel}</th>
            {series.map((s) => <th className="num" key={s.key}>{s.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {data.map((row) => (
            <tr key={row[xKey]}>
              <td>{row[xKey]}</td>
              {series.map((s) => (
                <td className="num" key={s.key}>{s.format ? s.format(row[s.key]) : row[s.key]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Card with a bar chart and a chart/table toggle.
 * series: [{ key, label, color, format }]
 */
export function BarChartCard({
  title, subtitle, data, xKey, xLabel = xKey, series, height = 280, layout = 'horizontal',
  yFormat, xTickFormatter, labelFormatter,
}) {
  const [view, setView] = useState('chart');
  const vertical = layout === 'vertical';
  const barSize = series.length > 1 ? 12 : vertical ? 14 : undefined;
  const radius = vertical ? [0, 4, 4, 0] : [4, 4, 0, 0];

  return (
    <section className="card">
      <div className="card-head">
        <h2>{title}</h2>
        <button className="view-toggle" onClick={() => setView(view === 'chart' ? 'table' : 'chart')}>
          {view === 'chart' ? 'Show table' : 'Show chart'}
        </button>
      </div>
      {subtitle && <p className="muted small" style={{ marginTop: 0 }}>{subtitle}</p>}
      {view === 'table' ? (
        <DataTable data={data} xKey={xKey} xLabel={xLabel} series={series} />
      ) : (
        <>
          <Legend series={series} />
          <ResponsiveContainer width="100%" height={height}>
            <BarChart data={data} layout={vertical ? 'vertical' : 'horizontal'} barGap={2} barCategoryGap="20%"
              margin={{ top: 4, right: 12, bottom: 4, left: vertical ? 8 : 0 }}>
              <CartesianGrid stroke="var(--grid)" vertical={vertical} horizontal={!vertical} />
              {vertical ? (
                <>
                  <XAxis type="number" {...axisProps} tickFormatter={yFormat} />
                  <YAxis type="category" dataKey={xKey} {...axisProps} width={110} interval={0} />
                </>
              ) : (
                <>
                  <XAxis dataKey={xKey} {...axisProps} tickFormatter={xTickFormatter} minTickGap={8} />
                  <YAxis {...axisProps} tickFormatter={yFormat} width={64} />
                </>
              )}
              <Tooltip cursor={{ fill: 'var(--surface-2)' }}
                content={<ChartTooltip series={series} labelFormatter={labelFormatter} />} />
              {series.map((s) => (
                <Bar key={s.key} dataKey={s.key} fill={s.color} radius={radius} barSize={barSize}
                  stroke="var(--surface-1)" strokeWidth={series.length > 1 ? 1 : 0} isAnimationActive={false} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </>
      )}
    </section>
  );
}

export const compact = (n) =>
  Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(n);
