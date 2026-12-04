import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  authApi,
  healthApi,
  setAuthToken,
  setUnauthorizedHandler,
} from '../services/api.ts';
import { HealthResponse, SetupStatus, UserProfile } from '../types/index.ts';

interface AuthContextValue {
  user: UserProfile | null;
  token: string | null;
  setupStatus: SetupStatus | null;
  health: HealthResponse | null;
  initializing: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  bootstrapAdmin: (email: string | undefined, password: string) => Promise<void>;
  logout: () => void;
  refreshSetupStatus: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [setupStatus, setSetupStatus] = useState<SetupStatus | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [initializing, setInitializing] = useState(true);

  const applySession = useCallback((nextToken: string | null, nextUser: UserProfile | null) => {
    setAuthToken(nextToken);
    setToken(nextToken);
    setUser(nextUser);
  }, []);

  const logout = useCallback(() => {
    applySession(null, null);
  }, [applySession]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      applySession(null, null);
    });
    return () => setUnauthorizedHandler(null);
  }, [applySession]);

  const refreshSetupStatus = useCallback(async () => {
    const [status, healthData] = await Promise.all([
      authApi.setupStatus(),
      healthApi.get().catch(() => null),
    ]);
    setSetupStatus(status);
    if (healthData) setHealth(healthData);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await refreshSetupStatus();
      } finally {
        if (active) setInitializing(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [refreshSetupStatus]);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await authApi.login({ email, password });
      applySession(res.token, res.user);
    },
    [applySession]
  );

  const register = useCallback(
    async (name: string, email: string, password: string) => {
      const res = await authApi.register({ name, email, password });
      applySession(res.token, res.user);
    },
    [applySession]
  );

  const bootstrapAdmin = useCallback(
    async (email: string | undefined, password: string) => {
      const res = await authApi.bootstrapAdmin({ email, password });
      applySession(res.token, res.user);
      await refreshSetupStatus();
    },
    [applySession, refreshSetupStatus]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        setupStatus,
        health,
        initializing,
        login,
        register,
        bootstrapAdmin,
        logout,
        refreshSetupStatus,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
