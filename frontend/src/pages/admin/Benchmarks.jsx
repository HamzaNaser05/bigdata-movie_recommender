
import { useBenchmarks } from '../../hooks/useAnalytics';
import { BarChartCard, SERIES, compact } from '../../components/charts';
import BenchmarkTable from '../../components/BenchmarkTable';
import { ErrorBox, Loading, formatNumber } from '../../components/common';

const ms = (v) => (v === null || v === undefined ? '—' : `${Number(v).toLocaleString(undefined, { maximumFractionDigits: 1 })} ms`);
const pct = (v) => (v === null || v === undefined ? '—' : `${Number(v).toFixed(3)} %`);

function latestRun(rows, algorithms) {
    const matching = rows.filter((r) => algorithms.includes(r.algorithm));
    if (!matching.length) return [];
    const newest = matching.reduce((a, b) => (a.createdAt > b.createdAt ? a : b)).createdAt;
    return matching.filter((r) => r.createdAt === newest);
}

function latestLshResults(rows) {
    const matching = rows
        .filter((r) => r.algorithm === 'MinHashLSH' && r.parameters?.numHashTables !== undefined)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    if (!matching.length) return [];

    const newest = matching[0];
    const byTables = new Map();

    for (const r of matching) {
        if (r.datasetSize !== newest.datasetSize) continue;
        const tables = r.parameters.numHashTables;
        if (!byTables.has(tables)) byTables.set(tables, r);
    }

    return [...byTables.values()];
}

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
    const hllRun = latestRun(rows, ['HyperLogLog++', 'Exact Count']);
    const hll = hllRows(hllRun);
    const lsh = lshRows(latestLshResults(rows));
    const source = hllRun[0]?.parameters?.source;
    const sourceLabel = source === 'kafka-sample'
        ? 'MovieLens ratings exported from Kafka'
        : source === 'kafka'
            ? 'MovieLens ratings read directly from Kafka'
            : 'Source not specified';

    return (
        <div className="stack">
            <header className="page-header">
                <h1>Benchmarks</h1>
                <p className="muted">Exact vs approximate algorithms using MovieLens data. Results loaded from MongoDB.</p>
            </header>
            <ErrorBox error={error} />

            {hll.length > 0 && (
                <>
                    <p className="muted">HyperLogLog++ data source: {sourceLabel}</p>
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
                </>
            )}

            {lsh.length > 0 && (
                <div className="grid grid-2">
                    <BarChartCard
                        title="MinHash LSH quality"
                        subtitle="Latest result per hash table configuration, compared with exact Jaccard similarity."
                        data={lsh} xKey="tables" xLabel="Hash tables" yFormat={(v) => v.toFixed(1)}
                        series={[
                            { key: 'precision', label: 'Precision', color: SERIES[0], format: (v) => v.toFixed(3) },
                            { key: 'recall', label: 'Recall', color: SERIES[1], format: (v) => v.toFixed(3) },
                        ]}
                    />
                    <BarChartCard
                        title="MinHash LSH runtime"
                        subtitle="MovieLens data from the MinIO Silver layer."
                        data={lsh} xKey="tables" xLabel="Hash tables" yFormat={compact}
                        series={[
                            { key: 'exact', label: 'Exact Jaccard', color: SERIES[0], format: ms },
                            { key: 'approximate', label: 'LSH', color: SERIES[1], format: ms },
                        ]}
                    />
                </div>
            )}

            {!rows.length && !error && (
                <div className="empty">No benchmark results available yet.</div>
            )}

            <section className="card">
                <h2>All results ({formatNumber(rows.length)})</h2>
                <BenchmarkTable rows={rows} />
            </section>
        </div>
    );
}
