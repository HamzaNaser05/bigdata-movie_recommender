import { useLocation, useNavigate } from 'react-router-dom';
import { usePersona, homePathFor } from '../persona/PersonaContext';

const PROFILES = [
  {
    id: 'viewer',
    name: 'Viewer',
    description: 'Browse, search by title, cast or tag, get recommendations',
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor" /></svg>
    ),
  },
  {
    id: 'admin',
    name: 'Admin',
    description: 'Live trending, analytics, benchmarks and system health',
    icon: (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" stroke="currentColor" strokeWidth="2.2" fill="none" strokeLinecap="round" />
      </svg>
    ),
  },
];

export default function ProfilePicker() {
  const { setPersona } = usePersona();
  const navigate = useNavigate();
  const location = useLocation();

  const choose = (id) => {
    setPersona(id);
    const from = location.state?.from;
    // Return to the page they wanted only if it belongs to the chosen persona.
    const fits = from && (id === 'admin' ? from.startsWith('/admin') : !from.startsWith('/admin'));
    navigate(fits ? from : homePathFor(id), { replace: true });
  };

  return (
    <div className="profiles">
      <div className="viewer-brand profiles-brand">MovieRec<span>.</span></div>
      <h1>Who's watching?</h1>
      <div className="profile-list">
        {PROFILES.map((p) => (
          <button key={p.id} className={`profile profile-${p.id}`} onClick={() => choose(p.id)}>
            <span className="profile-avatar">{p.icon}</span>
            <span className="profile-name">{p.name}</span>
            <span className="profile-desc">{p.description}</span>
          </button>
        ))}
      </div>
      <p className="profiles-note">Profiles are a demo switch, not a login.</p>
    </div>
  );
}
