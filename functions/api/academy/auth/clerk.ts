// POST /api/academy/auth/clerk: swaps a Clerk session token (Authorization: Bearer) for the site's one-hour academy_token cookie.
// The page calls it right after a Clerk sign-in, and again whenever the site's cookie runs out while Clerk still has a session.
// Body (optional): { referralCode } from an invite link, used only when this sign-in makes a new account. See _clerk.ts.
import { Env, CORS_HEADERS, corsOptionsResponse, errorResponse, hashIp } from './middleware';
import { ACADEMY_TOKEN_TTL_SECONDS, ClerkLinkError, auditClerkSignIn, clerkEnabled, fetchClerkUser, findOrLinkLearner, learnerJson, signAcademyToken, verifyClerkToken } from './_clerk';
import { sendEmail, emailTemplates } from '../../utils/email';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

export const onRequestPost: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  if (!clerkEnabled(env)) return errorResponse('Clerk sign-in is not set up on this site', 404);
  if (!env.DB || !env.ACADEMY_JWT_SECRET) return errorResponse('Server misconfigured', 503);

  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) return errorResponse('Unauthorized — missing Clerk session', 401);

  let body: Record<string, unknown> = {};
  try { body = (await request.json()) as Record<string, unknown>; } catch { /* the body is optional */ }
  const referralCode = typeof body.referralCode === 'string' ? body.referralCode.slice(0, 40) : '';

  let clerkUserId: string;
  try {
    ({ userId: clerkUserId } = await verifyClerkToken(token, env, { origin: new URL(request.url).origin }));
  } catch {
    return errorResponse('Unauthorized — invalid or expired Clerk session', 401);
  }

  let outcome;
  try {
    const ipHash = await hashIp(request.headers.get('CF-Connecting-IP') || '');
    outcome = await findOrLinkLearner(env.DB, clerkUserId, () => fetchClerkUser(clerkUserId, env.CLERK_SECRET_KEY!.trim()), { referralCode, ipHash });
  } catch (e) {
    if (e instanceof ClerkLinkError) return errorResponse(e.message, e.status);
    console.error('Clerk sign-in failed', e);
    return errorResponse('Sign-in could not be finished. Try again in a moment.', 502);
  }

  const learner = outcome.learner;
  if (learner.is_active !== 1) return errorResponse('This account is not active', 403);

  try { await auditClerkSignIn(env.DB, outcome, request); } catch (e) { console.error('audit log', e); }

  if (outcome.how === 'created') {
    const first = learner.full_name.split(' ')[0];
    waitUntil((async () => {
      await sendEmail(env, { to: learner.email, subject: `Welcome to SpotCLM Academy, ${first}!`, html: emailTemplates.welcome(learner.full_name) });
      if (outcome.referredBy) {
        const referrer = await env.DB!.prepare('SELECT email FROM academy_users WHERE referral_code = ?').bind(outcome.referredBy).first<{ email: string }>();
        if (referrer?.email) await sendEmail(env, { to: referrer.email, subject: 'New Referral! 🎉', html: emailTemplates.referralNotification(learner.full_name) });
      } else {
        await sendEmail(env, { to: learner.email, subject: 'Earn With SpotCLM Academy! 💰', html: emailTemplates.referralPromotion(learner.full_name, learner.referral_code) });
      }
    })().catch(e => console.error('Failed to send emails', e)));
  }

  const academyToken = await signAcademyToken(learner, env.ACADEMY_JWT_SECRET);
  const response = new Response(JSON.stringify({ success: true, created: outcome.how === 'created', user: learnerJson(learner) }), { status: 200, headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } });
  response.headers.append('Set-Cookie', `academy_token=${academyToken}; HttpOnly; Path=/; SameSite=Strict; Secure; Max-Age=${ACADEMY_TOKEN_TTL_SECONDS}`);
  // Clerk keeps the session now; an old password-login refresh cookie is cleared so it can't outlive a Clerk sign-out.
  response.headers.append('Set-Cookie', 'academy_refresh=; HttpOnly; Path=/api/academy/auth; SameSite=Strict; Secure; Max-Age=0');
  return response;
};
