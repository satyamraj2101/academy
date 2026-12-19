// Student sign-in with Clerk, on the page side: which sign-in the site uses comes from the server at run time; a Clerk session is
// swapped for the site's cookie (with an invite code once); a call that hits an expired cookie renews it and is sent once more;
// the provider follows the Clerk session (signed in with Clerk = signed in here; signed out of Clerk = an old cookie is ended).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import { academyAPI, setUnauthorizedHandler } from '../academy/api';
import { exchangeClerkSession, loadAuthConfig, loadClerk, rememberReferral, resetClerkForTests, clerkScriptUrl, clerkUiScriptUrl, type ClerkLike } from '../academy/clerk';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => { resetClerkForTests(); sessionStorage.clear(); localStorage.clear(); });
afterEach(() => { vi.unstubAllGlobals(); setUnauthorizedHandler(null); });

describe('which sign-in the site uses', () => {
  it('uses Clerk when the server says so, with the key from the server rather than the build', async () => {
    const f = vi.fn(async () => json({ provider: 'clerk', clerkPublishableKey: 'pk_test_x', clerkFrontendApi: 'clerk.academy.example' }));
    expect(await loadAuthConfig(f as any)).toEqual({ provider: 'clerk', clerkPublishableKey: 'pk_test_x', clerkFrontendApi: 'clerk.academy.example' });
    // Core 3: clerk-js 6 plus the separate @clerk/ui bundle. clerk-js 5 is refused by Clerk as "an outdated version of Clerk".
    expect(clerkScriptUrl('clerk.academy.example')).toBe('https://clerk.academy.example/npm/@clerk/clerk-js@6/dist/clerk.browser.js');
    expect(clerkUiScriptUrl('clerk.academy.example')).toBe('https://clerk.academy.example/npm/@clerk/ui@1/dist/ui.browser.js');
  });

  it('loads clerk-js and the Clerk UI bundle, and hands the UI to Clerk.load', async () => {
    const load = vi.fn(async () => {});
    const appended: HTMLScriptElement[] = [];
    const spy = vi.spyOn(document.head, 'appendChild').mockImplementation((n: any) => {
      appended.push(n);
      if (n.src.includes('@clerk/ui@1')) (window as any).__internal_ClerkUICtor = class UI {};
      else (window as any).Clerk = fakeClerk({ load });
      queueMicrotask(() => n.onload?.());
      return n;
    });
    try {
      const clerk = await loadClerk({ provider: 'clerk', clerkPublishableKey: 'pk_test_x', clerkFrontendApi: 'clerk.academy.example' }, { appearance: { variables: {} } });
      expect(appended.map(s => s.src).sort()).toEqual([
        'https://clerk.academy.example/npm/@clerk/clerk-js@6/dist/clerk.browser.js',
        'https://clerk.academy.example/npm/@clerk/ui@1/dist/ui.browser.js',
      ]);
      expect(appended.find(s => s.src.includes('clerk-js'))!.getAttribute('data-clerk-publishable-key')).toBe('pk_test_x');
      expect(load).toHaveBeenCalledWith({ appearance: { variables: {} }, ui: { ClerkUI: (window as any).__internal_ClerkUICtor } });
      expect(clerk).toBe((window as any).Clerk);
    } finally {
      spy.mockRestore();
      delete (window as any).Clerk;
      delete (window as any).__internal_ClerkUICtor;
    }
  });

  it('falls back to the password sign-in when the answer is missing, broken or names an odd host', async () => {
    expect(await loadAuthConfig((async () => { throw new Error('offline'); }) as any)).toEqual({ provider: 'password' });
    resetClerkForTests();
    expect(await loadAuthConfig((async () => json({}, 500)) as any)).toEqual({ provider: 'password' });
    resetClerkForTests();
    expect(await loadAuthConfig((async () => json({ provider: 'clerk', clerkPublishableKey: 'pk', clerkFrontendApi: 'evil.com/x"' })) as any)).toEqual({ provider: 'password' });
  });
});

const fakeClerk = (over: Partial<ClerkLike> = {}): ClerkLike => ({
  load: async () => {}, user: { id: 'user_lily' }, session: { getToken: async () => 'clerk-session-token' },
  openSignIn: vi.fn(), openSignUp: vi.fn(), openUserProfile: vi.fn(),
  mountSignIn: vi.fn(), unmountSignIn: vi.fn(), mountSignUp: vi.fn(), unmountSignUp: vi.fn(), signOut: vi.fn(async () => {}), addListener: () => () => {}, ...over,
});

describe('swapping the Clerk session for the site cookie', () => {
  it('sends the Clerk token and the remembered invite code once', async () => {
    rememberReferral('SPOT-MEER');
    const f = vi.fn(async () => json({ success: true }));
    expect(await exchangeClerkSession(fakeClerk(), f as any)).toBe(true);
    const [url, init] = f.mock.calls[0] as any;
    expect(url).toBe('/api/academy/auth/clerk');
    expect(init.headers.Authorization).toBe('Bearer clerk-session-token');
    expect(JSON.parse(init.body)).toEqual({ referralCode: 'SPOT-MEER' });
    await exchangeClerkSession(fakeClerk(), f as any);
    expect(JSON.parse((f.mock.calls[1] as any)[1].body)).toEqual({});
  });

  it('says why when the server refuses, and does nothing with no Clerk session', async () => {
    const f = vi.fn(async () => json({ error: 'Verify your email address with Clerk, then sign in again.' }, 403));
    await expect(exchangeClerkSession(fakeClerk(), f as any)).rejects.toThrow('Verify your email');
    expect(await exchangeClerkSession(fakeClerk({ session: null }), f as any)).toBe(false);
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe('an expired site cookie', () => {
  it('is renewed once and the call is sent again', async () => {
    const f = vi.fn().mockResolvedValueOnce(json({ error: 'expired' }, 401)).mockResolvedValueOnce(json({ ok: 1 }));
    vi.stubGlobal('fetch', f);
    const renew = vi.fn(async () => true);
    setUnauthorizedHandler(renew);
    expect(await academyAPI.enrollments.list()).toEqual({ ok: 1 });
    expect(renew).toHaveBeenCalledTimes(1);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('is not renewed in a loop, and sign-in calls are never retried', async () => {
    const f = vi.fn(async () => json({ error: 'nope' }, 401));
    vi.stubGlobal('fetch', f);
    setUnauthorizedHandler(vi.fn(async () => true));
    await expect(academyAPI.enrollments.list()).rejects.toThrow('nope');
    expect(f).toHaveBeenCalledTimes(2);
    f.mockClear();
    await expect(academyAPI.auth.logout()).rejects.toThrow();
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('is left alone with the old password sign-in (no handler)', async () => {
    const f = vi.fn(async () => json({ error: 'nope' }, 401));
    vi.stubGlobal('fetch', f);
    await expect(academyAPI.enrollments.list()).rejects.toThrow('nope');
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe('the provider with Clerk on', () => {
  const USER = { id: 'u1', email: 'lily@example.com', fullName: 'Lily Rao', role: 'student', partnerStatus: 'none', creditBalance: 0, referralCode: 'SPOT-LILY' };

  async function mount(clerk: ClerkLike, routes: Record<string, () => Response>) {
    vi.resetModules();
    vi.doMock('../academy/clerk', async (orig) => ({
      ...(await orig<any>()),
      loadAuthConfig: async () => ({ provider: 'clerk', clerkPublishableKey: 'pk_test_x', clerkFrontendApi: 'clerk.academy.example' }),
      loadClerk: async () => clerk,
    }));
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => { const key = `${init?.method || 'GET'} ${url}`; calls.push(key); return (routes[key] || (() => json({}, 404)))(); }));
    const { AcademyProvider, useAcademy } = await import('../academy/context');
    function Probe() { const { user, loading, authProvider } = useAcademy(); return <p data-testid="p">{`${authProvider}:${loading ? 'unknown' : user ? user.fullName : 'out'}`}</p>; }
    render(<AcademyProvider><Probe /></AcademyProvider>);
    return calls;
  }

  it('swaps a Clerk session for the site cookie when there is none yet', async () => {
    let signedIn = false;
    const calls = await mount(fakeClerk(), {
      'GET /api/academy/auth/me': () => (signedIn ? json({ success: true, user: USER }) : json({ error: 'no' }, 401)),
      'POST /api/academy/auth/clerk': () => { signedIn = true; return json({ success: true, user: USER }); },
    });
    await waitFor(() => expect(screen.getByTestId('p').textContent).toBe('clerk:Lily Rao'));
    expect(calls).toContain('POST /api/academy/auth/clerk');
    expect(localStorage.getItem('spotclm_clerk_uid')).toBe('user_lily');
  });

  it('ends an old password-login cookie when there is no Clerk session', async () => {
    const calls = await mount(fakeClerk({ user: null, session: null }), {
      'GET /api/academy/auth/me': () => json({ success: true, user: USER }),
      'POST /api/academy/auth/logout': () => json({ success: true }),
    });
    await waitFor(() => expect(screen.getByTestId('p').textContent).toBe('clerk:out'));
    expect(calls).toContain('POST /api/academy/auth/logout');
    expect(calls).not.toContain('POST /api/academy/auth/clerk');
  });

  it('follows a Clerk sign-out made in Clerk\'s own window', async () => {
    let listener: ((r: any) => void) | undefined;
    const clerk = fakeClerk({ addListener: (cb) => { listener = cb; return () => {}; } });
    localStorage.setItem('spotclm_clerk_uid', 'user_lily');
    const calls = await mount(clerk, {
      'GET /api/academy/auth/me': () => json({ success: true, user: USER }),
      'POST /api/academy/auth/logout': () => json({ success: true }),
    });
    await waitFor(() => expect(screen.getByTestId('p').textContent).toBe('clerk:Lily Rao'));
    expect(calls).not.toContain('POST /api/academy/auth/clerk'); // the cookie was already made for this Clerk user
    await act(async () => { (clerk as any).user = null; (clerk as any).session = null; listener!({ user: null }); });
    await waitFor(() => expect(screen.getByTestId('p').textContent).toBe('clerk:out'));
    expect(calls).toContain('POST /api/academy/auth/logout');
  });
});

describe('the sign-in dialog with Clerk on', () => {
  async function open(clerk: ClerkLike, mode: 'signin' | 'signup', path = '/courses?ref=SPOT-MEER') {
    vi.resetModules();
    vi.doMock('../academy/context', () => ({ useAcademy: () => ({ authProvider: 'clerk', clerk, user: null, loading: false, refreshUser: async () => {} }) }));
    const { AuthDialogProvider, useAuthDialog } = await import('../academy/AuthDialog');
    const { MemoryRouter } = await import('react-router-dom');
    window.history.replaceState(null, '', path);
    function Opener() { const { openAuth } = useAuthDialog(); return <button onClick={() => openAuth(mode, { redirect: '/learn/clm' })}>open</button>; }
    render(<MemoryRouter><AuthDialogProvider><Opener /></AuthDialogProvider></MemoryRouter>);
    await act(async () => { screen.getByText('open').click(); });
  }

  afterEach(() => { vi.doUnmock('../academy/context'); window.history.replaceState(null, '', '/'); });

  it('puts Clerk\'s sign-in form in the site\'s own dialog, styled with the site\'s tokens, and never opens Clerk\'s window', async () => {
    const clerk = fakeClerk({ user: null, session: null });
    await open(clerk, 'signin');
    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeTruthy();
    expect(clerk.openSignIn).not.toHaveBeenCalled();
    expect(clerk.mountSignIn).toHaveBeenCalledTimes(1);
    const [node, props] = (clerk.mountSignIn as any).mock.calls[0];
    expect(node).toBeInstanceOf(HTMLDivElement);
    expect(props.forceRedirectUrl).toBe(`${window.location.origin}/learn/clm`);
    expect(props.routing).toBe('hash');
    expect(props.appearance.variables.colorPrimary).toBeTruthy();
    expect(props.appearance.elements.header).toEqual({ display: 'none' });
    expect(props.appearance.elements.footerAction).toEqual({ display: 'none' });
    expect(sessionStorage.getItem('spotclm_ref')).toBe('SPOT-MEER');
  });

  it('uses one combined Clerk form for sign up too, so an existing account never leaves the dialog', async () => {
    const clerk = fakeClerk({ user: null, session: null });
    await open(clerk, 'signup');
    expect(screen.getByRole('heading', { name: 'Create your free account' })).toBeTruthy();
    expect(clerk.mountSignUp).not.toHaveBeenCalled();
    expect(clerk.mountSignIn).toHaveBeenCalledTimes(1);
    expect((clerk.mountSignIn as any).mock.calls[0][1].withSignUp).toBe(true);
    await act(async () => { screen.getByRole('button', { name: 'Sign in' }).click(); });
    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeTruthy();
    expect(clerk.unmountSignIn).toHaveBeenCalledTimes(1);
    expect(clerk.mountSignIn).toHaveBeenCalledTimes(2);
  });
});
