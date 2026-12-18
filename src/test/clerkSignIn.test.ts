// @vitest-environment node
// Student sign-in with Clerk, on a real database: a Clerk session token is swapped for the site's own academy_token cookie; the
// learner row is found by Clerk id, else an old password account with the same verified email is linked (keeping its courses),
// else a new student is made (with an invite code). The cookie works for every route and for the signed media links. With Clerk
// on, the old password routes refuse; with Clerk off (only one key set, or none) nothing changes.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SignJWT, exportSPKI, generateKeyPair, jwtVerify } from 'jose';
import { freshDb } from './helpers/sqliteDb';
import { onRequestPost as exchange } from '../../functions/api/academy/auth/clerk';
import { onRequestGet as config } from '../../functions/api/academy/auth/config';
import { onRequestGet as meGet } from '../../functions/api/academy/auth/me';
import { onRequestPost as login } from '../../functions/api/academy/auth/login';
import { onRequestPost as register } from '../../functions/api/academy/auth/register';
import { onRequestPost as refresh } from '../../functions/api/academy/auth/refresh';
import { onRequestPost as forgot } from '../../functions/api/academy/auth/forgot-password';
import { onRequestPost as changePassword } from '../../functions/api/academy/auth/change-password';
import { onRequestGet as mediaGet } from '../../functions/api/academy/media/[[path]]';
import { signMedia, USER_TTL_SECONDS } from '../../functions/api/academy/_media';
import { CLERK_PASSWORD_PLACEHOLDER, clerkEnabled, frontendApiFromKey } from '../../functions/api/academy/auth/_clerk';

const SECRET = 'a-long-test-secret-for-the-academy-login';
const FAPI = 'clerk.academy-test.example';
const PK = `pk_test_${btoa(`${FAPI}$`)}`;
const ORIGIN = 'https://spotclm-academy.pages.dev';

let h: ReturnType<typeof freshDb>;
let keys: Awaited<ReturnType<typeof generateKeyPair>>;
let pem: string;
let clerkUsers: Record<string, any>;
let clerkCalls: string[];

beforeEach(async () => {
  h = freshDb();
  keys ??= await generateKeyPair('RS256', { extractable: true });
  pem ??= await exportSPKI(keys.publicKey);
  clerkUsers = {};
  clerkCalls = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.startsWith('https://api.clerk.com/v1/users/')) {
      clerkCalls.push(u);
      expect((init?.headers as any)?.Authorization).toBe('Bearer sk_test_server_only');
      const id = decodeURIComponent(u.split('/').pop()!);
      return clerkUsers[id] ? new Response(JSON.stringify(clerkUsers[id])) : new Response('{}', { status: 404 });
    }
    return new Response('{}', { status: 200 }); // emails (Resend) and anything else
  }));
});
afterEach(() => vi.unstubAllGlobals());

const clerkUser = (id: string, email: string, o: { verified?: boolean; first?: string; last?: string; banned?: boolean } = {}) => {
  clerkUsers[id] = {
    id, first_name: o.first ?? 'Lily', last_name: o.last ?? 'Rao', image_url: 'https://img.clerk.com/x.png', banned: !!o.banned, locked: false,
    primary_email_address_id: 'em1',
    email_addresses: [{ id: 'em1', email_address: email, verification: { status: o.verified === false ? 'unverified' : 'verified' } }],
  };
};

const sessionToken = (sub: string, o: { azp?: string; iss?: string; exp?: string; sts?: string } = {}) =>
  new SignJWT({ azp: o.azp ?? ORIGIN, sid: 'sess_1', ...(o.sts ? { sts: o.sts } : {}) })
    .setProtectedHeader({ alg: 'RS256' }).setSubject(sub).setIssuer(o.iss ?? `https://${FAPI}`).setIssuedAt().setExpirationTime(o.exp ?? '1m')
    .sign(keys.privateKey);

const envOf = (over: Record<string, unknown> = {}) => ({ DB: h.db, ACADEMY_JWT_SECRET: SECRET, CLERK_PUBLISHABLE_KEY: PK, CLERK_SECRET_KEY: 'sk_test_server_only', CLERK_JWT_KEY: pem, ...over });

async function call(fn: any, path: string, o: { method?: string; headers?: Record<string, string>; body?: unknown; env?: any; params?: any } = {}) {
  const waits: Promise<unknown>[] = [];
  const request = new Request(`${ORIGIN}${path}`, { method: o.method || 'POST', headers: { 'Content-Type': 'application/json', ...(o.headers || {}) }, body: o.method === 'GET' ? undefined : JSON.stringify(o.body ?? {}) });
  const r: Response = await fn({ request, env: o.env || envOf(), params: o.params || {}, waitUntil: (p: Promise<unknown>) => waits.push(p) });
  await Promise.all(waits);
  return { status: r.status, cookies: r.headers.getSetCookie?.() ?? [r.headers.get('Set-Cookie') || ''], body: await r.json().catch(() => null) as any };
}
const signIn = async (token: string, body: unknown = {}, env?: any) => call(exchange, '/api/academy/auth/clerk', { headers: { Authorization: `Bearer ${token}` }, body, env });
const academyCookie = (cookies: string[]) => cookies.find(c => c.startsWith('academy_token=') && !c.startsWith('academy_token=;'))?.split(';')[0].slice('academy_token='.length) || '';
const row = (sql: string, ...args: any[]) => h.sqlite.prepare(sql).get(...args) as any;

describe('settings', () => {
  it('reads the Frontend API host from a publishable key, and refuses anything else', () => {
    expect(frontendApiFromKey(PK)).toBe(FAPI);
    expect(frontendApiFromKey(`pk_live_${btoa('clerk.spotclm.com$')}`)).toBe('clerk.spotclm.com');
    expect(frontendApiFromKey(`pk_live_${btoa('clerk.spotclm.com$').replace(/=+$/, '')}`)).toBe('clerk.spotclm.com'); // Clerk keys often drop the padding
    expect(frontendApiFromKey('sk_test_abc')).toBeNull();
    expect(frontendApiFromKey(`pk_test_${btoa('evil.com/path$')}`)).toBeNull();
    expect(frontendApiFromKey(`pk_test_${btoa('no-dollar.example')}`)).toBeNull();
    expect(frontendApiFromKey('')).toBeNull();
  });

  it('turns Clerk on only when both keys are set', () => {
    expect(clerkEnabled({ CLERK_PUBLISHABLE_KEY: PK, CLERK_SECRET_KEY: 'sk' })).toBe(true);
    expect(clerkEnabled({ CLERK_PUBLISHABLE_KEY: PK })).toBe(false);
    expect(clerkEnabled({ CLERK_SECRET_KEY: 'sk' })).toBe(false);
    expect(clerkEnabled({ CLERK_PUBLISHABLE_KEY: 'pk_test_broken', CLERK_SECRET_KEY: 'sk' })).toBe(false);
  });

  it('tells the page which sign-in to use, and never sends the secret key', async () => {
    const on = await call(config, '/api/academy/auth/config', { method: 'GET' });
    expect(on.body).toEqual({ provider: 'clerk', clerkPublishableKey: PK, clerkFrontendApi: FAPI });
    expect(JSON.stringify(on.body)).not.toContain('sk_test');
    const off = await call(config, '/api/academy/auth/config', { method: 'GET', env: envOf({ CLERK_SECRET_KEY: undefined }) });
    expect(off.body).toEqual({ provider: 'password' });
  });
});

describe('swapping a Clerk session for the site cookie', () => {
  it('makes a new student on the first sign-in, with the invite code, and sets the usual one-hour cookie', async () => {
    h.sqlite.exec(`INSERT INTO academy_users (id, email, password_hash, full_name, referral_code, created_at, updated_at) VALUES ('REF', 'meera@x.com', 'x', 'Meera Nair', 'SPOT-MEER', 'n', 'n')`);
    clerkUser('user_lily', 'Lily@Example.com');
    const r = await signIn(await sessionToken('user_lily'), { referralCode: 'SPOT-MEER' });
    expect(r.status).toBe(200);
    expect(r.body.created).toBe(true);
    const u = row('SELECT * FROM academy_users WHERE clerk_user_id = ?', 'user_lily');
    expect(u).toMatchObject({ email: 'lily@example.com', full_name: 'Lily Rao', role: 'student', referred_by: 'SPOT-MEER', is_email_verified: 1, password_hash: CLERK_PASSWORD_PLACEHOLDER });
    expect(u.referral_code).toMatch(/^SPOT-[A-Z0-9]{4}$/);
    expect(r.body.user).toMatchObject({ id: u.id, email: 'lily@example.com', role: 'student' });

    const cookie = academyCookie(r.cookies);
    const { payload } = await jwtVerify(cookie, new TextEncoder().encode(SECRET));
    expect(payload).toMatchObject({ sub: u.id, email: 'lily@example.com', role: 'student' });
    expect(r.cookies.find(c => c.startsWith('academy_token='))).toMatch(/HttpOnly; Path=\/; SameSite=Strict; Secure; Max-Age=3600/);
    expect(r.cookies.some(c => c.startsWith('academy_refresh=;') && c.includes('Max-Age=0'))).toBe(true);
    expect(row(`SELECT COUNT(*) AS n FROM academy_audit_log WHERE action = 'user.register' AND actor_id = ?`, u.id).n).toBe(1);
  });

  it('reads Clerk only on the first sign-in; later sign-ins find the linked row by Clerk id', async () => {
    clerkUser('user_lily', 'lily@example.com');
    const first = await signIn(await sessionToken('user_lily'));
    expect(clerkCalls).toHaveLength(1);
    const again = await signIn(await sessionToken('user_lily'));
    expect(again.status).toBe(200);
    expect(again.body.created).toBe(false);
    expect(again.body.user.id).toBe(first.body.user.id);
    expect(clerkCalls).toHaveLength(1);
    expect(row('SELECT COUNT(*) AS n FROM academy_users').n).toBe(1);
  });

  it('links an existing password account with the same verified email, so its courses, credits and referral code stay', async () => {
    h.sqlite.exec(`
      INSERT INTO academy_users (id, email, password_hash, full_name, referral_code, credit_balance, created_at, updated_at) VALUES ('OLD', 'lily@example.com', '100000:aa:bb', 'Lily Old', 'SPOT-LILY', 500, 'n', 'n');
      INSERT INTO academy_courses (id, title, description, level, duration, category, price_usd, price_inr, status, created_at, updated_at) VALUES ('C1', 'Foundation', 'd', 'Beginner', '4w', 'CLM', 30, 2500, 'published', 'n', 'n');
      INSERT INTO academy_enrollments (id, user_id, course_id, enrolled_at, status) VALUES ('E1', 'OLD', 'C1', 'n', 'active');`);
    clerkUser('user_lily', 'lily@example.com');
    const r = await signIn(await sessionToken('user_lily'));
    expect(r.status).toBe(200);
    expect(r.body.user).toMatchObject({ id: 'OLD', fullName: 'Lily Old', creditBalance: 500, referralCode: 'SPOT-LILY' });
    expect(row('SELECT clerk_user_id, is_email_verified FROM academy_users WHERE id = ?', 'OLD')).toEqual({ clerk_user_id: 'user_lily', is_email_verified: 1 });
    expect(row('SELECT COUNT(*) AS n FROM academy_users').n).toBe(1);
    const me = await call(meGet, '/api/academy/auth/me', { method: 'GET', headers: { Cookie: `academy_token=${academyCookie(r.cookies)}` } });
    expect(me.status).toBe(200);
    expect(me.body.user.id).toBe('OLD');
    expect(row(`SELECT user_id FROM academy_enrollments WHERE id = 'E1'`).user_id).toBe('OLD');
  });

  it('will not link or make an account without a verified email', async () => {
    h.sqlite.exec(`INSERT INTO academy_users (id, email, password_hash, full_name, created_at, updated_at) VALUES ('OLD', 'lily@example.com', 'x', 'Lily Old', 'n', 'n')`);
    clerkUser('user_lily', 'lily@example.com', { verified: false });
    const r = await signIn(await sessionToken('user_lily'));
    expect(r.status).toBe(403);
    expect(r.cookies.some(c => c.startsWith('academy_token=e'))).toBe(false);
    expect(row('SELECT clerk_user_id FROM academy_users WHERE id = ?', 'OLD').clerk_user_id).toBeNull();
  });

  it('refuses an email already linked to another Clerk account, a blocked Clerk user and an inactive learner', async () => {
    h.sqlite.exec(`INSERT INTO academy_users (id, email, password_hash, full_name, clerk_user_id, created_at, updated_at) VALUES ('OLD', 'lily@example.com', 'x', 'Lily Old', 'user_first', 'n', 'n')`);
    clerkUser('user_second', 'lily@example.com');
    expect((await signIn(await sessionToken('user_second'))).status).toBe(409);

    clerkUser('user_banned', 'b@example.com', { banned: true });
    expect((await signIn(await sessionToken('user_banned'))).status).toBe(403);

    h.sqlite.exec(`INSERT INTO academy_users (id, email, password_hash, full_name, clerk_user_id, is_active, created_at, updated_at) VALUES ('OFF', 'off@example.com', 'x', 'Off', 'user_off', 0, 'n', 'n')`);
    expect((await signIn(await sessionToken('user_off'))).status).toBe(403);
  });

  it('refuses a token that is missing, expired, from another Clerk app, made for another site, unfinished, or signed with the wrong key', async () => {
    clerkUser('user_lily', 'lily@example.com');
    expect((await call(exchange, '/api/academy/auth/clerk', {})).status).toBe(401);
    expect((await signIn(await sessionToken('user_lily', { exp: '-1m' }))).status).toBe(401);
    expect((await signIn(await sessionToken('user_lily', { iss: 'https://other.clerk.accounts.dev' }))).status).toBe(401);
    expect((await signIn(await sessionToken('user_lily', { azp: 'https://evil.example' }))).status).toBe(401);
    expect((await signIn(await sessionToken('user_lily', { sts: 'pending' }))).status).toBe(401);
    const other = await generateKeyPair('RS256');
    const forged = await new SignJWT({ azp: ORIGIN }).setProtectedHeader({ alg: 'RS256' }).setSubject('user_lily').setIssuer(`https://${FAPI}`).setExpirationTime('1m').sign(other.privateKey);
    expect((await signIn(forged)).status).toBe(401);
    const hs = await new SignJWT({ azp: ORIGIN }).setProtectedHeader({ alg: 'HS256' }).setSubject('user_lily').setIssuer(`https://${FAPI}`).setExpirationTime('1m').sign(new TextEncoder().encode(SECRET));
    expect((await signIn(hs)).status).toBe(401);
    expect(row('SELECT COUNT(*) AS n FROM academy_users').n).toBe(0);
  });

  it('accepts an extra page origin listed in CLERK_AUTHORIZED_PARTIES', async () => {
    clerkUser('user_lily', 'lily@example.com');
    const env = envOf({ CLERK_AUTHORIZED_PARTIES: 'http://localhost:5173, https://staging.example/' });
    expect((await signIn(await sessionToken('user_lily', { azp: 'http://localhost:5173' }), {}, env)).status).toBe(200);
    expect((await signIn(await sessionToken('user_lily', { azp: 'https://staging.example' }), {}, env)).status).toBe(200);
  });

  it('is closed when Clerk is not set up', async () => {
    clerkUser('user_lily', 'lily@example.com');
    const r = await signIn(await sessionToken('user_lily'), {}, envOf({ CLERK_SECRET_KEY: '' }));
    expect(r.status).toBe(404);
  });
});

describe('the cookie from a Clerk sign-in', () => {
  it('opens the learner\'s own signed lesson video, and not another learner\'s', async () => {
    clerkUser('user_lily', 'lily@example.com');
    const r = await signIn(await sessionToken('user_lily'));
    const id = r.body.user.id;
    const bucket = { async get() { return { size: 5, httpEtag: '"e"', writeHttpMetadata: (hd: Headers) => hd.set('Content-Type', 'video/mp4'), body: new Response('VIDEO').body }; } };
    const env = { ...envOf(), ASSETS_BUCKET: bucket };
    const open = async (sub: string) => {
      const link = await signMedia(SECRET, 'videos/v1/final.mp4', { kind: 'user', id: sub }, USER_TTL_SECONDS);
      const res: Response = await mediaGet({ request: new Request(`${ORIGIN}${link}`, { headers: { Cookie: `academy_token=${academyCookie(r.cookies)}` } }), env, params: { path: link.split('?')[0].replace('/api/academy/media/', '').split('/') }, waitUntil: () => {} } as any);
      return res.status;
    };
    expect(await open(id)).toBe(200);
    expect(await open('someone-else')).toBe(403);
  });
});

describe('the old password routes', () => {
  it('refuse once Clerk is on, so a password cannot get round it', async () => {
    for (const fn of [login, register, refresh, forgot, changePassword]) {
      const r = await call(fn, '/api/academy/auth/x', { body: { email: 'a@b.c', password: 'Passw0rd!' }, env: { ...envOf(), ENQUIRY_KV: { get: async () => null, put: async () => {}, delete: async () => {} } } });
      expect(r.status).toBe(410);
      expect(r.body.clerk).toBe(true);
    }
  });

  it('work as before while Clerk is off', async () => {
    const r = await call(login, '/api/academy/auth/login', { body: { email: 'nobody@b.c', password: 'Passw0rd!' }, env: envOf({ CLERK_PUBLISHABLE_KEY: undefined, CLERK_SECRET_KEY: undefined }) });
    expect(r.status).toBe(401); // the usual "Invalid credentials", not the Clerk answer
  });

  it('never accept the placeholder stored for Clerk accounts as a password', async () => {
    clerkUser('user_lily', 'lily@example.com');
    await signIn(await sessionToken('user_lily'));
    const r = await call(login, '/api/academy/auth/login', { body: { email: 'lily@example.com', password: CLERK_PASSWORD_PLACEHOLDER }, env: envOf({ CLERK_PUBLISHABLE_KEY: undefined }) });
    expect(r.status).toBe(401);
  });
});
