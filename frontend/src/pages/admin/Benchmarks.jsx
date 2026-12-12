import { useBenchmarks } from '../../hooks/useAnalytics';
import { BarChartCard, SERIES, compact } from '../../components/charts';
import BenchmarkTable from '../../components/BenchmarkTable';
import { ErrorBox, Loading, formatNumber } from '../../components/common';

const ms = (v) => (v === null || v === undefined ? '—' : `${Number(v).toLocaleString(undefined, { maximumFractionDigits: 1 })} ms`);
const pct = (v) => (v === null || v === undefined ? '—' : `${Number(v).toFixed(3)} %`);

// Documents from one run share createdAt; take the newest run of these algorithms.
function latestRun(rows, algorithms) {
  const matching = rows.filter((r) => algorithms.includes(r.algorithm));
  if (!matching.length) return [];
  const newest = matching.reduce((a, b) => (a.createdAt > b.createdAt ? a : b)).createdAt;
  return matching.filter((r) => r.createdAt === newest);
}

// HLL documents follow HllBenchmark.scala: one doc per method and dataset size.
function hllRows(run) {
  const bySize = new Map();
  for (const r of run) {
    const row = bySize.get(r.datasetSize) ?? { datasetSize: r.datasetSize };
    const rsd = r.parameters?.rsd;
    if (r.algorithm === 'Exact Count') {
      row.exactTime = r.metrics.averageTimeMs;
    } else if (rsd !== null && rsd !== undefined) {
      row[`err_${rsd}`] = r.metrics.relativeErrorPercent;
      row[`time_${rsd}`] = r.metrics.averageTimeMs;
    }
    bySize.set(r.datasetSize, row);
  }
  return [...bySize.values()].sort((a, b) => a.datasetSize - b.datasetSize)
    .map((row) => ({ ...row, size: compact(row.datasetSize) }));
}

function lshRows(run) {
  return run
    .filter((r) => r.parameters?.numHashTables !== undefined)
    .map((r) => ({
      tables: `${r.parameters.numHashTables} tables`,
      numHashTables: r.parameters.numHashTables,
      precision: r.metrics.precision,
      recall: r.metrics.recall,
      exact: r.metrics.exactRuntimeMs,
      approximate: r.metrics.approximateRuntimeMs,
    }))
    .sort((a, b) => a.numHashTables - b.numHashTables);
}

export default function Benchmarks() {
  const { data, error, isLoading } = useBenchmarks();
  if (isLoading) return <Loading />;

  const rows = data ?? [];
  const hll = hllRows(latestRun(rows, ['HyperLogLog++', 'Exact Count']));
  const lsh = lshRows(latestRun(rows, ['MinHashLSH']));
  const seeded = rows.some((r) => r.parameters?.source === 'seed');

  return (
    <div className="stack">
      <header className="page-header">
        <h1>Benchmarks</h1>
        <p className="muted">Exact vs approximate algorithms, from <code>GET /api/benchmarks</code>. Charts show the newest run.</p>
        {seeded && <span className="pill warning"><span className="dot" />Includes fake seed data (npm run seed)</span>}
      </header>
      <ErrorBox error={error} />

      {hll.length > 0 && (
        <div className="grid grid-2">
          <BarChartCard
            title="HyperLogLog++ relative error"
            subtitle="Lower is better. RSD is the target relative standard deviation."
            data={hll} xKey="size" xLabel="Dataset size" yFormat={(v) => `${v}%`}
            series={[
              { key: 'err_0.01', label: 'RSD 0.01', color: SERIES[0], format: pct },
              { key: 'err_0.05', label: 'RSD 0.05', color: SERIES[1], format: pct },
            ]}
          />
          <BarChartCard
            title="Distinct count runtime"
            subtitle="Average over repetitions, after a warm-up run."
            data={hll} xKey="size" xLabel="Dataset size" yFormat={compact}
            series={[
              { key: 'exactTime', label: 'Exact', color: SERIES[0], format: ms },
              { key: 'time_0.01', label: 'HLL RSD 0.01', color: SERIES[1], format: ms },
              { key: 'time_0.05', label: 'HLL RSD 0.05', color: SERIES[2], format: ms },
            ]}
          />
        </div>
      )}

      {lsh.length > 0 && (
        <div className="grid grid-2">
          <BarChartCard
            title="MinHash LSH quality"
            subtitle="Compared with exact Jaccard similarity (0–1)."
            data={lsh} xKey="tables" xLabel="Hash tables" yFormat={(v) => v.toFixed(1)}
            series={[
              { key: 'precision', label: 'Precision', color: SERIES[0], format: (v) => v.toFixed(3) },
              { key: 'recall', label: 'Recall', color: SERIES[1], format: (v) => v.toFixed(3) },
            ]}
          />
          <BarChartCard
            title="MinHash LSH runtime"
            data={lsh} xKey="tables" xLabel="Hash tables" yFormat={compact}
            series={[
              { key: 'exact', label: 'Exact Jaccard', color: SERIES[0], format: ms },
              { key: 'approximate', label: 'LSH', color: SERIES[1], format: ms },
            ]}
          />
        </div>
      )}

      <section className="card">
        <h2>All results ({formatNumber(rows.length)})</h2>
        <BenchmarkTable rows={rows} />
      </section>
    </div>
  );
}
