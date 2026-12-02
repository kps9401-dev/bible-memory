import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiError, api, loadApiUrl, loadToken, saveToken, type Me } from './api';

interface AuthState {
  ready: boolean;
  me: Me | null;
  error: string | null;
  register: (nickname: string) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  refresh: () => Promise<void>;
  setMe: (me: Me) => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setMe(await api.me());
      setError(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        await saveToken(null);
        setMe(null);
      } else {
        setError((e as Error).message);
      }
    }
  }, []);

  useEffect(() => {
    (async () => {
      await loadApiUrl();
      if (await loadToken()) await refresh();
      setReady(true);
    })();
  }, [refresh]);

  const register = useCallback(async (nickname: string) => {
    const { token, user } = await api.register(nickname);
    await saveToken(token);
    setMe(user);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const { token, user } = await api.login(email, password);
    await saveToken(token);
    setMe(user);
  }, []);

  const signOut = useCallback(async () => {
    await saveToken(null);
    setMe(null);
  }, []);

  const value = useMemo(
    () => ({ ready, me, error, register, login, refresh, setMe, signOut }),
    [ready, me, error, register, login, refresh, signOut],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('AuthProvider 밖에서 useAuth를 사용했습니다.');
  return ctx;
}

/** 로그인된 화면에서만 사용 */
export function useMe(): Me {
  const { me } = useAuth();
  if (!me) throw new Error('로그인이 필요합니다.');
  return me;
}
