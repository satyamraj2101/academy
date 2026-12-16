// Serves a lesson's media (video, voice, captions) from storage, only for a link signed by the site (see _media.ts).
//   - a learner's link also needs that learner's own login cookie, so a copied link is useless to anyone else;
//   - a free-preview link needs no login but names one file, expires in an hour, and is made only by the preview lesson route;
//   - the answer is never stored by a shared cache, and byte ranges work so the player can seek and resume.
import { jwtVerify } from 'jose';
import { getCookie } from '../auth/middleware';
import { keyFromPath, verifyMedia } from '../_media';

interface Env { ASSETS_BUCKET?: R2Bucket; ACADEMY_JWT_SECRET?: string }

const deny = (status: number, message: string) => new Response(JSON.stringify({ error: message }), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

/** The signed-in learner's id from the login cookie (or a bearer token), without the per-minute counter the data routes use: a video asks for many byte ranges. */
async function learnerId(request: Request, secret: string): Promise<string> {
  const token = getCookie(request, 'academy_token') || (request.headers.get('Authorization')?.startsWith('Bearer ') ? request.headers.get('Authorization')!.slice(7) : '');
  if (!token) return '';
  try { const { payload } = await jwtVerify(token, new TextEncoder().encode(secret)); return typeof payload.sub === 'string' ? payload.sub : ''; } catch { return ''; }
}

export const onRequestHead: PagesFunction<Env> = (ctx) => onRequestGet(ctx);

export const onRequestGet: PagesFunction<Env> = async ({ request, env, params }) => {
  if (!env.ACADEMY_JWT_SECRET) return deny(503, 'Media is not available.');
  if (!env.ASSETS_BUCKET) return deny(503, 'Storage is not configured.');
  const segments = Array.isArray(params.path) ? params.path as string[] : [];
  const key = keyFromPath(segments);
  const url = new URL(request.url);
  const check = await verifyMedia(env.ACADEMY_JWT_SECRET, key, { e: url.searchParams.get('e'), u: url.searchParams.get('u'), s: url.searchParams.get('s') });
  if ('reason' in check) return deny(check.status, check.reason);
  if (check.sub.kind === 'user') {
    const who = await learnerId(request, env.ACADEMY_JWT_SECRET);
    if (!who) return deny(401, 'Sign in to watch this lesson.');
    if (who !== check.sub.id) return deny(403, 'This link belongs to another learner.');
  }

  const wantsRange = /^bytes=/.test(request.headers.get('Range') || '');
  let object: R2ObjectBody | R2Object | null;
  try { object = wantsRange ? await env.ASSETS_BUCKET.get(key, { range: request.headers }) : await env.ASSETS_BUCKET.get(key); } catch { return deny(500, 'The file could not be read.'); }
  if (object === null) return deny(404, 'Not found.');

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('etag', object.httpEtag);
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Cache-Control', 'private, no-store');
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Content-Disposition', 'inline');
  const body = (object as R2ObjectBody).body;
  const range = wantsRange ? (object as R2ObjectBody & { range?: { offset?: number; length?: number; suffix?: number } }).range : undefined;
  if (range) {
    const offset = range.suffix !== undefined ? Math.max(0, object.size - range.suffix) : range.offset ?? 0;
    const length = range.suffix !== undefined ? Math.min(range.suffix, object.size) : range.length ?? object.size - offset;
    headers.set('Content-Range', `bytes ${offset}-${offset + length - 1}/${object.size}`);
    headers.set('Content-Length', String(length));
    return new Response(request.method === 'HEAD' ? null : body, { status: 206, headers });
  }
  headers.set('Content-Length', String(object.size));
  return new Response(request.method === 'HEAD' ? null : body, { headers });
};
