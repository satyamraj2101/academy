import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { academyAPI, setUnauthorizedHandler } from './api';
import { exchangeClerkSession, loadAuthConfig, loadClerk, type ClerkLike } from './clerk';
import { clerkAppearance } from './clerkAppearance';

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

/** How students sign in on this deployment: 'loading' until /api/academy/auth/config answers. */
export type AuthProvider = 'loading' | 'password' | 'clerk';

interface AcademyContextType {
  user: User | null;
  loading: boolean;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
  authProvider: AuthProvider;
  /** The loaded Clerk instance when students sign in with Clerk, else null. */
  clerk: ClerkLike | null;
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

// The Clerk user the site's cookie was made for, so a switch to another Clerk account on this device swaps the cookie at once.
const CLERK_UID_KEY = 'spotclm_clerk_uid';
const readClerkUid = () => { try { return localStorage.getItem(CLERK_UID_KEY); } catch { return null; } };
const writeClerkUid = (id: string | null) => { try { if (id) localStorage.setItem(CLERK_UID_KEY, id); else localStorage.removeItem(CLERK_UID_KEY); } catch { /* optional */ } };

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

  const [authProvider, setAuthProvider] = useState<AuthProvider>('loading');
  const [clerk, setClerk] = useState<ClerkLike | null>(null);
  const clerkRef = useRef<ClerkLike | null>(null);

  const apply = (res: any) => {
    const next = res && res.success ? (res.user as User) : null;
    setUser(next);
    writeUserHint(next);
    setVerifying(false);
    return next;
  };

  const fetchUser = async () => {
    try {
      apply(await academyAPI.auth.me());
    } catch (err) {
      apply(null);
    }
  };

  // With Clerk: the site's cookie follows the Clerk session. A Clerk session with no cookie (or a cookie made for another Clerk
  // user) is swapped for a new cookie; no Clerk session means signed out, and an old password-login cookie is ended.
  const syncWithClerk = async (c: ClerkLike, firstMe?: Promise<any>) => {
    const me = () => firstMe ?? academyAPI.auth.me().catch(() => null);
    if (!c.user) {
      const res = await me();
      if (res && res.success) await academyAPI.auth.logout().catch(() => {});
      writeClerkUid(null);
      apply(null);
      return;
    }
    let res = readClerkUid() === c.user.id ? await me() : null;
    if (!res || !res.success) {
      try {
        if (await exchangeClerkSession(c)) { writeClerkUid(c.user.id); res = await academyAPI.auth.me().catch(() => null); }
      } catch (e: any) {
        toast.error(e?.message || 'Sign-in could not be finished.');
        res = null;
      }
    }
    apply(res);
  };

  useEffect(() => {
    let cancelled = false;
    let stopListening: (() => void) | undefined;
    // Asked at once, as before Clerk, so the password sign-in is no slower; the Clerk path uses this as its first answer.
    const firstMe = academyAPI.auth.me().catch(() => null);
    (async () => {
      const config = await loadAuthConfig();
      if (cancelled) return;
      if (config.provider !== 'clerk') {
        setAuthProvider('password');
        apply(await firstMe);
        return;
      }
      setAuthProvider('clerk');
      let c: ClerkLike;
      try {
        // signInUrl/signUpUrl: wherever Clerk itself sends someone to sign in, it is the site's own dialog, not the Clerk
        // dashboard's address (the home page on dev, where nothing picks the sign-in up).
        c = await loadClerk(config, { appearance: clerkAppearance(), signInUrl: '/login', signUpUrl: '/signup' });
      } catch {
        // Clerk could not load (offline, blocked): nobody can be signed in on this page.
        if (!cancelled) apply(null);
        return;
      }
      if (cancelled) return;
      clerkRef.current = c;
      setClerk(c);
      setUnauthorizedHandler(async () => {
        if (!c.user) return false;
        try { return await exchangeClerkSession(c); } catch { return false; }
      });
      await syncWithClerk(c, firstMe);
      let lastId = c.user?.id ?? null;
      stopListening = c.addListener(({ user: cu }) => {
        const id = cu?.id ?? null;
        if (id !== lastId) { lastId = id; void syncWithClerk(c); }
      });
    })();
    return () => {
      cancelled = true;
      stopListening?.();
      if (clerkRef.current) setUnauthorizedHandler(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const logout = async () => {
    try {
      await academyAPI.auth.logout();
      const c = clerkRef.current;
      if (c) { writeClerkUid(null); await c.signOut().catch(() => {}); }
    } finally {
      setUser(null);
      writeUserHint(null);
      window.location.href = '/login';
    }
  };

  return (
    <AcademyContext.Provider value={{ user, loading: verifying && !user, refreshUser: fetchUser, logout, authProvider, clerk }}>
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
