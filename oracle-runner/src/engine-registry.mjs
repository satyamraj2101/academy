// What the team decided in the AI engine console: which accounts are switched off, and any daily cap below the provider's own limit.
// The worker asks the Academy for this about every five minutes and obeys it. It never blocks work: if the Academy cannot be reached the
// last answer (or none) is used, so a network problem cannot stop lessons being written.
const TTL_MS = 5 * 60_000;
let state = { at: 0, accounts: new Map() };

export const resetRegistry = () => { state = { at: 0, accounts: new Map() }; };

/** Replaces what is known. `list` is [{ provider, slot, enabled, cap }]. */
export function setRegistry(list, now = Date.now()) {
  state = { at: now, accounts: new Map((Array.isArray(list) ? list : []).map(a => [`${a.provider}#${a.slot}`, { enabled: a.enabled !== false, cap: Number(a.cap) > 0 ? Number(a.cap) : 0 }])) };
}

const rule = (entry) => state.accounts.get(`${entry.provider}#${entry.account.n}`);

/** True when the console has switched this account off. An account the console does not know is on. */
export const isOff = (entry) => rule(entry)?.enabled === false;
/** The daily call cap set for this account, or 0 for none. */
export const capFor = (entry) => rule(entry)?.cap || 0;

export async function refreshRegistry(env = process.env, fetcher = fetch) {
  if (env.AI_REGISTRY === 'off' || !env.ACADEMY_ADMIN_BASE_URL || !env.ACADEMY_SERVICE_API_KEY) return;
  if (Date.now() - state.at < TTL_MS) return;
  state.at = Date.now();                      // do not ask again while this try is running or after it fails
  try {
    const headers = { Authorization: `Bearer ${env.ACADEMY_SERVICE_API_KEY}` };
    if (env.CF_ACCESS_CLIENT_ID && env.CF_ACCESS_CLIENT_SECRET) { headers['CF-Access-Client-Id'] = env.CF_ACCESS_CLIENT_ID; headers['CF-Access-Client-Secret'] = env.CF_ACCESS_CLIENT_SECRET; }
    const res = await fetcher(`${env.ACADEMY_ADMIN_BASE_URL.replace(/\/$/, '')}/academy/ai-engine?registry=1`, { headers, signal: AbortSignal.timeout(5000) });
    if (res.ok) setRegistry((await res.json())?.accounts);
  } catch { /* keep what is known */ }
}
