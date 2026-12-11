import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, getStoredToken, setStoredToken } from '../lib/api';
import type { AuthUser, UserRole } from '../types/hospital';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  login: (identifier: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const STAFF_ROLES: ReadonlySet<UserRole> = new Set([
  'super_admin',
  'admin',
  'doctor',
  'nurse',
  'lab',
  'pharmacy',
  'billing',
]);

export function getRoleDashboardPath(role: UserRole): string {
  switch (role) {
    case 'nurse':
      return '/clinic/nursing';
    case 'doctor':
      return '/clinic/doctor';
    case 'lab':
      return '/clinic/laboratory';
    case 'pharmacy':
      return '/clinic/pharmacy';
    case 'billing':
      return '/clinic/billing';
    case 'admin':
    case 'super_admin':
      return '/clinic/admin';
    default:
      return '/';
  }
}

export function getRoleLabel(role: UserRole): string {
  switch (role) {
    case 'nurse':
      return 'Nursing & Reception';
    case 'doctor':
      return 'Clinic Physician';
    case 'lab':
      return 'Medical Laboratory';
    case 'pharmacy':
      return 'Clinic Pharmacy';
    case 'billing':
      return 'Billing & Cashier';
    case 'admin':
      return 'Clinic Administrator';
    case 'super_admin':
      return 'Clinic Super Admin';
    default:
      return 'Clinic Staff';
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const refreshUser = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const res = await api.auth.me();
      if (!STAFF_ROLES.has(res.user.role)) {
        setStoredToken(null);
        setUser(null);
      } else {
        setUser(res.user);
      }
    } catch {
      setStoredToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const login = useCallback(async (identifier: string, password: string): Promise<AuthUser> => {
    const trimmedIdentifier = identifier.trim();
    if (!trimmedIdentifier || !password) {
      throw new Error('Staff email (or username) and password are required.');
    }

    const res = await api.auth.login(trimmedIdentifier, password, false);
    if (!STAFF_ROLES.has(res.user.role)) {
      setStoredToken(null);
      setUser(null);
      throw new Error('Access restricted to authorized clinic administrators and clinical staff.');
    }
    setStoredToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      if (getStoredToken()) {
        await api.auth.logout();
      }
    } catch {
      // Clear in-memory token regardless
    } finally {
      setStoredToken(null);
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        login,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
