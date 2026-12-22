'use client';
import type { CurrentUser, PermissionKey } from '@ap/types';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, onSessionEnded, onSetupNeeded, refresh, setToken } from './api';

interface Auth {
  user: CurrentUser | null; ready: boolean; error: boolean;
  login: (email: string, password: string, code?: string) => Promise<CurrentUser>; logout: () => Promise<void>; reload: () => Promise<CurrentUser>; retry: () => void;
}
const Ctx = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const cache = useQueryClient();

  const reload = useCallback(async () => { const u = await api.get<CurrentUser>('/auth/me'); setUser(u); return u; }, []);
  useEffect(() => {
    onSessionEnded(() => { setUser(null); cache.clear(); });
    // The firm can start requiring two-factor sign-in while people are working.
    onSetupNeeded(() => { void reload().catch(() => undefined); });
    let live = true;
    void (async () => {
      try { if (await refresh()) await reload(); if (live) setError(false); } catch { if (live) setError(true); }
      if (live) setReady(true);
    })();
    return () => { live = false; };
  }, [cache, reload, attempt]);

  const value = useMemo<Auth>(() => ({
    user, ready, error, reload, retry: () => { setReady(false); setAttempt((n) => n + 1); },
    login: async (email, password, code) => { const r = await api.send<{ accessToken: string }>('POST', '/auth/login', { email, password, code }); setToken(r.accessToken); cache.clear(); return reload(); },
    logout: async () => { try { await api.send('POST', '/auth/logout'); } finally { setToken(null); setUser(null); cache.clear(); } },
  }), [user, ready, error, reload, cache]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
/** Where someone must go before they can use the app, if anywhere. */
export const setupPath = (u: CurrentUser) => (u.mustChangePassword ? '/change-password' : u.twoFactor.required && !u.twoFactor.enabled ? '/two-factor' : null);
export function useAuth() { const v = useContext(Ctx); if (!v) throw new Error('AuthProvider is missing'); return v; }
/** The signed-in user. Only for pages inside the app shell. Hiding a control here is a courtesy: the API decides. */
export function useUser() {
  const { user } = useAuth();
  const held = useMemo(() => new Set<PermissionKey>(user?.permissions), [user]);
  return { user: user!, can: useCallback((...keys: PermissionKey[]) => keys.every((k) => held.has(k)), [held]) };
}
