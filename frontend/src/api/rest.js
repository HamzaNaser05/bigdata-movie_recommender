// REST client for the backend (see docs/api-contract.md).
// Every call is also recorded in the request log, so the UI can show
// status, X-Cache and timing while testing the backend.

const API_BASE = import.meta.env.VITE_API_BASE || '/api';
const LOG_SIZE = 30;

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// --- request log (a tiny external store for useSyncExternalStore) ---
let log = [];
const listeners = new Set();
let nextId = 1;

function record(entry) {
  log = [{ id: nextId++, at: new Date(), ...entry }, ...log].slice(0, LOG_SIZE);
  listeners.forEach((l) => l());
}

export const requestLog = {
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getSnapshot: () => log,
  clear() {
    log = [];
    listeners.forEach((l) => l());
  },
};

// --- requests ---
function buildUrl(path, params) {
  const search = new URLSearchParams();
  Object.entries(params ?? {}).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  });
  const qs = search.toString();
  return `${API_BASE}${path}${qs ? `?${qs}` : ''}`;
}

export async function apiGet(path, params, { signal } = {}) {
  const url = buildUrl(path, params);
  const started = performance.now();
  let res;

  try {
    res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  } catch (err) {
    if (err.name !== 'AbortError') {
      record({ url, status: 0, cache: null, ms: Math.round(performance.now() - started), error: 'Network error' });
    }
    throw new ApiError(0, 'NETWORK', 'Cannot reach the backend. Is it running on port 4000?');
  }

  const ms = Math.round(performance.now() - started);
  const cache = res.headers.get('X-Cache');
  let body = null;
  try {
    body = await res.json();
  } catch {
    // non-JSON answer (e.g. proxy error page)
  }

  record({ url, status: res.status, cache, ms, error: res.ok ? null : body?.error?.code ?? 'ERROR' });

  if (!res.ok) {
    throw new ApiError(res.status, body?.error?.code ?? 'ERROR', body?.error?.message ?? `HTTP ${res.status}`);
  }
  return body;
}

// --- endpoints ---
export const api = {
  health: (opts) => apiGet('/health', undefined, opts).catch((err) => {
    // /health answers 503 with a body when Mongo is down; surface that as data.
    if (err.status === 503) return { status: 'down', mongo: 'down', redis: 'unknown' };
    throw err;
  }),
  movies: (params, opts) => apiGet('/movies', params, opts),
  movie: (id, opts) => apiGet(`/movies/${id}`, undefined, opts),
  similar: (id, opts) => apiGet(`/movies/${id}/similar`, undefined, opts),
  genres: (sort, opts) => apiGet('/analytics/genres', { sort }, opts),
  years: (range, opts) => apiGet('/analytics/years', range, opts),
  benchmarks: (params, opts) => apiGet('/benchmarks', params, opts),
  home: (opts) => apiGet('/home', undefined, opts),
  tags: (q, opts) => apiGet('/tags', { q, limit: 12 }, opts),
  cast: (q, opts) => apiGet('/cast', { q, limit: 8 }, opts),
  trending: (limit, opts) => apiGet('/trending', { limit }, opts),
  alerts: (limit, opts) => apiGet('/alerts', { limit }, opts),
};
