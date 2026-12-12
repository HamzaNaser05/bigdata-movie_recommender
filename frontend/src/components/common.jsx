// Small shared UI pieces.
import { useState, useSyncExternalStore } from 'react';
import { requestLog } from '../api/rest';
import { useHealth } from '../hooks/useAnalytics';

export const formatNumber = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString());
export const formatRating = (n, digits = 2) => (n === null || n === undefined ? '—' : Number(n).toFixed(digits));

export function ErrorBox({ error }) {
  if (!error) return null;
  return (
    <div className="error-box" role="alert">
      <strong>{error.code ?? 'Error'}</strong>: {error.message}
    </div>
  );
}

export function Loading({ label = 'Loading…' }) {
  return <div className="empty">{label}</div>;
}

// Status pill: colour + dot + text, never colour alone.
export function StatusPill({ state, label }) {
  const tone = { up: 'good', ok: 'good', degraded: 'warning', disabled: 'warning', down: 'critical' }[state] ?? '';
  return (
    <span className={`pill ${tone}`}>
      <span className="dot" aria-hidden="true" />
      {label}: {state}
    </span>
  );
}

export function HealthIndicator() {
  const { data, error } = useHealth();
  if (error) return <StatusPill state="down" label="API" />;
  if (!data) return <span className="pill">API: checking…</span>;
  return (
    <span style={{ display: 'flex', gap: 6 }}>
      <StatusPill state={data.mongo} label="Mongo" />
      <StatusPill state={data.redis} label="Redis" />
    </span>
  );
}

const cacheTone = { HIT: 'good', MISS: 'warning', BYPASS: '' };

// Floating panel listing recent API calls with status, cache result and time.
export function RequestLog() {
  const entries = useSyncExternalStore(requestLog.subscribe, requestLog.getSnapshot);
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button className="log-toggle" onClick={() => setOpen(true)}>
        API log ({entries.length})
      </button>
    );
  }
  return (
    <section className="log-panel" aria-label="API request log">
      <div className="log-head">
        <strong>API requests</strong>
        <span className="muted">HIT = served by Redis</span>
        <button onClick={requestLog.clear}>Clear</button>
        <button onClick={() => setOpen(false)} aria-label="Close log">✕</button>
      </div>
      <div className="log-body">
        {entries.length === 0 && <div className="empty">No requests yet</div>}
        {entries.map((e) => (
          <div className="log-row" key={e.id} title={e.url}>
            <span className={`pill ${e.status >= 400 || e.status === 0 ? 'critical' : 'good'}`}>{e.status || 'ERR'}</span>
            <span className={`pill ${cacheTone[e.cache] ?? ''}`}>{e.cache ?? '—'}</span>
            <span className="muted">{e.ms} ms</span>
            <span className="url">{e.url}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

export function Pager({ meta, page, onPage }) {
  if (!meta || meta.totalPages <= 1) return null;
  return (
    <div className="pager">
      <button onClick={() => onPage(page - 1)} disabled={page <= 1}>← Previous</button>
      <span className="muted small">
        Page {meta.page} of {formatNumber(meta.totalPages)} · {formatNumber(meta.total)} movies
      </span>
      <button onClick={() => onPage(page + 1)} disabled={page >= Math.min(meta.totalPages, 1000)}>Next →</button>
    </div>
  );
}
