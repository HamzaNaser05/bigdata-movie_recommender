import { formatNumber } from './common';

const show = (v) => {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'number') return Number.isInteger(v) ? formatNumber(v) : v.toLocaleString(undefined, { maximumFractionDigits: 4 });
  return String(v);
};

// Raw benchmark documents. parameters/metrics differ per algorithm, so they are listed as key=value.
export default function BenchmarkTable({ rows }) {
  if (!rows.length) return <div className="empty">No benchmark results yet</div>;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Algorithm</th>
            <th className="num">Dataset size</th>
            <th>Parameters</th>
            <th>Metrics</th>
            <th>Created</th>
            <th>Run id</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.runId}>
              <td>{r.algorithm}</td>
              <td className="num">{formatNumber(r.datasetSize)}</td>
              <td className="small">{Object.entries(r.parameters ?? {}).map(([k, v]) => `${k}=${show(v)}`).join(', ')}</td>
              <td className="small">{Object.entries(r.metrics ?? {}).map(([k, v]) => `${k}=${show(v)}`).join(', ')}</td>
              <td className="small">{new Date(r.createdAt).toLocaleString()}</td>
              <td className="small muted">{r.runId}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
