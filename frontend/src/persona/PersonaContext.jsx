// Which persona is using the site: "viewer" or "admin".
// This is a profile switch kept in the browser, NOT security: the API itself is open.
// Replace it with real login when the backend gets authentication.
import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';

const STORAGE_KEY = 'movierec.persona';
const PERSONAS = ['viewer', 'admin'];

function readStored() {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return PERSONAS.includes(value) ? value : null;
  } catch {
    return null;
  }
}

const PersonaContext = createContext(null);

export function PersonaProvider({ children }) {
  const [persona, setPersonaState] = useState(readStored);

  const setPersona = useCallback((value) => {
    setPersonaState(value);
    try {
      if (value) localStorage.setItem(STORAGE_KEY, value);
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      // storage unavailable: keep it in memory only
    }
  }, []);

  const value = useMemo(() => ({ persona, setPersona }), [persona, setPersona]);
  return <PersonaContext.Provider value={value}>{children}</PersonaContext.Provider>;
}

export function usePersona() {
  return useContext(PersonaContext);
}

export const homePathFor = (persona) => (persona === 'admin' ? '/admin' : '/');

// Sends people without the right persona to the profile picker.
export function RequirePersona({ persona: required, children }) {
  const { persona } = usePersona();
  const location = useLocation();
  if (persona !== required) {
    return <Navigate to="/profiles" replace state={{ from: location.pathname + location.search }} />;
  }
  return children;
}
