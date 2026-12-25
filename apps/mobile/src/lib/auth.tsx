import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ApiError,
  api,
  loadApiUrl,
  loadToken,
  saveToken,
  setSessionRevokedHandler,
  type AuthOptions,
  type Me,
  type Session,
} from './api';

interface AuthState {
  ready: boolean;
  me: Me | null;
  error: string | null;
  /** 로그아웃된 이유 (다른 기기에서 로그인 등). 환영 화면에 보여 준다 */
  notice: string | null;
  register: (nickname: string) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  /** 서버가 내준 로그인(Google·비밀번호 재설정)을 이 기기에 저장 */
  signIn: (session: Session) => Promise<void>;
  refresh: () => Promise<void>;
  setMe: (me: Me) => void;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // 다른 기기에서 같은 계정으로 로그인하면, 이 기기는 어느 화면에서든 바로 로그아웃
  useEffect(() => {
    setSessionRevokedHandler((message) => {
      saveToken(null);
      setMe(null);
      setNotice(message);
    });
    return () => setSessionRevokedHandler(null);
  }, []);

  const refresh = useCallback(async () => {
    try {
      setMe(await api.me());
      setError(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        await saveToken(null);
        setMe(null);
        setNotice(e.message);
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

  const signIn = useCallback(async ({ token, user }: Session) => {
    await saveToken(token);
    setNotice(null);
    setMe(user);
  }, []);

  const register = useCallback(async (nickname: string) => signIn(await api.register(nickname)), [signIn]);

  const login = useCallback(
    async (email: string, password: string) => signIn(await api.login(email, password)),
    [signIn],
  );

  const signOut = useCallback(async () => {
    await saveToken(null);
    setNotice(null);
    setMe(null);
  }, []);

  const value = useMemo(
    () => ({ ready, me, error, notice, register, login, signIn, refresh, setMe, signOut }),
    [ready, me, error, notice, register, login, signIn, refresh, signOut],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('AuthProvider 밖에서 useAuth를 사용했습니다.');
  return ctx;
}

/** 서버에 켜져 있는 로그인 기능. 확인하기 전이거나 연결이 안 되면 모두 꺼진 것으로 본다 */
export function useAuthOptions(): AuthOptions {
  const [options, setOptions] = useState<AuthOptions>({ google: false, passwordReset: false });
  useEffect(() => {
    let alive = true;
    api.authOptions().then((o) => alive && setOptions(o), () => {});
    return () => {
      alive = false;
    };
  }, []);
  return options;
}

/** 로그인된 화면에서만 사용 */
export function useMe(): Me {
  const { me } = useAuth();
  if (!me) throw new Error('로그인이 필요합니다.');
  return me;
}
