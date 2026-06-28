import { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import api from '../services/api';

export type UserRole = 'Admin' | 'Warehouse' | 'Manager';

export interface AuthUser {
  id: string;
  username: string;
  fullName: string;
  role: UserRole;
  token: string;
  expiresAt: string;
}

interface AuthContextType {
  user: AuthUser | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
  isAdmin: boolean;
  isWarehouse: boolean;
  isManager: boolean;
  canWrite: boolean;
  canManageOrders: boolean;
  canManageStock: boolean;
  darkMode: boolean;
  toggleDark: () => void;
}

const AuthContext = createContext<AuthContextType | null>(null);

const USER_KEY = 'warehouse_user';
const DARK_KEY = 'warehouse_dark';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem(DARK_KEY) === 'true');

  // Apply dark class
  useEffect(() => {
    if (darkMode) document.documentElement.classList.add('dark');
    else document.documentElement.classList.remove('dark');
    localStorage.setItem(DARK_KEY, String(darkMode));
  }, [darkMode]);

  const toggleDark = useCallback(() => setDarkMode(d => !d), []);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(USER_KEY);
      if (stored) {
        const parsed: AuthUser = JSON.parse(stored);
        if (new Date(parsed.expiresAt) > new Date()) {
          setUser(parsed);
          api.defaults.headers.common['Authorization'] = `Bearer ${parsed.token}`;
        } else {
          localStorage.removeItem(USER_KEY);
        }
      }
    } catch {
      localStorage.removeItem(USER_KEY);
    } finally {
      setLoading(false);
    }
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const res = await api.post<{
      token: string; username: string; fullName: string;
      role: string; expiresAt: string;
    }>('/auth/login', { username, password });

    const authUser: AuthUser = {
      id: '',
      username: res.data.username,
      fullName: res.data.fullName,
      role: res.data.role as UserRole,
      token: res.data.token,
      expiresAt: res.data.expiresAt,
    };

    api.defaults.headers.common['Authorization'] = `Bearer ${authUser.token}`;
    localStorage.setItem(USER_KEY, JSON.stringify(authUser));
    setUser(authUser);
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem(USER_KEY);
    delete api.defaults.headers.common['Authorization'];
    setUser(null);
  }, []);

  const isAdmin     = user?.role === 'Admin';
  const isWarehouse = user?.role === 'Warehouse';
  const isManager   = user?.role === 'Manager';
  const canWrite    = true;
  const canManageOrders = isAdmin || isManager;
  const canManageStock  = isAdmin || isWarehouse;

  return (
    <AuthContext.Provider value={{
      user, loading, login, logout,
      isAdmin, isWarehouse, isManager,
      canWrite, canManageOrders, canManageStock,
      darkMode, toggleDark,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  Admin:     'Администратор',
  Warehouse: 'Кладовщик',
  Manager:   'Менеджер',
};

export const ROLE_COLORS: Record<UserRole, string> = {
  Admin:     'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300',
  Warehouse: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  Manager:   'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
};
