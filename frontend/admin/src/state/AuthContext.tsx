import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { adminApi, type AdminApi } from '../services/api';
import type { AdminUser } from '../services/types';
import {
  formatAdminError,
  isAdminSessionError,
  isAdminSessionExpiredError,
} from '../utils/errors';
import { navigate } from '../router';
import { setGovernanceUserTarget } from '../utils/governance';

type AuthStatus = 'checking' | 'authenticated' | 'anonymous';

interface AuthContextValue {
  status: AuthStatus;
  admin: AdminUser | null;
  notice: string;
  login(username: string, password: string): Promise<AdminUser>;
  logout(): Promise<void>;
  clearNotice(): void;
  handleSessionError(error: unknown): boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({
  children,
  client = adminApi,
}: {
  children: ReactNode;
  client?: AdminApi;
}) {
  const [status, setStatus] = useState<AuthStatus>('checking');
  const [admin, setAdmin] = useState<AdminUser | null>(null);
  const [notice, setNotice] = useState('');

  const expireSession = useCallback((message = '登录状态已失效，请重新登录') => {
    setGovernanceUserTarget(null);
    setAdmin(null);
    setStatus('anonymous');
    setNotice(message);
    navigate('/login');
  }, []);

  useEffect(() => {
    let active = true;
    client
      .getMe()
      .then((currentAdmin) => {
        if (!active) {
          return;
        }
        setAdmin(currentAdmin);
        setStatus('authenticated');
        setNotice('');
      })
      .catch((error: unknown) => {
        if (!active) {
          return;
        }
        setAdmin(null);
        setStatus('anonymous');
        if (isAdminSessionExpiredError(error)) {
          setNotice('登录状态已失效，请重新登录');
        } else if (!isAdminSessionError(error)) {
          setNotice(formatAdminError(error, '无法恢复管理员会话，请重新登录'));
        }
      });
    return () => {
      active = false;
    };
  }, [client]);

  const login = useCallback(
    async (username: string, password: string): Promise<AdminUser> => {
      const result = await client.login(username.trim(), password);
      setGovernanceUserTarget(null);
      setAdmin(result.admin);
      setStatus('authenticated');
      setNotice('');
      return result.admin;
    },
    [client],
  );

  const logout = useCallback(async () => {
    try {
      await client.logout();
      setGovernanceUserTarget(null);
      setAdmin(null);
      setStatus('anonymous');
      setNotice('已安全退出运营后台');
      navigate('/login');
    } catch (error) {
      if (isAdminSessionError(error)) {
        expireSession();
        return;
      }
      throw error;
    }
  }, [client, expireSession]);

  const handleSessionError = useCallback(
    (error: unknown): boolean => {
      if (!isAdminSessionError(error)) {
        return false;
      }
      expireSession();
      return true;
    },
    [expireSession],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      admin,
      notice,
      login,
      logout,
      clearNotice: () => setNotice(''),
      handleSessionError,
    }),
    [status, admin, notice, login, logout, handleSessionError],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return value;
}
