// The online connector (mcp-remote/): the endpoint tools are called through, who may connect, how an identity token is checked, and the download links.
import { describe, it, expect, afterEach } from 'vitest';
import { SignJWT, exportJWK, generateKeyPair } from '../../mcp-remote/node_modules/jose/dist/webapi/index.js';
import { mcpHandler } from '../../mcp-remote/src/mcp';
import { handler, mayBuildCourses } from '../../mcp-remote/src/handler';
import { identityFrom, s256, authorizeUrl } from '../../mcp-remote/src/access';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

class FakeKV {
  store = new Map<string, { value: ArrayBuffer | Uint8Array; metadata?: unknown; ttl?: number }>();
  async put(k: string, v: ArrayBuffer | Uint8Array, o?: { expirationTtl?: number; metadata?: unknown }) { this.store.set(k, { value: v, metadata: o?.metadata, ttl: o?.expirationTtl }); }
  async getWithMetadata(k: string) { const e = this.store.get(k); return { value: e ? (e.value instanceof Uint8Array ? e.value.buffer.slice(e.value.byteOffset, e.value.byteOffset + e.value.byteLength) : e.value) : null, metadata: e?.metadata ?? null }; }
}
const env = (kv = new FakeKV()) => ({
  OAUTH_KV: kv, ACADEMY_ADMIN_BASE_URL: 'https://dev.example/api/admin', GATEWAY_SERVICE_KEY: 'sk_gateway', CF_ACCESS_CLIENT_ID: 'id', CF_ACCESS_CLIENT_SECRET: 'secret',
  ACCESS_CLIENT_ID: 'saas-client', ACCESS_CLIENT_SECRET: 'x', ACCESS_AUTHORIZATION_URL: 'https://team.cloudflareaccess.com/cdn-cgi/access/sso/oidc/saas-client/authorization',
  ACCESS_TOKEN_URL: 'https://team.cloudflareaccess.com/cdn-cgi/access/sso/oidc/saas-client/token', ACCESS_JWKS_URL: 'https://team.cloudflareaccess.com/cdn-cgi/access/sso/oidc/saas-client/jwks',
}) as any;

/** Answers calls to the studio site, and remembers what was asked. */
function fakeSite(answers: Record<string, any> = {}) {
  const seen: { url: string; method: string; headers: Record<string, string> }[] = [];
  globalThis.fetch = (async (input: any, init: any) => {
    const url = String(input);
    seen.push({ url, method: init?.method || 'GET', headers: Object.fromEntries(Object.entries(init?.headers || {}).map(([k, v]) => [k.toLowerCase(), String(v)])) });
    for (const [k, v] of Object.entries(answers)) if (url.includes(k)) return new Response(JSON.stringify(v), { status: v?.__status || 200, headers: { 'content-type': 'application/json' } });
    return new Response(JSON.stringify({}), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as any;
  return seen;
}

const rpc = (body: unknown) => new Request('https://connector.example/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify(body) });
const ctx = (email = 'maya@example.com') => ({ props: { email }, waitUntil() {}, passThroughOnException() {} }) as any;

describe('the connector endpoint', () => {
  it('lists every tool', async () => {
    fakeSite();
    const res = await mcpHandler.fetch(rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }), env(), ctx());
    expect(res.status).toBe(200);
    const body: any = await res.json();
    expect(body.result.tools.length).toBeGreaterThanOrEqual(110);
    expect(body.result.tools.some((t: any) => t.name === 'merge_lessons')).toBe(true);
  });

  it('runs a tool as the person who signed in, with the gateway key and the Access token', async () => {
    const seen = fakeSite({ '/academy/courses': { courses: [{ id: 'c1', title: 'Course' }] } });
    const res = await mcpHandler.fetch(rpc({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_courses', arguments: {} } }), env(), ctx('Maya@Example.com'));
    const body: any = await res.json();
    expect(body.result.isError).toBeFalsy();
    expect(body.result.content[0].text).toContain('Course');
    const call = seen.find(s => s.url.includes('/academy/courses'))!;
    expect(call.url.startsWith('https://dev.example/api/admin/academy/courses')).toBe(true);
    expect(call.headers['x-acting-as']).toBe('Maya@Example.com');      // the site lower-cases it before looking the admin up
    expect(call.headers.authorization).toBe('Bearer sk_gateway');
    expect(call.headers['cf-access-client-id']).toBe('id');
  });

  it('keeps one person\'s calls apart from another\'s', async () => {
    const seen = fakeSite();
    await mcpHandler.fetch(rpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_courses', arguments: {} } }), env(), ctx('a@example.com'));
    await mcpHandler.fetch(rpc({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'list_courses', arguments: {} } }), env(), ctx('b@example.com'));
    expect(seen.map(s => s.headers['x-acting-as'])).toEqual(['a@example.com', 'b@example.com']);
  });

  it('refuses a request with no sign-in behind it', async () => {
    const res = await mcpHandler.fetch(rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }), env(), { props: undefined } as any);
    expect(res.status).toBe(401);
  });

  it('turns a destructive call without confirm into a refusal, before the site is touched', async () => {
    const seen = fakeSite();
    const res = await mcpHandler.fetch(rpc({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'delete_quiz', arguments: { quiz_id: 'q1' } } }), env(), ctx());
    const body: any = await res.json();
    expect(body.result?.isError || body.error).toBeTruthy();
    expect(seen.length).toBe(0);
  });

  it('hands out a zip as a link that works, for an hour', async () => {
    const kv = new FakeKV();
    fakeSite();
    globalThis.fetch = (async (input: any) => (String(input).includes('discovery-zip') ? new Response(new Uint8Array([80, 75, 3, 4, 1, 2]), { status: 200, headers: { 'content-type': 'application/zip' } }) : new Response('{}', { headers: { 'content-type': 'application/json' } }))) as any;
    const res = await mcpHandler.fetch(rpc({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'export_plan_zip', arguments: { plan_id: 'p1' } } }), env(kv), ctx());
    const out = JSON.parse(((await res.json()) as any).result.content[0].text);
    expect(out.download_url).toMatch(/^https:\/\/connector\.example\/files\/[\w-]{20,}$/);
    const [key, entry] = [...kv.store.entries()][0];
    expect(key.startsWith('file:')).toBe(true);
    expect(entry.ttl).toBe(3600);
    const dl = await handler.fetch!(new Request(out.download_url) as any, env(kv), {} as any);
    expect(dl.status).toBe(200);
    expect(dl.headers.get('content-type')).toBe('application/zip');
    expect(dl.headers.get('content-disposition')).toContain('attachment');
    expect(new Uint8Array(await dl.arrayBuffer()).length).toBe(6);
  });
});

describe('download links', () => {
  it('say nothing about a link that is wrong or has expired', async () => {
    const e = env();
    expect((await handler.fetch!(new Request('https://connector.example/files/short') as any, e, {} as any)).status).toBe(404);
    expect((await handler.fetch!(new Request('https://connector.example/files/' + 'a'.repeat(32)) as any, e, {} as any)).status).toBe(404);
  });
});

describe('who may connect', () => {
  it('lets an admin with the academy permission in, and a superadmin', async () => {
    fakeSite({ '/me': { admin: { role: 'editor', permissions: ['academy'] } } });
    expect(await mayBuildCourses(env(), 'maya@example.com')).toBe(true);
    fakeSite({ '/me': { admin: { role: 'superadmin', permissions: [] } } });
    expect(await mayBuildCourses(env(), 'root@example.com')).toBe(true);
  });

  it('keeps out an admin without it, someone who is not an admin, and anything that goes wrong', async () => {
    fakeSite({ '/me': { admin: { role: 'viewer', permissions: ['tracking'] } } });
    expect(await mayBuildCourses(env(), 'sam@example.com')).toBe(false);
    fakeSite({ '/me': { error: 'Forbidden', __status: 403 } });
    expect(await mayBuildCourses(env(), 'nobody@example.com')).toBe(false);
    globalThis.fetch = (async () => { throw new Error('network down'); }) as any;
    expect(await mayBuildCourses(env(), 'maya@example.com')).toBe(false);
  });

  it('asks the site who this is as that person, not as the gateway', async () => {
    const seen = fakeSite({ '/me': { admin: { role: 'superadmin' } } });
    await mayBuildCourses(env(), 'maya@example.com');
    expect(seen[0].headers['x-acting-as']).toBe('maya@example.com');
  });
});

describe('the login answer', () => {
  async function sign(claims: Record<string, unknown>, over: { aud?: string; iss?: string } = {}) {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
    globalThis.fetch = (async () => new Response(JSON.stringify({ keys: [jwk] }), { headers: { 'content-type': 'application/json' } })) as any;
    return new SignJWT(claims).setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setIssuer(over.iss ?? 'https://team.cloudflareaccess.com/cdn-cgi/access/sso/oidc/saas-client').setAudience(over.aud ?? 'saas-client').setExpirationTime('5m').sign(privateKey);
  }

  it('names the person when the signature, audience, issuer and nonce all fit', async () => {
    const token = await sign({ email: 'Maya@Example.com', name: 'Maya', nonce: 'n1' });
    expect(await identityFrom(env(), token, 'n1')).toEqual({ email: 'maya@example.com', name: 'Maya' });
  });

  it('refuses a wrong nonce, audience or issuer, or no email', async () => {
    await expect(identityFrom(env(), await sign({ email: 'a@example.com', nonce: 'other' }), 'n1')).rejects.toThrow(/does not belong/);
    await expect(identityFrom(env(), await sign({ email: 'a@example.com', nonce: 'n1' }, { aud: 'someone-else' }), 'n1')).rejects.toThrow();
    await expect(identityFrom(env(), await sign({ email: 'a@example.com', nonce: 'n1' }, { iss: 'https://evil.example' }), 'n1')).rejects.toThrow();
    await expect(identityFrom(env(), await sign({ nonce: 'n1' }), 'n1')).rejects.toThrow(/did not say who you are/);
  });

  it('refuses a token that was signed by someone else\'s key', async () => {
    const stranger = await sign({ email: 'a@example.com', nonce: 'n1' });
    const { publicKey } = await generateKeyPair('RS256');
    const other = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
    globalThis.fetch = (async () => new Response(JSON.stringify({ keys: [other] }), { headers: { 'content-type': 'application/json' } })) as any;
    await expect(identityFrom(env(), stranger, 'n1')).rejects.toThrow();
  });

  it('builds a sign-in address with PKCE and a nonce, and a challenge that matches the verifier', async () => {
    const u = new URL(authorizeUrl(env(), 'https://connector.example/callback', 'st', await s256('verifier'), 'n1'));
    expect(u.origin + u.pathname).toBe('https://team.cloudflareaccess.com/cdn-cgi/access/sso/oidc/saas-client/authorization');
    expect(Object.fromEntries(u.searchParams)).toMatchObject({ response_type: 'code', client_id: 'saas-client', redirect_uri: 'https://connector.example/callback', state: 'st', nonce: 'n1', code_challenge_method: 'S256', scope: 'openid email profile' });
    expect(u.searchParams.get('code_challenge')).toBe('iMnq5o6zALKXGivsnlom_0F5_WYda32GHkxlV7mq7hQ');   // the known S256 of "verifier"
  });
});
