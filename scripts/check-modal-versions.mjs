#!/usr/bin/env node
// Tells whether each Modal worker was deployed from the current state of the worker code (oracle-runner) on main.
// Usage:  node scripts/check-modal-versions.mjs [wake-address ...]     (or set MODAL_WAKE_URLS, comma separated)
// A worker is current when the last commit that changed what goes into the worker image (src, assets, cloud, package.json; not docs or tests) is the one
// it was deployed from or an ancestor of it.
// Exit code 1 when any worker is behind or cannot be reached. Prints no secrets: the version address needs none.
import { execFileSync } from 'node:child_process';

const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim();
const urls = (process.argv.length > 2 ? process.argv.slice(2) : (process.env.MODAL_WAKE_URLS || '').split(','))
  .map(u => u.trim().replace(/\/+$/, '').replace(/\/kick$/, '')).filter(Boolean);
if (!urls.length) { console.error('No worker addresses. Pass them as arguments or set MODAL_WAKE_URLS.'); process.exit(2); }

const ref = process.env.CHECK_REF || 'origin/main';
let want;
const IMAGE = ['oracle-runner/src', 'oracle-runner/assets', 'oracle-runner/cloud', 'oracle-runner/package.json'];
try { want = git('log', '-1', '--format=%H', ref, '--', ...IMAGE); } catch { want = git('log', '-1', '--format=%H', 'HEAD', '--', ...IMAGE); }

const isAncestor = (a, b) => { try { execFileSync('git', ['merge-base', '--is-ancestor', a, b], { stdio: 'ignore' }); return true; } catch { return false; } };

let bad = 0;
const rows = [];
for (const u of urls) {
  let account = '', state = '', sha = '';
  try {
    const r = await fetch(`${u}/version`, { signal: AbortSignal.timeout(60_000) });
    const j = await r.json().catch(() => null);
    if (r.status === 404 && j && j.detail === 'Not Found') { account = new URL(u).hostname.split('.')[0].split('--')[0]; state = 'BEHIND (older build, reports no version)'; throw Object.assign(new Error(''), { handled: true }); }
    if (!r.ok || !j) throw new Error(`HTTP ${r.status}`);
    sha = String(j.sha || ''); account = String(j.account || '');
    if (!sha) state = 'BEHIND (deployed before versions were recorded)';
    else if (sha === want || want.startsWith(sha) || isAncestor(want, sha)) state = 'current';
    else state = 'BEHIND';
  } catch (x) { if (!x.handled) state = `UNREACHABLE (${x.message})`; }
  if (state !== 'current') bad++;
  rows.push({ worker: account || new URL(u).hostname.split('.')[0].split('--')[0], deployed: sha.slice(0, 7) || '-', wanted: want.slice(0, 7), state });
}
console.table(rows);
if (bad) { console.error(`${bad} worker${bad === 1 ? ' is' : 's are'} not current. Redeploy: run the "Deploy video worker to Modal" workflow, or scripts/deploy-modal-all.ps1.`); process.exit(1); }
console.log('Every worker is current.');
