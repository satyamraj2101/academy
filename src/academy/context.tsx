import React, { createContext, useContext, useEffect, useState } from 'react';
import { academyAPI } from './api';

interface User {
  id: string;
  email: string;
  fullName: string;
  role: string;
  partnerStatus: string;
  creditBalance: number;
  referralCode: string;
  avatarUrl?: string;
  bio?: string;
}

interface AcademyContextType {
  user: User | null;
  loading: boolean;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
}

const AcademyContext = createContext<AcademyContextType | undefined>(undefined);

// The last signed-in user, kept on this device so a hard load can paint the signed-in shell at once instead of flashing "Sign in"
// while /auth/me is in flight. It is only a hint: /auth/me still decides, and a "not signed in" answer clears it.
const USER_HINT_KEY = 'spotclm_user_hint';

export function readUserHint(): User | null {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(USER_HINT_KEY) : null;
    const u = raw ? JSON.parse(raw) : null;
    return u && typeof u.id === 'string' && typeof u.email === 'string' ? (u as User) : null;
  } catch {
    return null;
  }
}

function writeUserHint(u: User | null) {
  try {
    if (u) localStorage.setItem(USER_HINT_KEY, JSON.stringify(u));
    else localStorage.removeItem(USER_HINT_KEY);
  } catch { /* private mode or full storage: the hint is optional */ }
}

export function AcademyProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(() => readUserHint());
  // True only while we have no answer at all (no cached user and /auth/me still pending). With a cached user the app renders
  // signed-in straight away, and /auth/me quietly confirms or corrects it.
  const [verifying, setVerifying] = useState(true);

  const fetchUser = async () => {
    try {
      const res = await academyAPI.auth.me();
      const next = res && res.success ? (res.user as User) : null;
      setUser(next);
      writeUserHint(next);
    } catch (err) {
      setUser(null);
      writeUserHint(null);
    } finally {
      setVerifying(false);
    }
  };

  useEffect(() => {
    fetchUser();
  }, []);

  const logout = async () => {
    try {
      await academyAPI.auth.logout();
    } finally {
      setUser(null);
      writeUserHint(null);
      window.location.href = '/login';
    }
  };

  return (
    <AcademyContext.Provider value={{ user, loading: verifying && !user, refreshUser: fetchUser, logout }}>
      {children}
    </AcademyContext.Provider>
  );
}

export function useAcademy() {
  const context = useContext(AcademyContext);
  if (context === undefined) {
    throw new Error('useAcademy must be used within an AcademyProvider');
  }
  return context;
}
