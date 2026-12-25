import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { UserDTO } from '@wtr-tourney/shared';
import { api } from '../lib/api';
import { socket } from '../lib/socket';

interface AuthContextValue {
  /** `undefined` tant que la session n'est pas vérifiée, `null` si déconnecté. */
  user: UserDTO | null | undefined;
  /** Relit la session auprès du serveur (lève une erreur s'il est injoignable). */
  refresh: () => Promise<void>;
  authenticate: (
    action: 'login' | 'register',
    username: string,
    password: string
  ) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserDTO | null | undefined>(undefined);

  const refresh = useCallback(async () => {
    const res = await api<{ user: UserDTO | null }>('/auth/me');
    // Même compte : on garde l'objet actuel pour ne pas relancer les effets.
    setUser((prev) => (prev && prev.id === res.user?.id ? prev : res.user));
  }, []);

  useEffect(() => {
    refresh().catch(() => setUser(null));
  }, [refresh]);

  const authenticate = useCallback<AuthContextValue['authenticate']>(
    async (action, username, password) => {
      const res = await api<{ user: UserDTO }>(`/auth/${action}`, { username, password });
      setUser(res.user);
    },
    []
  );

  const logout = useCallback(async () => {
    await api('/auth/logout', {});
    socket.disconnect();
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({ user, refresh, authenticate, logout }),
    [user, refresh, authenticate, logout]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth doit être utilisé dans <AuthProvider>.');
  return value;
}
