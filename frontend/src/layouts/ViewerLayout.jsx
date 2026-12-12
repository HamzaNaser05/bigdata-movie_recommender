import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { usePersona } from '../persona/PersonaContext';

function useScrolled(threshold = 40) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > threshold);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [threshold]);
  return scrolled;
}

function SearchBox() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const submit = (e) => {
    e.preventDefault();
    if (value.trim()) navigate(`/search?q=${encodeURIComponent(value.trim())}`);
    setOpen(false);
    setValue('');
  };

  return (
    <form className={`nav-search ${open ? 'open' : ''}`} onSubmit={submit} role="search">
      <button type="button" className="icon-btn" aria-label="Search" onClick={() => (open ? submit({ preventDefault() {} }) : setOpen(true))}>
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2.2" />
          <path d="M20 20l-4-4" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      </button>
      <input ref={inputRef} value={value} onChange={(e) => setValue(e.target.value)} onBlur={() => !value && setOpen(false)}
        placeholder="Search titles" aria-label="Search titles" />
    </form>
  );
}

function ProfileMenu() {
  const { persona, setPersona } = usePersona();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => !ref.current?.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  return (
    <div className="profile-menu" ref={ref}>
      <button className="profile-chip" onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="menu">
        <span className={`avatar avatar-${persona}`}>{persona === 'admin' ? 'A' : 'V'}</span>
        <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.5" /></svg>
      </button>
      {open && (
        <div className="menu" role="menu">
          {persona === 'admin' && <button role="menuitem" onClick={() => navigate('/admin')}>Admin dashboard</button>}
          <button role="menuitem" onClick={() => { setPersona(null); navigate('/profiles'); }}>Switch profile</button>
        </div>
      )}
    </div>
  );
}

export default function ViewerLayout() {
  const scrolled = useScrolled();
  const location = useLocation();

  // New page: start at the top, like a regular site.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  return (
    <div className="viewer">
      <header className={`viewer-nav ${scrolled ? 'solid' : ''}`}>
        <Link to="/" className="viewer-brand">MovieRec<span>.</span></Link>
        <nav className="viewer-links">
          <NavLink to="/" end>Home</NavLink>
          <NavLink to="/movies">Movies</NavLink>
          <NavLink to="/search">Search</NavLink>
        </nav>
        <div className="viewer-actions">
          <SearchBox />
          <ProfileMenu />
        </div>
      </header>
      <Outlet />
      <footer className="viewer-footer">
        MovieRec · MovieLens 32M + TMDB metadata · Images from TMDB
      </footer>
    </div>
  );
}
