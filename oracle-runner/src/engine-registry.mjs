// What the team decided in the AI engine console: which accounts are switched off, any daily cap below the provider's own limit, and the
// keys stored there. The worker asks the Academy for this about every five minutes and obeys it. It never blocks work: if the Academy
// cannot be reached the last answer (or none) is used, so a network problem cannot stop lessons being written.
//
// KEYS. A key stored in the console is put into this process's environment under the name the rest of the worker already reads
// (GEMINI_API_KEY_2 ...), so nothing else needs to know where a key came from. It replaces a secret of the same name while it is stored, and
// the original comes back if the stored key is removed. Values are never logged.
const TTL_MS = 5 * 60_000;
let state = { at: 0, accounts: new Map() };
const fromVault = new Map();      // env name -> the value that was there before the vault put its own (undefined if none)

export const resetRegistry = () => { state = { at: 0, accounts: new Map() }; fromVault.clear(); };

/** Replaces what is known. `list` is [{ provider, slot, enabled, cap }]. */
export function setRegistry(list, now = Date.now()) {
  state = { at: now, accounts: new Map((Array.isArray(list) ? list : []).map(a => [`${a.provider}#${a.slot}`, { enabled: a.enabled !== false, cap: Number(a.cap) > 0 ? Number(a.cap) : 0 }])) };
}

const rule = (entry) => state.accounts.get(`${entry.provider}#${entry.account.n}`);

/** True when the console has switched this account off. An account the console does not know is on. */
export const isOff = (entry) => rule(entry)?.enabled === false;
/** The daily call cap set for this account, or 0 for none. */
export const capFor = (entry) => rule(entry)?.cap || 0;
/** The names of the variables whose value came from the console's vault. */
export const vaultNames = () => new Set(fromVault.keys());

const NAME = /^[A-Z][A-Z0-9_]{2,40}$/;

/** Puts the stored keys into `env`, and takes back the ones that are no longer stored. `list` is [{ provider, slot, values: { NAME: value } }]. */
export function applyKeys(list, env = process.env) {
  const now = new Set();
  for (const k of Array.isArray(list) ? list : []) {
    for (const [name, value] of Object.entries(k?.values || {})) {
      if (!NAME.test(name) || typeof value !== 'string' || !value) continue;
      if (!fromVault.has(name)) fromVault.set(name, env[name]);
      env[name] = value; now.add(name);
    }
  }
  for (const [name, before] of [...fromVault]) {
    if (now.has(name)) continue;
    if (before === undefined) delete env[name]; else env[name] = before;
    fromVault.delete(name);
  }
}

export async function refreshRegistry(env = process.env, fetcher = fetch, { force = false } = {}) {
  if (env.AI_REGISTRY === 'off' || !env.ACADEMY_ADMIN_BASE_URL || !env.ACADEMY_SERVICE_API_KEY) return;
  if (!force && Date.now() - state.at < TTL_MS) return;
  state.at = Date.now();                      // do not ask again while this try is running or after it fails
  const headers = { Authorization: `Bearer ${env.ACADEMY_SERVICE_API_KEY}` };
  if (env.CF_ACCESS_CLIENT_ID && env.CF_ACCESS_CLIENT_SECRET) { headers['CF-Access-Client-Id'] = env.CF_ACCESS_CLIENT_ID; headers['CF-Access-Client-Secret'] = env.CF_ACCESS_CLIENT_SECRET; }
  const base = env.ACADEMY_ADMIN_BASE_URL.replace(/\/$/, '');
  try {
    const res = await fetcher(`${base}/academy/ai-engine?registry=1`, { headers, signal: AbortSignal.timeout(5000) });
    if (res.ok) setRegistry((await res.json())?.accounts);
  } catch { /* keep what is known */ }
  try {
    const res = await fetcher(`${base}/academy/ai-engine?keys=1`, { headers, signal: AbortSignal.timeout(8000) });
    if (res.ok) applyKeys((await res.json())?.keys, env);
  } catch { /* keep the keys that are in place */ }
}
