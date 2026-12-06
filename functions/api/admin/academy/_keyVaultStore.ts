// The key vault in the database: reading what is stored (never the ciphertext, for a screen) and opening it (for a worker or the website's own AI helper).
import { openValues, masterKeyProblem, fieldsFor } from './_keyVault';
import type { Provider } from './_aiEngine';

export interface KeyMeta { provider: string; slot: number; last4: string; addedBy: string | null; addedAt: string; replacedAt: string | null; test: { at: string | null; ok: boolean | null; ms: number | null; message: string | null } }

/** What is stored, for the screen: who added each key and when, its last four characters and how the last test went. No value, no ciphertext. */
export async function keyMetas(db: D1Database): Promise<KeyMeta[]> {
  try {
    const { results } = await db.prepare('SELECT provider, slot, last4, added_by, added_at, replaced_at, last_test_at, last_test_ok, last_test_ms, last_test_message FROM academy_ai_keys ORDER BY provider, slot').all();
    return ((results || []) as any[]).map(r => ({ provider: r.provider, slot: r.slot, last4: r.last4 || '', addedBy: r.added_by, addedAt: r.added_at, replacedAt: r.replaced_at, test: { at: r.last_test_at, ok: r.last_test_ok === null || r.last_test_ok === undefined ? null : !!r.last_test_ok, ms: r.last_test_ms, message: r.last_test_message } }));
  } catch { return []; }                      // an older database without the table: nothing is stored
}

export interface OpenKey { provider: Provider; slot: number; values: Record<string, string> }

/** Every stored key, opened. Only for a worker and the website's own helper; a key that cannot be opened (wrong master key, damage) is skipped. */
export async function openAll(db: D1Database, master: unknown, only?: Provider): Promise<OpenKey[]> {
  if (masterKeyProblem(master)) return [];
  try {
    const { results } = await db.prepare(`SELECT provider, slot, ciphertext, iv FROM academy_ai_keys${only ? ' WHERE provider = ?' : ''} ORDER BY slot`).bind(...(only ? [only] : [])).all();
    const out: OpenKey[] = [];
    for (const r of (results || []) as any[]) {
      const values = await openValues(String(master), r.provider, r.slot, { ciphertext: r.ciphertext, iv: r.iv });
      if (values && fieldsFor(r.provider, r.slot).every(f => typeof values[f.env] === 'string')) out.push({ provider: r.provider, slot: r.slot, values });
    }
    return out;
  } catch { return []; }
}

/** The Gemini keys stored here, for the website's own helper (cached for a minute per isolate so a page of calls opens them once). */
let cache: { at: number; keys: string[] } | null = null;
export async function vaultGeminiKeys(db: D1Database, master: unknown): Promise<string[]> {
  if (cache && Date.now() - cache.at < 60_000) return cache.keys;
  const keys = (await openAll(db, master, 'gemini')).map(k => Object.values(k.values)[0]).filter(Boolean);
  cache = { at: Date.now(), keys };
  return keys;
}
export const forgetVaultCache = () => { cache = null; };
