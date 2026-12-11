// The sign-in step: Cloudflare Access for SaaS acts as an OpenID Connect provider, the same login (and the same allowed people) as the admin panel.
// This file builds the redirect, trades the code for an identity token, and checks the token. It never sees a password.
import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { Env } from './env';

const b64url = (bytes: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const randomToken = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));
export const s256 = async (verifier: string) => b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));

/** Where Access sends the person back to. */
export const callbackUrl = (request: Request) => new URL('/callback', request.url).toString();

export function authorizeUrl(env: Env, redirectUri: string, state: string, challenge: string, nonce: string): string {
  const u = new URL(env.ACCESS_AUTHORIZATION_URL);
  u.search = new URLSearchParams({ response_type: 'code', client_id: env.ACCESS_CLIENT_ID, redirect_uri: redirectUri, scope: 'openid email profile', state, nonce, code_challenge: challenge, code_challenge_method: 'S256' }).toString();
  return u.toString();
}

export async function exchangeCode(env: Env, code: string, redirectUri: string, verifier: string): Promise<string> {
  const res = await fetch(env.ACCESS_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: `Basic ${btoa(`${env.ACCESS_CLIENT_ID}:${env.ACCESS_CLIENT_SECRET}`)}` },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier }).toString(),
  });
  if (!res.ok) throw new Error(`The login service refused the code (${res.status}).`);
  const data = await res.json() as { id_token?: string };
  if (!data.id_token) throw new Error('The login service sent no identity.');
  return data.id_token;
}

/** The person the identity token is about, once its signature, audience, issuer and nonce check out. */
export async function identityFrom(env: Env, idToken: string, nonce: string): Promise<{ email: string; name?: string }> {
  const issuer = env.ACCESS_AUTHORIZATION_URL.replace(/\/authorization\/?$/, '');
  const { payload } = await jwtVerify(idToken, createRemoteJWKSet(new URL(env.ACCESS_JWKS_URL)), { issuer, audience: env.ACCESS_CLIENT_ID });
  if (payload.nonce !== nonce) throw new Error('The login answer does not belong to this sign-in.');
  const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : '';
  if (!email) throw new Error('The login service did not say who you are.');
  return { email, name: typeof payload.name === 'string' ? payload.name : undefined };
}
