#!/usr/bin/env node
// Reads the Modal workspaces from the Academy site (the AI Engine page's list), for the automatic deploy and the daily version check.
//   node scripts/modal-workspaces.mjs matrix        prints {"include":[{"name":"adiroy12266"}, ...]} (the workspaces that have a Modal token stored; names only)
//   node scripts/modal-workspaces.mjs addresses     prints the workers' addresses, comma separated (every workspace; not secrets)
//   node scripts/modal-workspaces.mjs env <name>    appends MODAL_TOKEN_ID, MODAL_TOKEN_SECRET and MODAL_JOBS_TOKEN to $GITHUB_ENV, and masks them in the log first
// It needs ACADEMY_ADMIN_BASE_URL, ACADEMY_SERVICE_API_KEY, CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET (four repository secrets, set once).
// It never prints a token. The site only answers this to the workers' service key.
import { appendFileSync } from 'node:fs';

const need = ['ACADEMY_ADMIN_BASE_URL', 'ACADEMY_SERVICE_API_KEY'];
const missing = need.filter(k => !process.env[k]);
if (missing.length) { console.error(`Missing ${missing.join(', ')}. Add them once as repository secrets (see oracle-runner/docs/modal-accounts.md).`); process.exit(2); }

async function list() {
  const headers = { Authorization: `Bearer ${process.env.ACADEMY_SERVICE_API_KEY}` };
  if (process.env.CF_ACCESS_CLIENT_ID) { headers['CF-Access-Client-Id'] = process.env.CF_ACCESS_CLIENT_ID; headers['CF-Access-Client-Secret'] = process.env.CF_ACCESS_CLIENT_SECRET || ''; }
  const r = await fetch(`${process.env.ACADEMY_ADMIN_BASE_URL.replace(/\/+$/, '')}/academy/ai-workspaces?deploy=1`, { headers, signal: AbortSignal.timeout(60_000) });
  if (!r.ok) { console.error(`The site answered ${r.status} for the workspace list.`); process.exit(1); }
  const j = await r.json().catch(() => null);
  if (!j || !Array.isArray(j.workspaces)) { console.error('The site did not return a workspace list.'); process.exit(1); }
  return j.workspaces.filter(w => /^[a-z0-9][a-z0-9-]{0,38}$/.test(String(w.name)));
}

const [cmd, arg] = process.argv.slice(2);
const all = await list();
if (cmd === 'matrix') {
  console.log(JSON.stringify({ include: all.filter(w => w.modalTokenId && w.modalTokenSecret).map(w => ({ name: w.name })) }));
} else if (cmd === 'addresses') {
  console.log(all.map(w => w.address).filter(Boolean).join(','));
} else if (cmd === 'env') {
  const w = all.find(x => x.name === arg);
  if (!w || !w.modalTokenId || !w.modalTokenSecret) { console.error(`No Modal token is stored for ${arg}.`); process.exit(1); }
  const vals = { MODAL_TOKEN_ID: w.modalTokenId, MODAL_TOKEN_SECRET: w.modalTokenSecret, MODAL_JOBS_TOKEN: w.jobsToken || '' };
  for (const v of Object.values(vals)) if (v) console.log(`::add-mask::${v}`);
  if (!process.env.GITHUB_ENV) { console.error('GITHUB_ENV is not set; run this inside a workflow.'); process.exit(2); }
  appendFileSync(process.env.GITHUB_ENV, Object.entries(vals).filter(([, v]) => v).map(([k, v]) => `${k}=${v}\n`).join(''));
  console.log(`Loaded the tokens for ${arg}.`);
} else { console.error('Usage: modal-workspaces.mjs matrix | addresses | env <name>'); process.exit(2); }
