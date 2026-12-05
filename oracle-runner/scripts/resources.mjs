// The resource orchestrator's dashboard in the terminal.
//   node --env-file=.env scripts/resources.mjs               what is connected, its limits, use today, benchmark verdict, whether it has room now
//   node --env-file=.env scripts/resources.mjs --probe       also makes one tiny live call (about 100 tokens) to every connected account (never to Modal: that would start the GPU)
//   node --env-file=.env scripts/resources.mjs --plan        what AI_SCRIPT=auto would use, in order, and why each of the others is left out
//   add --est 9000 for the size of the call to check room for, --json for raw output
import { resourceStatus, plan } from '../src/resources.mjs';

const args = process.argv.slice(2), has = (n) => args.includes(`--${n}`), val = (n, d) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : args[i + 1]; };
const est = Number(val('est', 6000)), probe = has('probe');

if (has('plan')) {
  const p = plan(process.env);
  if (has('json')) { console.log(JSON.stringify(p, null, 2)); process.exit(0); }
  console.log(`Policy: ${p.policy}\nUsed by AI_SCRIPT=auto, in this order:`);
  if (!p.usable.length) console.log('  (nothing yet: no connected resource has a passing benchmark verdict; run scripts/provider-bench.mjs --record, or set AI_ALLOW_UNVERIFIED=1)');
  p.usable.forEach((u, i) => console.log(`  ${i + 1}. ${u.provider}:${u.model}`));
  console.log('Left out:'); p.left.forEach(l => console.log(`  - ${l.provider}:${l.model}  ${l.why}`));
  process.exit(0);
}

const rows = await resourceStatus(process.env, { probe, est });
if (has('json')) { console.log(JSON.stringify(rows, null, 2)); process.exit(0); }
const pct = (x) => x == null ? '-' : `${Math.round(x * 100)}%`;
for (const r of rows) {
  const tag = r.cost === 'free' ? 'FREE' : r.cost === 'paid' ? 'PAID' : 'OWN GPU';
  console.log(`\n${r.provider}:${r.model}   [${tag}${r.trains ? ', may train on content' : ''}${r.oneAccount ? ', one account only' : ''}]`);
  if (!r.connected) { console.log('  not connected (no key)'); }
  else {
    const l = r.limits || {};
    console.log(`  account ${r.account}: ${r.readyNow ? 'has room' : 'NOT ready: ' + (r.blockedBy || 'cooling')}${r.coolingSeconds ? ` (cooling ${r.coolingSeconds}s: ${r.coolingReason})` : ''}`);
    console.log(`  limits (${r.limitsFrom}): ${l.rpm ?? '-'} req/min, ${l.tpm ?? '-'} tokens/min, ${l.rpd ?? '-'} req/day, ${l.concurrency ?? '-'} at once`);
    if (r.remaining) console.log(`  provider says left: ${r.remaining.tokensThisMinute ?? '-'} tokens this minute, ${r.remaining.requestsToday ?? '-'} requests today`);
    console.log(`  used this run: ${r.usedToday} calls, ${r.tokensIn} in / ${r.tokensOut} out tokens, $${r.listUsd} at list price`);
    if (r.probed) console.log(`  live probe: ${r.probed.ok ? `ok in ${r.probed.ms} ms` : `FAILED (${r.probed.status || ''} ${r.probed.error})`}`);
  }
  console.log(`  benchmark: ${r.verdict ? `${r.verdict.passes ? 'PASSES' : 'fails'} (${r.verdict.date}; in 3 tries ${pct(r.verdict.passWithinTries)}, first try ${pct(r.verdict.firstPass)}, ${r.verdict.callsPerScene} calls/scene, ${r.verdict.p50Seconds}s, $${r.verdict.lessonUsd}/lesson${r.verdict.failedGates?.length ? '; failed ' + r.verdict.failedGates.join(', ') : ''})` : 'no verdict yet'}`);
  console.log(`  note: ${r.note}`);
}
process.exit(0);
