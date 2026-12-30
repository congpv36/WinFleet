import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, setAuthProblemHandler } from '../api.js';

const Ctx = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);

  const reload = useCallback(async () => {
    try {
      const s = await api('/api/auth/session');
      setSession(s);
      setError(null);
      return s;
    } catch (e) {
      setError(e);
      return null;
    }
  }, []);

  useEffect(() => {
    let alive = true;
    reload().then(async (s) => {
      if (!alive || !s?.devLogin || s.user || s.needsSetup) return;
      const r = await api('/api/auth/dev-login', { method: 'POST', body: {} }).catch(() => null);
      if (alive && r) setSession(r);
      else if (alive) setSession((cur) => ({ ...cur, devLogin: false }));
    });
    return () => {
      alive = false;
    };
  }, [reload]);

  useEffect(() => {
    setAuthProblemHandler((code) => {
      if (code === 'unauthorized') {
        setSession({ user: null });
        setMessage('login.expired');
      } else reload();
    });
  }, [reload]);

  const value = useMemo(() => {
    const user = session?.user ?? null;
    return {
      user,
      error,
      message,
      reload,
      checking: !session ? !error : !user && !!session.devLogin && !session.needsSetup,
      needsSetup: !!session?.needsSetup,
      can: (permission) => !!user?.permissions.includes(permission),
      enter: (r) => {
        setMessage(null);
        setSession(r);
      },
      logout: async () => {
        await api('/api/auth/logout', { method: 'POST', body: {} }).catch(() => {});
        setMessage(null);
        setSession({ user: null });
      },
    };
  }, [session, error, message, reload]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
