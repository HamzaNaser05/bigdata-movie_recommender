import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { usePersona } from '../persona/PersonaContext';
import { HealthIndicator, RequestLog } from '../components/common';

const Icon = ({ d }) => (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
);

const NAV = [
  { to: '/admin', end: true, label: 'Dashboard', icon: 'M3 12l9-8 9 8M5 10v10h14V10' },
  { to: '/admin/live', label: 'Live trending', icon: 'M3 12h4l3-8 4 16 3-8h4' },
  { to: '/admin/kafka', label: 'Kafka monitor', icon: 'M4 6h16M4 12h16M4 18h16M8 3v6M16 9v6M8 15v6' },
  { to: '/admin/analytics', label: 'Analytics', icon: 'M4 20V10M10 20V4M16 20v-7M22 20H2' },
  { to: '/admin/benchmarks', label: 'Benchmarks', icon: 'M12 3a9 9 0 1 0 9 9M12 12l6-6' },
  { to: '/admin/catalog', label: 'Catalog', icon: 'M4 5h16M4 12h16M4 19h10' },
];

export default function AdminLayout() {
  const { setPersona } = usePersona();
  const navigate = useNavigate();

  const switchProfile = () => {
    setPersona(null);
    navigate('/profiles');
  };

  return (
      <div className="admin-shell">
        <aside className="sidebar" aria-label="Admin navigation">
          <div className="sidebar-brand">
            MovieRec<span className="dot-accent">.</span>
            <span className="sidebar-role">Admin</span>
          </div>
          <nav className="sidebar-nav">
            {NAV.map((item) => (
                <NavLink key={item.to} to={item.to} end={item.end}>
                  <Icon d={item.icon} />
                  <span>{item.label}</span>
                </NavLink>
            ))}
          </nav>
          <div className="sidebar-foot">
            <HealthIndicator />
            <button onClick={() => navigate('/')} className="sidebar-link">View as viewer</button>
            <button onClick={switchProfile} className="sidebar-link">Switch profile</button>
          </div>
        </aside>

        <main className="admin-main">
          <Outlet />
        </main>
        <RequestLog />
      </div>
  );
}