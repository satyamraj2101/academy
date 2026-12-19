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
  /** Puts Clerk's sign-in or sign-up form inside a node of the site's own dialog, so it looks like the rest of the site. */
  mountSignIn: (node: HTMLDivElement, props?: Record<string, unknown>) => void;
  unmountSignIn: (node: HTMLDivElement) => void;
  mountSignUp: (node: HTMLDivElement, props?: Record<string, unknown>) => void;
  unmountSignUp: (node: HTMLDivElement) => void;
  signOut: (opts?: Record<string, unknown>) => Promise<void>;
  addListener: (cb: (resources: { user?: { id: string } | null; session?: unknown }) => void) => () => void;
}

declare global {
  interface Window { Clerk?: ClerkLike; __internal_ClerkUICtor?: unknown }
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

/**
 * Clerk's browser bundles on a Frontend API host (Clerk's documented script-tag install, Core 3). Major versions are pinned.
 * Core 3 split the sign-in screens out of clerk-js into @clerk/ui; clerk-js 5 (Core 2) is refused by Clerk with "This app uses an
 * outdated version of Clerk", so both files are needed.
 */
export const clerkScriptUrl = (frontendApi: string) => `https://${frontendApi}/npm/@clerk/clerk-js@6/dist/clerk.browser.js`;
export const clerkUiScriptUrl = (frontendApi: string) => `https://${frontendApi}/npm/@clerk/ui@1/dist/ui.browser.js`;

function addScript(src: string, attrs: Record<string, string> = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.crossOrigin = 'anonymous';
    for (const [k, v] of Object.entries(attrs)) s.setAttribute(k, v);
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Clerk did not load'));
    document.head.appendChild(s);
  });
}

let clerkPromise: Promise<ClerkLike> | null = null;
let loadedClerk: ClerkLike | null = null;

export function loadClerk(config: Extract<AuthConfig, { provider: 'clerk' }>, loadOptions: Record<string, unknown> = {}): Promise<ClerkLike> {
  if (!clerkPromise) {
    clerkPromise = (async () => {
      await Promise.all([
        window.__internal_ClerkUICtor ? Promise.resolve() : addScript(clerkUiScriptUrl(config.clerkFrontendApi)),
        window.Clerk ? Promise.resolve() : addScript(clerkScriptUrl(config.clerkFrontendApi), { 'data-clerk-publishable-key': config.clerkPublishableKey }),
      ]);
      const clerk = window.Clerk;
      if (!clerk || !window.__internal_ClerkUICtor) throw new Error('Clerk did not load');
      await clerk.load({ ...loadOptions, ui: { ClerkUI: window.__internal_ClerkUICtor } });
      loadedClerk = clerk;
      return clerk;
    })().catch((e) => { clerkPromise = null; throw e; });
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

/**
 * The props for Clerk's sign-in or sign-up form inside the site's dialog. After a sign-in Clerk loads `redirect` (default the
 * dashboard), where the session is swapped for the site's cookie. Google and LinkedIn open in a popup so the dialog and the page
 * stay put while the learner signs in there.
 */
export function clerkFormProps(redirect?: string) {
  const to = new URL(redirect || '/dashboard', window.location.origin).toString();
  return {
    routing: 'hash',
    withSignUp: true,
    oauthFlow: 'popup',
    forceRedirectUrl: to,
    signInForceRedirectUrl: to,
    signUpForceRedirectUrl: to,
  };
}

/** For tests: forget the loaded config and Clerk. */
export function resetClerkForTests() {
  configPromise = null;
  clerkPromise = null;
  loadedClerk = null;
  exchanging = null;
}
