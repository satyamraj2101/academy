// Student sign-in with Clerk (Prod Readiness PR-13).
//
// Clerk owns the account (sign up, sign in, password, email check, two-step verification). The site keeps its own learner row in
// academy_users, so enrolments, progress, wallet credits, referrals and signed media links (all keyed on academy_users.id) do not
// change. After a learner signs in with Clerk, the page swaps the Clerk session token for the site's usual one-hour academy_token
// cookie (POST /api/academy/auth/clerk). Every other route keeps reading that cookie exactly as before.
//
// Clerk is on only when both keys are set for the Pages project:
//   CLERK_PUBLISHABLE_KEY  plain text or secret (both reach the server at run time); handed to the page at run time (GET /api/academy/auth/config), so one build works
//                          with the dev Clerk app on dev and the separate prod Clerk app on prod
//   CLERK_SECRET_KEY       secret; used only to read a new learner's verified email and name from Clerk's Backend API
// Optional:
//   CLERK_JWT_KEY              the app's PEM public key, to check tokens without fetching Clerk's key set
//   CLERK_AUTHORIZED_PARTIES   extra page origins (comma separated) allowed to send tokens; the site's own origin is always allowed
// With only one of the two keys set, Clerk stays off and the old email and password sign-in keeps working.
import { createRemoteJWKSet, importSPKI, jwtVerify, SignJWT, type JWTPayload } from 'jose';
import type { Env } from './middleware';
import { logAcademyAction } from './middleware';

/** Stored as password_hash for learners made through Clerk. It never matches a password (the check wants iterations:salt:hash). */
export const CLERK_PASSWORD_PLACEHOLDER = '!clerk';

export const ACADEMY_TOKEN_TTL_SECONDS = 3600;

export function clerkEnabled(env: Pick<Env, 'CLERK_PUBLISHABLE_KEY' | 'CLERK_SECRET_KEY'>): boolean {
  return !!(env.CLERK_PUBLISHABLE_KEY?.trim() && env.CLERK_SECRET_KEY?.trim() && frontendApiFromKey(env.CLERK_PUBLISHABLE_KEY));
}

/** The answer the old password routes give once Clerk is on, so a password can't be used to get round Clerk. */
export function clerkOnlyResponse(headers: Record<string, string>): Response {
  return new Response(JSON.stringify({ error: 'Sign-in is handled by Clerk on this site. Use the Sign in button.', clerk: true }), { status: 410, headers });
}

/**
 * The Clerk Frontend API host named inside a publishable key: pk_test_<base64("host$")> or pk_live_<...>. Null for anything else.
 * The page loads clerk-js from this host and the server takes the token issuer from it.
 */
export function frontendApiFromKey(key: string | undefined | null): string | null {
  const m = /^pk_(test|live)_([A-Za-z0-9+/=_-]+)$/.exec((key || '').trim());
  if (!m) return null;
  let decoded: string;
  try { decoded = atob(m[2].replace(/-/g, '+').replace(/_/g, '/')); } catch { return null; }
  if (!decoded.endsWith('$')) return null;
  const host = decoded.slice(0, -1).toLowerCase();
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(host) ? host : null;
}

const jwksByIssuer = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
function jwksFor(issuer: string) {
  let set = jwksByIssuer.get(issuer);
  if (!set) { set = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`)); jwksByIssuer.set(issuer, set); }
  return set;
}

type VerifyKey = CryptoKey | Uint8Array | ReturnType<typeof createRemoteJWKSet>;

export interface ClerkVerifyOptions {
  /** The origin of the page that called (the request's own origin). Always allowed as the token's azp. */
  origin: string;
  /** For tests: the key to check the signature with, in place of Clerk's key set. */
  key?: VerifyKey;
}

/** Checks a Clerk session token and returns the Clerk user id, or throws. */
export async function verifyClerkToken(token: string, env: Env, opts: ClerkVerifyOptions): Promise<{ userId: string; payload: JWTPayload }> {
  const host = frontendApiFromKey(env.CLERK_PUBLISHABLE_KEY);
  if (!host) throw new Error('Clerk is not configured');
  const issuer = `https://${host}`;
  let key: VerifyKey;
  if (opts.key) key = opts.key;
  else if (env.CLERK_JWT_KEY?.trim()) key = await importSPKI(env.CLERK_JWT_KEY.trim().replace(/\\n/g, '\n'), 'RS256');
  else key = jwksFor(issuer);
  const { payload } = await jwtVerify(token, key as any, { issuer, algorithms: ['RS256'], clockTolerance: 5 });
  const allowed = new Set([opts.origin, ...(env.CLERK_AUTHORIZED_PARTIES || '').split(',').map(s => s.trim().replace(/\/$/, '')).filter(Boolean)]);
  if (typeof payload.azp === 'string' && payload.azp && !allowed.has(payload.azp.replace(/\/$/, ''))) throw new Error('Token was made for another site');
  if (payload.sts === 'pending') throw new Error('Clerk session is not finished yet');
  if (typeof payload.sub !== 'string' || !payload.sub) throw new Error('Token has no user');
  return { userId: payload.sub, payload };
}

export interface ClerkUserInfo {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  imageUrl: string | null;
  blocked: boolean;
}

/** Reads a Clerk user from the Backend API. Email is the primary address, and only when Clerk has verified it (else ''). */
export async function fetchClerkUser(userId: string, secretKey: string, fetchImpl: typeof fetch = fetch): Promise<ClerkUserInfo> {
  const res = await fetchImpl(`https://api.clerk.com/v1/users/${encodeURIComponent(userId)}`, { headers: { Authorization: `Bearer ${secretKey}`, Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Clerk user lookup failed (${res.status})`);
  const u: any = await res.json();
  const emails: any[] = Array.isArray(u?.email_addresses) ? u.email_addresses : [];
  const primary = emails.find(e => e?.id === u?.primary_email_address_id);
  const email = primary && primary.verification?.status === 'verified' && typeof primary.email_address === 'string' ? primary.email_address.toLowerCase().trim() : '';
  return {
    id: String(u?.id || userId),
    email,
    firstName: typeof u?.first_name === 'string' ? u.first_name.trim() : '',
    lastName: typeof u?.last_name === 'string' ? u.last_name.trim() : '',
    imageUrl: typeof u?.image_url === 'string' && u.image_url ? u.image_url : null,
    blocked: !!(u?.banned || u?.locked),
  };
}

export interface LearnerRow {
  id: string;
  email: string;
  full_name: string;
  role: string;
  partner_status: string;
  credit_balance: number;
  referral_code: string;
  avatar_url: string | null;
  is_active: number;
  clerk_user_id: string | null;
}

const LEARNER_COLUMNS = 'id, email, full_name, role, partner_status, credit_balance, referral_code, avatar_url, is_active, clerk_user_id';

export function generateReferralCode(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const array = new Uint8Array(4);
  crypto.getRandomValues(array);
  let result = 'SPOT-';
  for (const byte of array) result += chars[byte % chars.length];
  return result;
}

export class ClerkLinkError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export type LinkOutcome = { learner: LearnerRow; how: 'linked-before' | 'linked-by-email' | 'created'; referredBy: string | null };

/**
 * Finds the learner row for a Clerk user, in this order: already linked by clerk_user_id; an existing account with the same
 * verified email (old password accounts, so their courses and credits carry over); else a new student account. Only the
 * first sign-in reads Clerk's Backend API.
 */
export async function findOrLinkLearner(
  db: D1Database,
  clerkUserId: string,
  loadUser: () => Promise<ClerkUserInfo>,
  opts: { referralCode?: string; ipHash?: string | null; now?: string } = {},
): Promise<LinkOutcome> {
  const linked = await db.prepare(`SELECT ${LEARNER_COLUMNS} FROM academy_users WHERE clerk_user_id = ?`).bind(clerkUserId).first<LearnerRow>();
  if (linked) return { learner: linked, how: 'linked-before', referredBy: null };

  const cu = await loadUser();
  if (cu.blocked) throw new ClerkLinkError('This account is blocked.', 403);
  if (!cu.email || !cu.email.includes('@')) throw new ClerkLinkError('Verify your email address with Clerk, then sign in again.', 403);
  const now = opts.now || new Date().toISOString();

  const byEmail = await db.prepare(`SELECT ${LEARNER_COLUMNS} FROM academy_users WHERE email = ?`).bind(cu.email).first<LearnerRow>();
  if (byEmail) {
    if (byEmail.clerk_user_id && byEmail.clerk_user_id !== clerkUserId) throw new ClerkLinkError('This email is already linked to another sign-in. Contact support to move it.', 409);
    await db.prepare('UPDATE academy_users SET clerk_user_id = ?, is_email_verified = 1, updated_at = ? WHERE id = ? AND clerk_user_id IS NULL').bind(clerkUserId, now, byEmail.id).run();
    const after = await db.prepare(`SELECT ${LEARNER_COLUMNS} FROM academy_users WHERE id = ?`).bind(byEmail.id).first<LearnerRow>();
    if (!after || after.clerk_user_id !== clerkUserId) throw new ClerkLinkError('This email is already linked to another sign-in. Contact support to move it.', 409);
    return { learner: after, how: 'linked-by-email', referredBy: null };
  }

  let referredBy: string | null = null;
  const code = (opts.referralCode || '').trim();
  if (code) {
    const referrer = await db.prepare('SELECT referral_code FROM academy_users WHERE referral_code = ?').bind(code).first<{ referral_code: string }>();
    if (referrer) referredBy = referrer.referral_code; // a wrong code is ignored here: the account is already made in Clerk
  }

  let newCode = '';
  for (let i = 0; i < 20; i++) {
    newCode = generateReferralCode();
    if (!(await db.prepare('SELECT id FROM academy_users WHERE referral_code = ?').bind(newCode).first())) break;
  }

  const id = crypto.randomUUID();
  const fullName = `${cu.firstName} ${cu.lastName}`.trim() || cu.email.split('@')[0];
  try {
    await db.prepare(`INSERT INTO academy_users (id, email, password_hash, full_name, avatar_url, is_email_verified, referral_code, referred_by, signup_ip_hash, clerk_user_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)`)
      .bind(id, cu.email, CLERK_PASSWORD_PLACEHOLDER, fullName, cu.imageUrl, newCode, referredBy, opts.ipHash || null, clerkUserId, now, now).run();
  } catch (e) {
    // Two first sign-ins at once (two tabs): the other one made the row, so use it.
    const raced = await db.prepare(`SELECT ${LEARNER_COLUMNS} FROM academy_users WHERE clerk_user_id = ?`).bind(clerkUserId).first<LearnerRow>();
    if (raced) return { learner: raced, how: 'linked-before', referredBy: null };
    throw e;
  }
  const created = await db.prepare(`SELECT ${LEARNER_COLUMNS} FROM academy_users WHERE id = ?`).bind(id).first<LearnerRow>();
  if (!created) throw new Error('New learner row not found');
  return { learner: created, how: 'created', referredBy };
}

/** The site's own learner token, the same shape login.ts makes, so every route and the media links accept it. */
export async function signAcademyToken(learner: Pick<LearnerRow, 'id' | 'email' | 'role' | 'partner_status'>, secret: string): Promise<string> {
  return new SignJWT({ sub: learner.id, email: learner.email, role: learner.role || 'student', partner_status: learner.partner_status || 'none', via: 'clerk' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${ACADEMY_TOKEN_TTL_SECONDS}s`)
    .sign(new TextEncoder().encode(secret));
}

export function learnerJson(l: LearnerRow) {
  return {
    id: l.id,
    fullName: l.full_name,
    email: l.email,
    role: l.role,
    partnerStatus: l.partner_status,
    creditBalance: l.credit_balance,
    referralCode: l.referral_code,
    avatarUrl: l.avatar_url,
  };
}

export async function auditClerkSignIn(db: D1Database, outcome: LinkOutcome, request: Request) {
  const action = outcome.how === 'created' ? 'user.register' : 'user.login';
  await logAcademyAction(db, outcome.learner.id, action, 'user', outcome.learner.id, { source: 'clerk', how: outcome.how }, request);
}

