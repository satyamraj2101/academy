// Dev sends a built package to prod (P1, P6, P10): the package first, then the files prod does not have yet, each checked by its hash. Prod answers through the
// scoped key that has only the "intake" permission; it cannot approve, publish or read students. Without PROD_INTAKE_URL the package stays built and dev says so.
import { checksumOf, sha256Hex, type CoursePackage } from './_publishPackage';

export interface SendEnv { PROD_INTAKE_URL?: string; PROD_INTAKE_KEY?: string; PROD_INTAKE_CLIENT_ID?: string; PROD_INTAKE_CLIENT_SECRET?: string; ASSETS_BUCKET?: R2Bucket }
export const prodConnected = (env: SendEnv) => !!(env.PROD_INTAKE_URL && env.PROD_INTAKE_KEY);

function headers(env: SendEnv, json = true): Record<string, string> {
  return { ...(json ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${env.PROD_INTAKE_KEY}`, ...(env.PROD_INTAKE_CLIENT_ID ? { 'CF-Access-Client-Id': env.PROD_INTAKE_CLIENT_ID!, 'CF-Access-Client-Secret': env.PROD_INTAKE_CLIENT_SECRET || '' } : {}) };
}
const base = (env: SendEnv) => `${String(env.PROD_INTAKE_URL).replace(/\/$/, '')}/api/admin/academy`;

export type SendResult = { ok: true; remoteId: string; version: number; uploaded: number } | { ok: false; error: string; status?: number };

/** Sends the package, then every file prod says it lacks. A file is read from the dev bucket and checked against the hash in the package before it goes. */
export async function sendToProd(env: SendEnv, pkg: CoursePackage, fetcher: typeof fetch = fetch): Promise<SendResult> {
  if (!prodConnected(env)) return { ok: false, error: 'Prod is not connected: PROD_INTAKE_URL and PROD_INTAKE_KEY are not set on this site.' };
  if (await checksumOf(pkg) !== pkg.checksum) return { ok: false, error: 'The package no longer matches its checksum.' };
  let r: Response;
  try { r = await fetcher(`${base(env)}/publish-intake`, { method: 'POST', headers: headers(env), body: JSON.stringify(pkg) }); } catch (e: any) { return { ok: false, error: `Prod could not be reached: ${String(e?.message || e).slice(0, 120)}` }; }
  const j = await r.json().catch(() => null) as any;
  if (!r.ok) return { ok: false, status: r.status, error: j?.error || `Prod answered ${r.status}.` };
  let uploaded = 0;
  for (const key of (j?.missingMedia || []) as string[]) {
    const want = pkg.media.find(m => m.key === key);
    const obj = env.ASSETS_BUCKET ? await env.ASSETS_BUCKET.get(key) : null;
    if (!obj) return { ok: false, error: `The file "${key}" is not in the dev bucket, so it cannot be sent.` };
    const bytes = await obj.arrayBuffer();
    if (want?.sha256 && await sha256Hex(bytes) !== want.sha256) return { ok: false, error: `The file "${key}" changed since the package was built (its hash differs).` };
    const up = await fetcher(`${base(env)}/publish-intake-media?key=${encodeURIComponent(key)}&packageId=${encodeURIComponent(j.id)}`, { method: 'PUT', headers: { ...headers(env, false), 'Content-Type': (obj as any).httpMetadata?.contentType || 'application/octet-stream', 'X-Sha256': want?.sha256 || '' }, body: bytes });
    if (!up.ok) return { ok: false, error: `Prod refused the file "${key}": ${(await up.json().catch(() => null) as any)?.error || up.status}.` };
    uploaded++;
  }
  return { ok: true, remoteId: j.id, version: j.version, uploaded };
}

/** What prod says about a course: the live version and the state of the versions dev sent, with any rejection notes (P7, P8). */
export async function fetchProdStatus(env: SendEnv, courseId: string, fetcher: typeof fetch = fetch): Promise<{ live: number | null; versions: { version: number; status: string; notes: string | null }[] } | null> {
  if (!prodConnected(env)) return null;
  try {
    const r = await fetcher(`${base(env)}/publish-intake?courseId=${encodeURIComponent(courseId)}`, { headers: headers(env, false) });
    return r.ok ? await r.json() as any : null;
  } catch { return null; }
}
