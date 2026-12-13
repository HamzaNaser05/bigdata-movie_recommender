
import { Link } from 'react-router-dom';
import { formatNumber, formatRating } from './common';

const time = (iso) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—');

export function WindowLabel({ meta }) {
  if (!meta?.windowStart) return <span className="muted small">Waiting for live streaming data</span>;
  return (
      <span className="muted small">
      Window {time(meta.windowStart)}–{time(meta.windowEnd)} · updated {new Date(meta.updatedAt).toLocaleTimeString()}
    </span>
  );
}

export default function TrendingList({ items, linkBase = '/admin/movies' }) {
  if (!items?.length) {
    return <div className="empty">Waiting for real-time ratings from Spark Structured Streaming.</div>;
  }
  const max = Math.max(...items.map((i) => i.ratingCount), 1);
  return (
      <div className="table-wrap">
        <table>
          <thead>
          <tr>
            <th className="num">#</th>
            <th>Movie</th>
            <th>Ratings in window</th>
            <th className="num">Average</th>
            <th className="num" title="Approximate distinct users (HyperLogLog++)">~Unique users</th>
          </tr>
          </thead>
          <tbody>
          {items.map((t) => (
              <tr key={t.movie.movieId}>
                <td className="num">{t.rank}</td>
                <td><Link to={`${linkBase}/${t.movie.movieId}`}>{t.movie.title}</Link> <span className="muted small">{t.movie.year}</span></td>
                <td style={{ minWidth: 160 }}>
                  <div className="bar-cell">
                    <span className="bar" style={{ width: `${(t.ratingCount / max) * 100}%` }} />
                    <span className="num">{formatNumber(t.ratingCount)}</span>
                  </div>
                </td>
                <td className="num">{formatRating(t.averageRating)}</td>
                <td className="num">{formatNumber(t.approxDistinctUsers)}</td>
              </tr>
          ))}
          </tbody>
        </table>
      </div>
  );
}

export function AlertsList({ alerts, linkBase = '/admin/movies' }) {
  if (!alerts?.length) return <div className="empty">No trending alerts yet.</div>;
  return (
      <ul className="alerts">
        {alerts.map((a) => (
            <li key={`${a.movieId}-${a.windowEnd}`}>
              <span className="pill warning"><span className="dot" />Alert</span>
              <div className="alert-body">
                <strong>{a.movie ? <Link to={`${linkBase}/${a.movieId}`}>{a.movie.title}</Link> : `Movie ${a.movieId}`}</strong>
                <span className="muted small">
              {formatNumber(a.ratingCount)} ratings · avg {formatRating(a.averageRating)} · window ending {time(a.windowEnd)}
            </span>
              </div>
              <span className="muted small">{time(a.createdAt)}</span>
            </li>
        ))}
      </ul>
  );
}
