// Student sign-in with Clerk, on the page side (the server side is functions/api/academy/auth/_clerk.ts).
//
// Nothing about Clerk is built into the bundle: the page asks /api/academy/auth/config which sign-in this deployment uses, and when
// it is Clerk, loads clerk-js from that Clerk app's own Frontend API host (named inside the publishable key). So the same build
// works with the dev Clerk app on dev and the prod Clerk app on prod. After a Clerk sign-in the page swaps the Clerk session token
// for the site's own one-hour cookie (POST /api/academy/auth/clerk); every other API call keeps using that cookie.

export type AuthConfig = { provider: 'password' } | { provider: 'clerk'; clerkPublishableKey: string; clerkFrontendApi: string };

/** The parts of clerk-js the site uses. */
export interface ClerkLike {
  load: (opts?: Record<string, unknown>) => Promise<void>;
  user: { id: string } | null | undefined;
  session: { getToken: () => Promise<string | null> } | null | undefined;
  openSignIn: (props?: Record<string, unknown>) => void;
  openSignUp: (props?: Record<string, unknown>) => void;
  openUserProfile: (props?: Record<string, unknown>) => void;
  signOut: (opts?: Record<string, unknown>) => Promise<void>;
  addListener: (cb: (resources: { user?: { id: string } | null; session?: unknown }) => void) => () => void;
}

declare global {
  interface Window { Clerk?: ClerkLike }
}

let configPromise: Promise<AuthConfig> | null = null;

/** Which sign-in this deployment uses. A failed lookup counts as the old password sign-in, so the site never locks everyone out. */
export function loadAuthConfig(fetchImpl: typeof fetch = fetch): Promise<AuthConfig> {
  if (!configPromise) {
    configPromise = (async () => {
      try {
        const res = await fetchImpl('/api/academy/auth/config', { headers: { Accept: 'application/json' } });
        if (!res.ok) return { provider: 'password' } as AuthConfig;
        const c: any = await res.json();
        if (c?.provider === 'clerk' && typeof c.clerkPublishableKey === 'string' && typeof c.clerkFrontendApi === 'string' && /^[a-z0-9.-]+$/i.test(c.clerkFrontendApi)) {
          return { provider: 'clerk', clerkPublishableKey: c.clerkPublishableKey, clerkFrontendApi: c.clerkFrontendApi };
        }
      } catch { /* offline or old server */ }
      return { provider: 'password' } as AuthConfig;
    })();
  }
  return configPromise;
}

/** The clerk-js address for a Frontend API host (Clerk's documented script-tag install). Major version pinned. */
export const clerkScriptUrl = (frontendApi: string) => `https://${frontendApi}/npm/@clerk/clerk-js@5/dist/clerk.browser.js`;

let clerkPromise: Promise<ClerkLike> | null = null;
let loadedClerk: ClerkLike | null = null;

export function loadClerk(config: Extract<AuthConfig, { provider: 'clerk' }>): Promise<ClerkLike> {
  if (!clerkPromise) {
    clerkPromise = new Promise<ClerkLike>((resolve, reject) => {
      const ready = async () => {
        const clerk = window.Clerk;
        if (!clerk) { reject(new Error('Clerk did not load')); return; }
        try { await clerk.load(); loadedClerk = clerk; resolve(clerk); } catch (e) { reject(e); }
      };
      if (window.Clerk) { void ready(); return; }
      const s = document.createElement('script');
      s.src = clerkScriptUrl(config.clerkFrontendApi);
      s.async = true;
      s.crossOrigin = 'anonymous';
      s.setAttribute('data-clerk-publishable-key', config.clerkPublishableKey);
      s.onload = () => { void ready(); };
      s.onerror = () => reject(new Error('Clerk did not load'));
      document.head.appendChild(s);
    }).catch((e) => { clerkPromise = null; throw e; });
  }
  return clerkPromise;
}

/** The Clerk instance once it has loaded, else null (the old password sign-in, or Clerk still loading). */
export const currentClerk = (): ClerkLike | null => loadedClerk;

const REFERRAL_KEY = 'spotclm_ref';

/** Keeps an invite code from ?ref= until the first Clerk sign-in, which may come after Clerk's own pages and a reload. */
export function rememberReferral(code: string | null | undefined) {
  if (!code) return;
  try { sessionStorage.setItem(REFERRAL_KEY, code.slice(0, 40)); } catch { /* storage off */ }
}
function takeReferral(): string {
  try { return sessionStorage.getItem(REFERRAL_KEY) || ''; } catch { return ''; }
}
function clearReferral() {
  try { sessionStorage.removeItem(REFERRAL_KEY); } catch { /* storage off */ }
}

let exchanging: Promise<boolean> | null = null;

/** Swaps the current Clerk session for the site's cookie. True when the site now has a signed-in learner. One at a time. */
export function exchangeClerkSession(clerk: ClerkLike, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  if (!exchanging) {
    exchanging = (async () => {
      const token = clerk.session ? await clerk.session.getToken() : null;
      if (!token) return false;
      const res = await fetchImpl('/api/academy/auth/clerk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ referralCode: takeReferral() || undefined }),
      });
      if (res.ok) { clearReferral(); return true; }
      let message = 'Sign-in could not be finished.';
      try { const d: any = await res.json(); if (d?.error) message = d.error; } catch { /* no body */ }
      throw Object.assign(new Error(message), { status: res.status });
    })().finally(() => { exchanging = null; });
  }
  return exchanging;
}

/** Opens Clerk's own sign-in or sign-up window. After it, Clerk reloads the page at `redirect`, where the session is swapped. */
export function openClerk(clerk: ClerkLike, mode: 'signin' | 'signup', redirect?: string) {
  const to = new URL(redirect || '/dashboard', window.location.origin).toString();
  const props = { forceRedirectUrl: to, signInForceRedirectUrl: to, signUpForceRedirectUrl: to };
  if (mode === 'signup') clerk.openSignUp(props);
  else clerk.openSignIn(props);
}

/** For tests: forget the loaded config and Clerk. */
export function resetClerkForTests() {
  configPromise = null;
  clerkPromise = null;
  loadedClerk = null;
  exchanging = null;
}
