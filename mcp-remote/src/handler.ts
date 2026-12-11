// Everything that is not the connector itself: the sign-in pages, the download links and a plain front page.
import { AuthorizationError, CimdFetchError, authorizationErrorRedirect } from '@cloudflare/workers-oauth-provider';
import { authorizeUrl, callbackUrl, exchangeCode, identityFrom, randomToken, s256 } from './access';
import { consentPage, messagePage } from './consent';
import { academyFor } from './mcp';
import type { Env } from './env';

/** May this person build courses? They must be an active admin with the academy permission, the same rule the admin panel applies. */
export async function mayBuildCourses(env: Env, email: string): Promise<boolean> {
  try {
    const me = await academyFor(env, email).get<{ admin?: { role?: string; permissions?: string[] } }>('/me');
    const a = me.admin;
    return !!a && (a.role === 'superadmin' || (a.permissions || []).includes('academy'));
  } catch { return false; }
}

async function ask(request: Request, env: Env): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  const authRequest = await oauth.parseAuthRequest(request);
  const details = await oauth.describeConsent(authRequest);
  const consent = await oauth.beginConsent(authRequest);
  consent.headers.set('Content-Type', 'text/html; charset=utf-8');
  return new Response(consentPage(details, consent.handle), { headers: consent.headers });
}

async function answer(request: Request, env: Env): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  const form = await request.formData();
  const handle = String(form.get('handle') || '');
  if (form.get('decision') !== 'approve') {
    const denied = await oauth.denyConsent(request, handle);
    return new Response(null, { status: 302, headers: denied.headers });
  }
  const approved = await oauth.approveConsent(request, handle);
  const verifier = randomToken(48), nonce = randomToken(16);
  const { state, headers } = await oauth.beginUpstream(approved.request, { data: { verifier, nonce }, headers: approved.headers });
  headers.set('Location', authorizeUrl(env, callbackUrl(request), state, await s256(verifier), nonce));
  return new Response(null, { status: 302, headers });
}

async function callback(request: Request, env: Env): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  const { request: original, data, headers } = await oauth.finishUpstream<{ verifier: string; nonce: string }>(request);
  const url = new URL(request.url);
  if (url.searchParams.get('error') || !url.searchParams.get('code')) {
    headers.set('Location', authorizationErrorRedirect(original, 'access_denied'));
    return new Response(null, { status: 302, headers });
  }
  const idToken = await exchangeCode(env, url.searchParams.get('code')!, callbackUrl(request), data.verifier);
  const who = await identityFrom(env, idToken, data.nonce);
  if (!(await mayBuildCourses(env, who.email))) {
    headers.set('Content-Type', 'text/html; charset=utf-8');
    const page = messagePage('No access to courses', `${who.email} is not an admin with the academy permission. Ask a superadmin to add you in the admin panel, then connect again.`, 403);
    return new Response(page.body, { status: 403, headers });
  }
  const { redirectTo } = await oauth.completeAuthorization({ request: original, userId: who.email, metadata: { label: who.email }, scope: original.scope, props: { email: who.email, name: who.name } });
  headers.set('Location', redirectTo);
  return new Response(null, { status: 302, headers });
}

async function download(token: string, env: Env): Promise<Response> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return new Response('Not found', { status: 404 });
  const { value, metadata } = await env.OAUTH_KV.getWithMetadata<{ name: string; type: string }>(`file:${token}`, 'arrayBuffer');
  if (!value) return new Response('This link has expired.', { status: 404 });
  return new Response(value, { headers: { 'Content-Type': metadata?.type || 'application/octet-stream', 'Content-Disposition': `attachment; filename="${(metadata?.name || 'file').replace(/[^\w.\- ]/g, '_')}"`, 'Cache-Control': 'private, no-store' } });
}

export const handler: ExportedHandler<Env> = {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname === '/authorize') return request.method === 'POST' ? await answer(request, env) : await ask(request, env);
      if (url.pathname === '/callback') return await callback(request, env);
      if (url.pathname.startsWith('/files/')) return await download(url.pathname.slice('/files/'.length), env);
      if (url.pathname === '/') return new Response(`SpotCLM Academy connector.\nAdd ${url.origin}/mcp as a custom connector in Claude (Settings > Connectors).\n`, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      return new Response('Not found', { status: 404 });
    } catch (e) {
      if (e instanceof AuthorizationError && e.redirectTo) return Response.redirect(e.redirectTo, 302);
      if (e instanceof AuthorizationError) return messagePage('Cannot continue', e.description || 'This sign-in link is not valid any more. Start again from Claude.');
      if (e instanceof CimdFetchError) return messagePage('Cannot continue', 'This app could not be verified.');
      console.error('connector error:', (e as Error).message);
      return messagePage('Something went wrong', (e as Error).message.slice(0, 200), 500);
    }
  },
};
