// Tries ONE script-writing provider on a real lesson, with the real writer and all its checks, and reports how it performed.
// Nothing is published and no video is made: the script is only saved to a local folder.
//   node --env-file=.env scripts/provider-test.mjs --course <courseId> --lesson 2 --route "groq:openai/gpt-oss-120b" [--out test-out] [--limits '{"groq":{"tpm":0}}']
//   --route   the provider chain to use for this test (default: groq:openai/gpt-oss-120b)
//   --limits  JSON for AI_LIMITS (for example switch the gateway's own token pacing off, to see what the provider itself does)
//   --reasoning  low | medium | high for gpt-oss models and Meta
// It reports: time, calls, tokens (in / cached / out), the cost at list price, scenes that needed another try, whether the script
// passed every check, and the problems left when it did not.
import fs from 'node:fs';
import path from 'node:path';
import { api } from '../src/api.mjs';
import { fetchLesson } from '../src/video/lesson-to-script.mjs';
import { writeChunkedScript } from '../src/stage/write-chunked.mjs';
import { quotaSnapshot } from '../src/ai.mjs';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const course = opt('course'), n = Number(opt('lesson', 0)), route = opt('route', 'groq:openai/gpt-oss-120b'), outDir = opt('out', 'test-out');
if (!course || !n) { console.error('usage: provider-test.mjs --course <id> --lesson N [--route "provider:model"] [--out dir] [--limits JSON] [--reasoning low|medium|high]'); process.exit(2); }

const st = await api(`/academy/courses/${encodeURIComponent(course)}/structure`);
const all = (Array.isArray(st.structure) ? st.structure : st.structure.modules).flatMap(m => m.lessons || []);
const lesson = all[n - 1];
if (!lesson) { console.error(`lesson ${n} not found`); process.exit(1); }
const ctx = await fetchLesson(course, lesson.id);

const env = { ...process.env, AI_SCRIPT: route, AI_MAX_WAIT_MS: '2400000', AI_SHARED_QUOTA: 'off' };   // patient: a free tier may make the writer wait many minutes
if (opt('limits')) env.AI_LIMITS = opt('limits');
if (opt('reasoning')) { env.GROQ_REASONING = opt('reasoning'); env.META_REASONING = opt('reasoning'); }

const t0 = Date.now(), stamp = () => `${String(Math.round((Date.now() - t0) / 1000)).padStart(5)}s`;
const counts = { tries: 0, fixing: 0, rewriteRounds: 0, gatewayNotes: [] };
const realError = console.error;
console.error = (...a) => { const s = a.join(' '); if (s.startsWith('[ai]')) { counts.gatewayNotes.push(s.slice(0, 200)); console.log(`${stamp()}  ${s.slice(0, 200)}`); } else realError(...a); };

console.log(`Provider test: lesson ${n} "${lesson.title}" with ${route}${env.AI_LIMITS ? ` (limits ${env.AI_LIMITS})` : ''}`);
let result = null, failure = null;
try {
  result = await writeChunkedScript(ctx, { env, onProgress: (m) => { console.log(`${stamp()}  ${m}`); if (/^Fixing scene/.test(m)) counts.fixing++; if (/^Rewriting/.test(m)) counts.rewriteRounds++; } });
} catch (e) { failure = e; }

const snap = quotaSnapshot(env);
const rows = Object.entries(snap).map(([k, v]) => ({ account: k, calls: v.callsToday, tokensIn: v.tokensIn, tokensCached: v.tokensCached, tokensOut: v.tokensOut, listPriceUsd: v.listPriceUsd }));
fs.mkdirSync(outDir, { recursive: true });
const tag = `${route.replace(/[^a-z0-9]+/gi, '_')}-lesson${n}`;
const script = result?.script || failure?.raw || null;
if (script) fs.writeFileSync(path.join(outDir, `${tag}.script.json`), JSON.stringify(script, null, 2));
if (result?.review) fs.writeFileSync(path.join(outDir, `${tag}.review.json`), JSON.stringify({ plan: result.plan, review: result.review }, null, 2));
const scenes = script?.scenes || [];
const words = scenes.reduce((a, s) => a + String(s.narration || '').split(/\s+/).filter(Boolean).length, 0);
const report = {
  route, lesson: n, title: lesson.title, passed: !!result, seconds: Math.round((Date.now() - t0) / 1000),
  scenes: scenes.length, narrationWords: words, scenesNeedingAnotherTry: counts.fixing, rewriteRounds: counts.rewriteRounds,
  warnings: result?.warnings || [], problemsLeft: failure ? String(failure.message).split('\n').slice(0, 12) : [],
  failureCode: failure?.code || null, escalations: result?.escalations ?? null, escalationsSkipped: result?.escalationsSkipped ?? null, objectives: result?.plan?.objectives || null, review: result?.review ? { by: [...new Set([...(result.review.scenes||[]).map(x => x.by), result.review.lesson?.by].filter(Boolean))], rounds: result.review.rounds, rewrittenAfterReview: result.review.rewritten, skipped: result.review.skipped, summary: result.review.summary, lesson: result.review.lesson } : null, usage: rows, gatewayNotes: counts.gatewayNotes.length, finishedAt: new Date().toISOString(),
};
fs.writeFileSync(path.join(outDir, `${tag}.report.json`), JSON.stringify(report, null, 2));
console.error = realError;
console.log('\n===== RESULT =====');
console.log(JSON.stringify(report, null, 2));
process.exit(0);
