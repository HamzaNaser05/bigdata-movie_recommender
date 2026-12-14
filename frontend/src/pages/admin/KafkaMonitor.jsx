import { useState } from 'react';
import { useKafkaEvents } from '../../hooks/useAnalytics';
import { ErrorBox, StatusPill, formatNumber } from '../../components/common';

function Stat({ label, value }) {
    return (
        <div className="card">
            <div className="stat-label">{label}</div>
            <div className="stat-value">{value}</div>
        </div>
    );
}

function formatTimestamp(value) {
    if (value == null) return '—';
    const date = new Date(Number(value) * 1000);
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

export default function KafkaMonitor() {
    const [paused, setPaused] = useState(false);
    const [selectedEvent, setSelectedEvent] = useState(null);
    const query = useKafkaEvents(paused);
    const monitor = query.data;
    const events = monitor?.events ?? [];
    const current = selectedEvent || events[0];

    return (
        <div className="stack">
            <header className="page-header">
                <h1>Kafka monitor</h1>
                <p className="muted">Inspect raw MovieLens rating events before Spark Structured Streaming processing.</p>
            </header>
            <ErrorBox error={query.error} />

            <section className="card">
                <div className="card-head">
                    <h2>Kafka connection</h2>
                    <span style={{ marginLeft: 'auto' }}>
            <StatusPill state={monitor ? (monitor.connected ? 'up' : 'down') : 'unknown'} label="Kafka" />
          </span>
                </div>
                <p className="muted small">Topic: <code>{monitor?.topic ?? 'movie-ratings'}</code></p>
                <p className="muted small">Broker: <code>{monitor?.brokers?.join(', ') ?? '—'}</code></p>
                <p className="muted small">Consumer group: <code>movierec-dashboard-monitor</code></p>
            </section>

            <div className="grid grid-4">
                <Stat label="Partitions" value={formatNumber(monitor?.partitions)} />
                <Stat label="Received this session" value={formatNumber(monitor?.receivedCount)} />
                <Stat label="Buffered events" value={formatNumber(events.length)} />
                <Stat label="Display status" value={paused ? 'Paused' : 'Live'} />
            </div>

            <section className="card">
                <div className="card-head">
                    <h2>Latest 20 rating events</h2>
                    <button type="button" className="btn" style={{ marginLeft: 'auto' }} onClick={() => setPaused((value) => !value)}>
                        {paused ? 'Resume' : 'Pause'}
                    </button>
                </div>
                <p className="muted small">Raw Kafka messages, including partition and offset. Use View JSON to inspect a message.</p>

                {events.length === 0 ? (
                    <p className="muted">{monitor?.connected ? 'Waiting for incoming Kafka events...' : 'Waiting for Kafka connection...'}</p>
                ) : (
                    <div style={{ overflowX: 'auto' }}>
                        <table>
                            <thead>
                            <tr>
                                <th>Partition</th>
                                <th>Offset</th>
                                <th>User ID</th>
                                <th>Movie ID</th>
                                <th>Rating</th>
                                <th>Event time</th>
                                <th>Raw data</th>
                            </tr>
                            </thead>
                            <tbody>
                            {events.map((event, index) => (
                                <tr key={`${event.topic}-${event.partition}-${event.offset}-${index}`}>
                                    <td>{event.partition}</td>
                                    <td><code>{event.offset}</code></td>
                                    <td>{event.data?.userId ?? '—'}</td>
                                    <td>{event.data?.movieId ?? '—'}</td>
                                    <td><strong>{event.data?.rating ?? '—'}</strong></td>
                                    <td>{formatTimestamp(event.data?.timestamp)}</td>
                                    <td>
                                        <button type="button" className="btn" onClick={() => setSelectedEvent(event)}>View JSON</button>
                                    </td>
                                </tr>
                            ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>

            <section className="card">
                <div className="card-head">
                    <h2>Raw Kafka message</h2>
                    {selectedEvent && (
                        <button type="button" className="btn" style={{ marginLeft: 'auto' }} onClick={() => setSelectedEvent(null)}>
                            Follow latest
                        </button>
                    )}
                </div>
                {current ? (
                    <>
                        <p className="muted small">Partition: {current.partition} | Offset: {current.offset}</p>
                        <pre style={{ overflowX: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', padding: 16 }}>{current.raw}</pre>
                        <p className="muted small">Received at: {new Date(current.receivedAt).toLocaleString()}</p>
                    </>
                ) : (
                    <p className="muted">No Kafka message received yet.</p>
                )}
            </section>

            <section className="card">
                <h2>Data pipeline</h2>
                <p className="muted">MovieLens → NiFi → Kafka → Spark Structured Streaming → MongoDB → Live Analytics</p>
                <p className="muted small">This monitor uses an independent Kafka consumer group.</p>
            </section>
        </div>
    );
}