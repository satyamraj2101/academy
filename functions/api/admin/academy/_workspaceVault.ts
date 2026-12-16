// Modal workspaces kept in the database, encrypted like the AI keys: the site's wake token for the workspace (so a job can wake it) and, when given, the Modal token
// used to deploy the worker there. A person adds them on the AI Engine page; nothing is set by hand on the Pages project or in GitHub.
// Never logs a value and never returns one to a browser. Only the deploy list (workers' service key) opens the deploy tokens.
import { masterKeyProblem, openValues, sealValues, normalizeValue } from './_keyVault';
import { MAX_WORKSPACES, baseOf } from './_aiWorkspaces';
import { accountIdOf, kickConfigs } from './_videoEdit';

export const WS_VALUE_NAMES = ['MODAL_JOBS_TOKEN', 'MODAL_TOKEN_ID', 'MODAL_TOKEN_SECRET', 'GITHUB_TOKEN'] as const;
/** The one GitHub token that may start the deploy workflow is kept in this table under a name no workspace can have (workspace names have no underscores). */
export const GITHUB_ROW = '__github__';
export type WsValues = Partial<Record<typeof WS_VALUE_NAMES[number], string>>;
const sealName = (name: string) => `modalws:${name}`;

export interface WorkspaceMeta { name: string; address: string; jobsLast4: string; hasDeployToken: boolean; addedBy: string | null; addedAt: string; replacedAt: string | null }

export async function workspaceMetas(db: D1Database): Promise<WorkspaceMeta[]> {
  try {
    const { results } = await db.prepare('SELECT name, address, jobs_last4, has_deploy_token, added_by, added_at, replaced_at FROM academy_modal_workspaces WHERE name <> ? ORDER BY added_at, name').bind(GITHUB_ROW).all();
    return ((results || []) as any[]).map(r => ({ name: r.name, address: r.address || '', jobsLast4: r.jobs_last4 || '', hasDeployToken: !!r.has_deploy_token, addedBy: r.added_by, addedAt: r.added_at, replacedAt: r.replaced_at }));
  } catch { return []; }                      // a database without the table: nothing stored
}

export interface OpenWorkspace { name: string; address: string; values: WsValues }

/** Every stored workspace, opened. Only for waking workers and for the deploy list; one that cannot be opened (wrong master key, damage) is left out. */
export async function openWorkspaces(db: D1Database, master: unknown): Promise<OpenWorkspace[]> {
  if (masterKeyProblem(master)) return [];
  try {
    const { results } = await db.prepare('SELECT name, address, ciphertext, iv FROM academy_modal_workspaces ORDER BY added_at, name').all();
    const out: OpenWorkspace[] = [];
    for (const r of (results || []) as any[]) {
      const v = await openValues(String(master), sealName(r.name), 1, { ciphertext: r.ciphertext, iv: r.iv });
      if (v) out.push({ name: r.name, address: r.address || '', values: Object.fromEntries(WS_VALUE_NAMES.filter(k => typeof v[k] === 'string' && v[k]).map(k => [k, v[k]])) });
    }
    return out;
  } catch { return []; }
}

export async function saveWorkspace(db: D1Database, master: string, o: { name: string; address: string; values: WsValues; by: string; now: string }): Promise<{ replaced: boolean }> {
  const sealed = await sealValues(master, sealName(o.name), 1, o.values as Record<string, string>);
  const jobs = o.values.MODAL_JOBS_TOKEN || o.values.GITHUB_TOKEN || '';
  const last4 = jobs.length >= 8 ? jobs.slice(-4) : '';
  const had = await db.prepare('SELECT name FROM academy_modal_workspaces WHERE name = ?').bind(o.name).first();
  const deploy = o.values.MODAL_TOKEN_ID && o.values.MODAL_TOKEN_SECRET ? 1 : 0;
  if (had) await db.prepare('UPDATE academy_modal_workspaces SET address = ?, ciphertext = ?, iv = ?, jobs_last4 = ?, has_deploy_token = ?, replaced_at = ? WHERE name = ?').bind(o.address, sealed.ciphertext, sealed.iv, last4, deploy, o.now, o.name).run();
  else await db.prepare('INSERT INTO academy_modal_workspaces (name, address, ciphertext, iv, jobs_last4, has_deploy_token, added_by, added_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(o.name, o.address, sealed.ciphertext, sealed.iv, last4, deploy, o.by, o.now).run();
  forgetWorkspaceCache();
  return { replaced: !!had };
}

/** The stored GitHub token (opened) and its last four characters, or nothing. */
export async function githubToken(db: D1Database, master: unknown): Promise<string> {
  return (await openWorkspaces(db, master)).find(w => w.name === GITHUB_ROW)?.values.GITHUB_TOKEN || '';
}
export async function githubMeta(db: D1Database): Promise<{ configured: boolean; last4: string; by: string | null; at: string | null }> {
  try {
    const r = await db.prepare("SELECT jobs_last4, added_by, added_at, replaced_at FROM academy_modal_workspaces WHERE name = ?").bind(GITHUB_ROW).first() as any;
    return r ? { configured: true, last4: r.jobs_last4 || '', by: r.added_by, at: r.replaced_at || r.added_at } : { configured: false, last4: '', by: null, at: null };
  } catch { return { configured: false, last4: '', by: null, at: null }; }
}

export async function deleteWorkspace(db: D1Database, name: string): Promise<boolean> {
  const r = await db.prepare('DELETE FROM academy_modal_workspaces WHERE name = ?').bind(name).run();
  forgetWorkspaceCache();
  return (r.meta?.changes || 0) > 0;
}

/**
 * The environment with the stored workspaces added as the next numbered wake settings (MODAL_JOBS_URL_n / MODAL_JOBS_TOKEN_n), so every place that wakes
 * workers sees them with no other change. A workspace already set on the Pages project keeps that setting. Cached for 20 seconds per isolate.
 */
let cache: { at: number; list: OpenWorkspace[] } | null = null;
export const forgetWorkspaceCache = () => { cache = null; };
export async function withWorkspaces<E extends Record<string, unknown>>(env: E, db: D1Database | undefined): Promise<E> {
  if (!db || masterKeyProblem(env.KEYVAULT_MASTER_KEY)) return env;
  if (!cache || Date.now() - cache.at > 20_000) cache = { at: Date.now(), list: await openWorkspaces(db, env.KEYVAULT_MASTER_KEY) };
  const out: Record<string, unknown> = { ...env };
  const have = new Set(kickConfigs(env).map(k => accountIdOf(k.url)));
  for (const w of cache.list) {
    const token = w.values.MODAL_JOBS_TOKEN;
    if (w.name === GITHUB_ROW || !token || !w.address || have.has(w.name)) continue;
    for (let n = 1; n <= MAX_WORKSPACES; n++) {
      const sfx = n === 1 ? '' : `_${n}`;
      if (out[`MODAL_JOBS_URL${sfx}`] || out[`MODAL_JOBS_TOKEN${sfx}`]) continue;
      out[`MODAL_JOBS_URL${sfx}`] = `${baseOf(w.address)}/kick`; out[`MODAL_JOBS_TOKEN${sfx}`] = token; have.add(w.name);
      break;
    }
  }
  return out as E;
}

// ---------------------------------------------------------------- what a person typed
export type WsInput = { ok: true; name: string; address: string; values: WsValues } | { ok: false; error: string };

/**
 * Checks the add form. `existing` is what is already stored for this workspace (an empty field keeps it), `fromPages` says the address and wake token are already
 * a site setting (then only the deploy token can be stored here). Errors say what to fix and never repeat a value.
 */
export function validateWorkspaceInput(raw: Record<string, unknown>, existing: OpenWorkspace | null, fromPages: boolean): WsInput {
  const name = typeof raw.name === 'string' ? raw.name.trim().toLowerCase() : '';
  if (!/^[a-z0-9][a-z0-9-]{0,38}$/.test(name)) return { ok: false, error: 'The workspace name is letters, digits and dashes, for example satyamraj620.' };
  const val = (k: string) => normalizeValue(raw[k]);
  const jobs = val('jobsToken'), id = val('modalTokenId'), secret = val('modalTokenSecret');
  for (const [label, v] of [['wake token', jobs], ['Modal token ID', id], ['Modal token secret', secret]] as const) {
    if (v && /\s/.test(v)) return { ok: false, error: `The ${label} has a space or a line break inside it. Paste only the value.` };
    if (v.length > 300) return { ok: false, error: `The ${label} is too long to be real.` };
  }
  if (id && !id.startsWith('ak-')) return { ok: false, error: 'A Modal token ID starts with ak-. Copy it from Modal, Settings, API tokens.' };
  if (secret && !secret.startsWith('as-')) return { ok: false, error: 'A Modal token secret starts with as-. It is shown once when the token is made.' };
  if (!!id !== !!secret && !(existing?.values.MODAL_TOKEN_ID && existing?.values.MODAL_TOKEN_SECRET)) return { ok: false, error: 'Give both the Modal token ID and its secret, or neither.' };

  let address = '';
  const values: WsValues = { ...(existing?.values || {}) };
  if (fromPages) {
    if (jobs) return { ok: false, error: `${name}'s wake address and token are already a site setting. Leave the wake token empty here and add only the Modal token.` };
    if (!id && !secret && !existing) return { ok: false, error: 'Give the Modal token ID and secret to store for this workspace.' };
  } else {
    const a = typeof raw.address === 'string' && raw.address.trim() ? baseOf(raw.address) : existing?.address || '';
    let u: URL | null = null; try { u = new URL(a); } catch { /* not a URL */ }
    if (!u || u.protocol !== 'https:' || !u.hostname.endsWith('.modal.run')) return { ok: false, error: 'The wake address must start with https:// and end in .modal.run, for example https://satyamraj620--academy-video-web.modal.run' };
    if (!u.hostname.split('.')[0].startsWith(`${name}--`)) return { ok: false, error: `The address should start with ${name}-- (the workspace name, then two dashes). Check that the name and the address match.` };
    address = `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
    if (!jobs && !values.MODAL_JOBS_TOKEN) return { ok: false, error: 'The wake token is empty. It is the MODAL_JOBS_TOKEN set in that workspace\'s academy-cloud secret.' };
    if (jobs && jobs.length < 16) return { ok: false, error: 'The wake token is too short to be real (at least 16 characters).' };
    if (jobs) values.MODAL_JOBS_TOKEN = jobs;
  }
  if (id) values.MODAL_TOKEN_ID = id;
  if (secret) values.MODAL_TOKEN_SECRET = secret;
  return { ok: true, name, address, values };
}
