'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { apiFetch, ApiError, type RequestOptions } from './api';
import type { Me } from './types';

type Status = 'loading' | 'authenticated' | 'anonymous';

type AuthValue = {
  status: Status;
  user: Me | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  request: <T>(path: string, opts?: RequestOptions) => Promise<T>;
};

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<Me | null>(null);
  const tokenRef = useRef<string | null>(null);               // access token: memory only, never localStorage
  const refreshing = useRef<Promise<void> | null>(null);      // one refresh at a time (refresh tokens rotate)

  const signedOut = useCallback(() => {
    tokenRef.current = null;
    setUser(null);
    setStatus('anonymous');
  }, []);

  const refresh = useCallback(() => {
    if (!refreshing.current) {
      refreshing.current = apiFetch<{ data: { accessToken: string } }>('/auth/refresh', { method: 'POST' })
        .then((r) => { tokenRef.current = r.data.accessToken; })
        .finally(() => { refreshing.current = null; });
    }
    return refreshing.current;
  }, []);

  const loadMe = useCallback(async () => {
    const me = await apiFetch<{ data: Me }>('/auth/me', { token: tokenRef.current });
    setUser(me.data);
    setStatus('authenticated');
  }, []);

  // On page load: try to restore the session from the httpOnly refresh cookie
  useEffect(() => {
    refresh().then(loadMe).catch(signedOut);
  }, [refresh, loadMe, signedOut]);

  const login = useCallback(async (email: string, password: string) => {
    const r = await apiFetch<{ data: { accessToken: string } }>('/auth/login', { method: 'POST', body: { email, password } });
    tokenRef.current = r.data.accessToken;
    await loadMe();
  }, [loadMe]);

  const logout = useCallback(async () => {
    await apiFetch('/auth/logout', { method: 'POST' }).catch(() => undefined);
    signedOut();
  }, [signedOut]);

  // Authenticated request. Expired access token -> refresh once and retry.
  const request = useCallback(async <T,>(path: string, opts: RequestOptions = {}): Promise<T> => {
    try {
      return await apiFetch<T>(path, { ...opts, token: tokenRef.current });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401 && tokenRef.current) {
        try {
          await refresh();
        } catch {
          signedOut();
          throw err;
        }
        return apiFetch<T>(path, { ...opts, token: tokenRef.current });
      }
      throw err;
    }
  }, [refresh, signedOut]);

  return (
    <AuthContext.Provider value={{ status, user, login, logout, request }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}