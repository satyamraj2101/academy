// Trying a key before it is kept: one cheap request that lists the provider's models. It uses no quota and writes nothing.
// The answer is "works", "refused" (the provider said the key is wrong), or "could not tell" (the provider did not answer, or has no such check).
// Whatever the provider says is cleaned of the key values before it is shown, so an echoed key can never reach the screen.
import type { Provider } from './_aiEngine';

export interface KeyTest { ok: boolean | null; ms: number; message: string }

const BASE: Record<string, string> = {
  gemini: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1',
  groq: 'https://api.groq.com/openai/v1/models',
  mistral: 'https://api.mistral.ai/v1/models',
  meta: 'https://api.meta.ai/v1/models',
  deepinfra: 'https://api.deepinfra.com/v1/openai/models',
  nvidia: 'https://integrate.api.nvidia.com/v1/models',
};

/** The request that checks a key, or null when the provider has no such check (a model server of our own). */
export function testRequest(provider: Provider, values: Record<string, string>): { url: string; headers: Record<string, string> } | null {
  if (provider === 'gemini') return { url: BASE.gemini, headers: { 'x-goog-api-key': values[Object.keys(values).find(k => k.startsWith('GEMINI_API_KEY'))!] } };
  if (provider === 'cloudflare') {
    const id = values[Object.keys(values).find(k => k.startsWith('CF_ACCOUNT_ID'))!], token = values[Object.keys(values).find(k => k.startsWith('CF_API_TOKEN'))!];
    if (!/^[a-f0-9]{32}$/i.test(id || '')) return null;
    return { url: `https://api.cloudflare.com/client/v4/accounts/${id}/ai/models/search?per_page=1`, headers: { Authorization: `Bearer ${token}` } };
  }
  if (provider === 'modal') return null;
  const name = Object.keys(values).find(k => /KEY$/.test(k) || /KEY_\d$/.test(k));
  return BASE[provider] && name ? { url: BASE[provider], headers: { Authorization: `Bearer ${values[name]}` } } : null;
}

const scrub = (s: string, values: Record<string, string>) => Object.values(values).filter(v => v.length >= 6).reduce((t, v) => t.split(v).join('***'), s).slice(0, 200);

export async function testKey(provider: Provider, values: Record<string, string>, fetcher: typeof fetch = fetch): Promise<KeyTest> {
  const req = testRequest(provider, values);
  if (!req) return { ok: null, ms: 0, message: provider === 'modal' ? 'Not tested here. The worker tries it on the next check.' : 'Could not be tested here.' };
  const t = Date.now();
  try {
    const res = await fetcher(req.url, { headers: req.headers, signal: AbortSignal.timeout(15_000) });
    const ms = Date.now() - t;
    if (res.ok) return { ok: true, ms, message: 'The provider accepted the key.' };
    if (res.status === 429) return { ok: true, ms, message: 'The provider says it is rate limited right now, which means the key is accepted.' };
    let detail = ''; try { const j: any = await res.json(); detail = String(j?.error?.message || j?.errors?.[0]?.message || j?.message || ''); } catch { /* no body */ }
    if (res.status === 401 || res.status === 403 || res.status === 400) return { ok: false, ms, message: `The provider refused the key (${res.status})${detail ? `: ${scrub(detail, values)}` : '.'}` };
    if (res.status === 404 || res.status === 405) return { ok: null, ms, message: 'The provider has no way to check a key without using it. It will be tried on the next check.' };
    return { ok: null, ms, message: `The provider answered ${res.status}. Try again in a minute.` };
  } catch (e: any) {
    return { ok: null, ms: Date.now() - t, message: e?.name === 'TimeoutError' ? 'The provider did not answer in 15 seconds. Try again in a minute.' : 'The provider could not be reached.' };
  }
}
