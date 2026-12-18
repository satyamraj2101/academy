// Signed links to a lesson's media (video, voice tracks, captions). A link names one file, says who it is for and until when, and carries an HMAC made with the site's
// secret, so it cannot be changed, cannot be used for another file, and stops working. A learner's link is also tied to that learner's own login cookie (checked by the
// media route), so a copied link is useless to anyone else. A free-preview link is for one anonymous visitor's hour, for that one preview lesson's files only.
// Pure (Web Crypto only), so the rules are unit-tested. Nothing here logs a secret.
const enc = new TextEncoder();

export const MEDIA_PREFIX = '/api/academy/media/';
const ASSET_PREFIX = '/api/assets/';
export const USER_TTL_SECONDS = 4 * 3600;      // a learner's link: long enough for a lesson, tied to their login so sharing it does not work
export const PREVIEW_TTL_SECONDS = 3600;       // an anonymous preview link

/** Files that are lesson media: moving pictures and sound, and their caption files. Pictures, documents and cover art stay on the open asset route. */
export const isMediaKey = (key: string) => /\.(mp4|webm|mov|m4v|mkv|m3u8|ts|mp3|m4a|aac|ogg|wav|vtt|srt)$/i.test(key) || /(^|\/)(videos?|audio|captions?)\//i.test(key);

export type MediaSub = { kind: 'user'; id: string } | { kind: 'preview' };
const subText = (s: MediaSub) => (s.kind === 'user' ? `u:${s.id}` : 'p');

async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(`academy-media-v1:${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
  return Array.from(sig, b => b.toString(16).padStart(2, '0')).join('');
}
const safeEqual = (a: string, b: string) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

/** The path part of a media link for an R2 key: encoded per segment, no query. */
const keyPath = (key: string) => key.split('/').map(encodeURIComponent).join('/');
export const keyFromPath = (segments: string[]) => segments.map(s => { try { return decodeURIComponent(s); } catch { return ''; } }).join('/');

export async function signMedia(secret: string, key: string, sub: MediaSub, ttlSeconds: number, now = Date.now()): Promise<string> {
  const exp = Math.floor(now / 1000) + ttlSeconds;
  const s = await hmac(secret, `${key}|${exp}|${subText(sub)}`);
  return `${MEDIA_PREFIX}${keyPath(key)}?e=${exp}&u=${encodeURIComponent(subText(sub))}&s=${s}`;
}

export type MediaCheck = { ok: true; sub: MediaSub } | { ok: false; status: 400 | 403; reason: string };
/** Checks a link's signature and expiry for the key it names. The caller then checks the cookie for a learner link. */
export async function verifyMedia(secret: string, key: string, q: { e?: string | null; u?: string | null; s?: string | null }, now = Date.now()): Promise<MediaCheck> {
  const exp = Number(q.e), u = q.u || '', s = q.s || '';
  if (!key || key.includes('..') || !Number.isInteger(exp) || !/^[0-9a-f]{64}$/.test(s) || !(u === 'p' || /^u:[\w-]{1,80}$/.test(u))) return { ok: false, status: 400, reason: 'This link is not valid.' };
  if (exp * 1000 < now) return { ok: false, status: 403, reason: 'This link has expired. Open the lesson again.' };
  const want = await hmac(secret, `${key}|${exp}|${u}`);
  if (!safeEqual(want, s)) return { ok: false, status: 403, reason: 'This link is not valid.' };
  return { ok: true, sub: u === 'p' ? { kind: 'preview' } : { kind: 'user', id: u.slice(2) } };
}

/** The asset path (/api/assets/<key>) of a stored address, or null for anything else (an https address, a signed link already). Called only on fields that are media by definition, so the file's extension does not matter. */
export function assetKeyOf(src: unknown): string | null {
  if (typeof src !== 'string' || !src.startsWith(ASSET_PREFIX)) return null;
  const key = decodeURIComponent(src.slice(ASSET_PREFIX.length).split('?')[0]);
  return key && !key.includes('..') ? key : null;
}

/** One stored address, signed when it is a media file on the asset route. */
export async function signAddress(secret: string, src: unknown, sub: MediaSub, ttl: number): Promise<unknown> {
  const key = assetKeyOf(src);
  return key ? signMedia(secret, key, sub, ttl) : src;
}

const FIELDS = ['src', 'srcPlain', 'captionsSrc'] as const;
/** An interactive video block (a JSON string) with every media address signed. The script address is for editors and is removed. Anything that is not such a block is returned unchanged. */
export async function signVideoBlock(secret: string, content: string, sub: MediaSub, ttl: number): Promise<string> {
  let c: any; try { c = JSON.parse(content); } catch { return content; }
  if (!c || typeof c !== 'object') return content;
  for (const f of FIELDS) if (typeof c[f] === 'string') c[f] = await signAddress(secret, c[f], sub, ttl);
  for (const list of ['captionTracks', 'audioTracks'] as const) {
    if (Array.isArray(c[list])) c[list] = await Promise.all(c[list].map(async (t: any) => (t && typeof t === 'object' ? { ...t, src: await signAddress(secret, t.src, sub, ttl) } : t)));
  }
  delete c.scriptSrc;
  return JSON.stringify(c);
}

/** Every media address a lesson response carries, signed: the lesson's own video_url, and the video blocks. `video` blocks (a plain src) are signed too. */
export async function signLesson<T extends { video_url?: unknown }, S extends { section_type: string; content: unknown }>(secret: string, lesson: T, sections: S[], sub: MediaSub, ttl: number): Promise<{ lesson: T; sections: S[] }> {
  const out = await Promise.all(sections.map(async s => {
    if (typeof s.content !== 'string') return s;
    if (s.section_type === 'interactive_video') return { ...s, content: await signVideoBlock(secret, s.content, sub, ttl) };
    if (s.section_type === 'video') {
      try { const c = JSON.parse(s.content); if (c && typeof c === 'object' && typeof c.src === 'string') return { ...s, content: JSON.stringify({ ...c, src: await signAddress(secret, c.src, sub, ttl) }) }; } catch { /* a plain address */ }
      return { ...s, content: String(await signAddress(secret, s.content, sub, ttl)) };
    }
    return s;
  }));
  return { lesson: { ...lesson, video_url: await signAddress(secret, lesson.video_url, sub, ttl) }, sections: out as S[] };
}

/** The files of one lesson a link may name (for the preview route's own sanity check): every media key found in its blocks and video_url. */
export function mediaKeysOf(lesson: { video_url?: unknown }, sections: { section_type: string; content: unknown }[]): string[] {
  const keys = new Set<string>();
  const add = (v: unknown) => { const k = assetKeyOf(v); if (k) keys.add(k); };
  add(lesson.video_url);
  for (const s of sections) {
    if (typeof s.content !== 'string') continue;
    try {
      const c = JSON.parse(s.content);
      if (c && typeof c === 'object') { for (const f of FIELDS) add(c[f]); for (const l of ['captionTracks', 'audioTracks']) if (Array.isArray(c[l])) for (const t of c[l]) add(t?.src); }
    } catch { add(s.content); }
  }
  return [...keys];
}
