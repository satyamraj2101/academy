// A fixed, repeatable benchmark for script-writing providers. Every candidate gets EXACTLY the same prompts (one lesson, a fixed plan that
// covers every scene kind, each scene asked REPEATS times) and is scored with the SAME checks and the SAME feedback loop the real writer uses
// (a scene that fails a check is sent back with the exact problems, up to TRIES times), so results can be compared.
//   node --env-file=.env scripts/provider-bench.mjs --course <courseId> --lesson 2 --route "gemini:gemini-3.5-flash-lite" [--repeats 2] [--tries 3] [--out bench-out] [--record]
//   node --env-file=.env scripts/provider-bench.mjs --compare [--out bench-out]        prints every saved result side by side
//   --record  writes the verdict to config/provider-verdicts.json, which the resource orchestrator reads (src/catalog.mjs)
// The gates were written BEFORE any candidate was scored. They are not changed to let a candidate pass; a change needs a written reason and
// every candidate is scored again. (2026-11-29: the first-try-only gate was replaced by "passes within 3 tries" and "calls per scene", because the
// real writer sends a failing scene back with the exact problems; the first-try rate is still reported.)
import fs from 'node:fs';
import path from 'node:path';
import { api } from '../src/api.mjs';
import { fetchLesson, lessonSource } from '../src/video/lesson-to-script.mjs';
import { planPrompt, planProblems, scenePrompt, quizPrompt, buildScene, sceneProblems } from '../src/stage/write-chunked.mjs';
import { complete, quotaSnapshot, resetAiState } from '../src/ai.mjs';

export const GATES = {
  jsonValid: { min: 0.95, label: 'replies that are valid JSON' },
  passWithinTries: { min: 0.90, label: 'scenes that pass every check within 3 tries' },
  callsPerScene: { max: 2.0, label: 'average calls needed per scene' },
  p50Seconds: { max: 45, label: 'median seconds per call' },
  lessonUsd: { max: 0.25, label: 'estimated cost of one lesson at list price' },
  planOk: { label: 'the lesson plan call returns a valid plan' },
};
const SCENES_PER_LESSON = 14;

// One fixed plan that covers every kind of scene (the topics follow lesson 2, "One contract's life in five minutes").
export const BENCH_SPECS = [
  { kind: 'hook', topic: 'Welcome, and what the contract lifecycle is', facts: '(see the lesson text)', mood: 'warm' },
  { kind: 'define', topic: 'Contract lifecycle: the whole journey of one contract', facts: '(see the lesson text)', mood: 'curious' },
  { kind: 'steps', topic: 'The stages of the journey in order, from the first request to renewal', facts: '(see the lesson text)', mood: 'excited' },
  { kind: 'anatomy', topic: 'What one contract record holds so the team can find and track it', facts: '(see the lesson text)', mood: 'calm' },
  { kind: 'timeline', topic: 'The journey over time: work before signing and work after signing', facts: '(see the lesson text)', mood: 'curious' },
  { kind: 'story', topic: 'Why most trouble starts before signing', facts: '(see the lesson text)', mood: 'worried' },
  { kind: 'quiz', topic: 'Which stage comes right after the draft', facts: '(see the lesson text)', mood: 'curious' },
  { kind: 'bridge', topic: 'Encouragement: you can already follow a contract from start to end', facts: '', mood: 'delighted' },
  { kind: 'recap', topic: 'What to remember from this lesson', facts: '(see the lesson text)', mood: 'warm' },
];

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const outDir = opt('out', 'bench-out');

const kindOf = (p) => /only \d+ words/.test(p) ? 'too short' : /longer than \d+ characters/.test(p) ? 'text too long for its box' : /misspelled|cut off/.test(p) ? 'spelling' : /Soomy says|nothing on that scene|appear on the screen|never talks|never says|never names|counts up to|card row|card shows|the card defines|the timeline shows/.test(p) ? 'screen does not match narration' : /sales or promotion/.test(p) ? 'sales wording' : /needs a|needs lily|quiz needs/.test(p) ? 'wrong or missing card' : 'other';
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0; };
const sumSnap = (env) => Object.values(quotaSnapshot(env)).reduce((t, v) => ({ in: t.in + v.tokensIn, out: t.out + v.tokensOut, usd: t.usd + v.listPriceUsd }), { in: 0, out: 0, usd: 0 });

export function scoreCard(r) {
  const scenes = r.scenes, attempts = scenes.flatMap(s => s.attempts);
  const m = {
    jsonValid: attempts.length ? attempts.filter(a => a.json).length / attempts.length : 0,
    passWithinTries: scenes.length ? scenes.filter(s => s.passedAt).length / scenes.length : 0,
    callsPerScene: scenes.length ? attempts.length / scenes.length : 99,
    p50Seconds: median(attempts.filter(a => a.ok).map(a => a.seconds)),
    lessonUsd: scenes.length ? (attempts.reduce((t, a) => t + a.usd, 0) / scenes.length) * SCENES_PER_LESSON : 99,
    planOk: !!r.plan?.ok,
  };
  const info = { firstPass: scenes.length ? scenes.filter(s => s.passedAt === 1).length / scenes.length : 0 };
  const g = {
    jsonValid: m.jsonValid >= GATES.jsonValid.min, passWithinTries: m.passWithinTries >= GATES.passWithinTries.min, callsPerScene: m.callsPerScene <= GATES.callsPerScene.max,
    p50Seconds: m.p50Seconds <= GATES.p50Seconds.max, lessonUsd: m.lessonUsd <= GATES.lessonUsd.max, planOk: m.planOk,
  };
  const byKind = {}; for (const s of scenes) for (const p of s.attempts[0]?.problems || []) byKind[kindOf(p)] = (byKind[kindOf(p)] || 0) + 1;
  const failures = {}; for (const a of attempts.filter(a => !a.json)) { const k = String(a.error || 'no JSON').replace(/[0-9a-f]{8,}/g, '').slice(0, 70); failures[k] = (failures[k] || 0) + 1; }
  // a run cut short because the provider's quota ran out says nothing about its quality: it is inconclusive, not a failure
  const inconclusive = attempts.some(a => a.exhausted);
  return { m, info, g, pass: !inconclusive && Object.values(g).every(Boolean), inconclusive, byKind, failures };
}

async function compare() {
  const files = fs.existsSync(outDir) ? fs.readdirSync(outDir).filter(f => f.endsWith('.bench.json')) : [];
  if (!files.length) { console.log(`no results in ${outDir}`); return; }
  console.log('candidate'.padEnd(40) + 'JSON  1st-try  in-3  calls/scn  p50 s  $/lesson  verdict');
  for (const f of files) {
    const r = JSON.parse(fs.readFileSync(path.join(outDir, f), 'utf8')), s = scoreCard(r), m = s.m, mark = (k) => (s.g[k] ? ' ' : '!');
    console.log(`${r.route.padEnd(40)}${(m.jsonValid * 100).toFixed(0).padStart(3)}%${mark('jsonValid')} ${(s.info.firstPass * 100).toFixed(0).padStart(5)}%  ${(m.passWithinTries * 100).toFixed(0).padStart(3)}%${mark('passWithinTries')} ${m.callsPerScene.toFixed(2).padStart(8)}${mark('callsPerScene')} ${m.p50Seconds.toFixed(0).padStart(5)}${mark('p50Seconds')} ${m.lessonUsd.toFixed(3).padStart(8)}${mark('lessonUsd')}  ${s.inconclusive ? 'INCONCLUSIVE (quota ran out)' : s.pass ? 'PASSES ALL GATES' : 'fails: ' + Object.entries(s.g).filter(([, v]) => !v).map(([k]) => k).join(', ')}`);
  }
  console.log('\n(! marks a failed gate. Gates: ' + Object.entries(GATES).map(([k, v]) => `${k} ${v.min !== undefined ? '>= ' + v.min : v.max !== undefined ? '<= ' + v.max : ''}`).join('; ') + ')');
}

async function run() {
  const course = opt('course'), n = Number(opt('lesson', 0)), route = opt('route'), repeats = Number(opt('repeats', 2)), tries = Number(opt('tries', 3));
  if (!course || !n || !route) { console.error('usage: provider-bench.mjs --course <id> --lesson N --route "provider:model" [--repeats 2] [--tries 3] [--out dir] [--record]   |   --compare'); process.exit(2); }
  const st = await api(`/academy/courses/${encodeURIComponent(course)}/structure`);
  const all = (Array.isArray(st.structure) ? st.structure : st.structure.modules).flatMap(m => m.lessons || []);
  const ctx = await fetchLesson(course, all[n - 1].id);
  const source = lessonSource(ctx.lesson);
  const strongRoute = opt('strong', ''), env = { ...process.env, AI_SCRIPT: route, AI_SCRIPT_STRONG: strongRoute || '', AI_MAX_WAIT_MS: '2400000', AI_SHARED_QUOTA: 'off' };
  if (opt('limits')) env.AI_LIMITS = opt('limits');
  resetAiState();
  const t0 = Date.now(), stamp = () => `${String(Math.round((Date.now() - t0) / 1000)).padStart(5)}s`;
  const realError = console.error; let gatewayNotes = 0;
  console.error = (...a) => { const s = a.join(' '); if (s.startsWith('[ai]')) { gatewayNotes++; console.log(`${stamp()}  ${s.slice(0, 170)}`); } else realError(...a); };
  console.log(`Benchmark: ${route} on lesson ${n} "${ctx.lesson.title}", ${BENCH_SPECS.length} scene kinds x ${repeats}, up to ${tries} tries each`);

  const result = { route, lesson: n, title: ctx.lesson.title, startedAt: new Date().toISOString(), repeats, tries, plan: null, scenes: [], tokens: null, drafts: [] };
  { // the plan call
    try {
      const r = await complete('script', planPrompt({ course: ctx.course, module: ctx.module, lesson: ctx.lesson, source, position: ctx.position, instruction: '', feedback: '' }), { json: true, env, maxOut: 4000 });
      const p = JSON.parse(r.text), bad = planProblems(p); result.plan = { ok: !bad.length, problems: bad, scenes: p.scenes?.length || 0 };
    } catch (e) { result.plan = { ok: false, problems: [String(e.message).slice(0, 120)], scenes: 0 }; }
    console.log(`${stamp()}  plan: ${result.plan.ok ? 'valid' : 'NOT valid ' + result.plan.problems.join('; ').slice(0, 100)}`);
  }
  const plan = { title: ctx.lesson.title, scenes: BENCH_SPECS };
  for (let rep = 1; rep <= repeats; rep++) {
    for (let i = 0; i < BENCH_SPECS.length; i++) {
      const spec = BENCH_SPECS[i], num = i + 1, rec = { kind: spec.kind, rep, attempts: [], passedAt: null };
      let feedback = '', draft = null;
      for (let attempt = 1; attempt <= tries && !rec.passedAt; attempt++) {
        const before = sumSnap(env), t = Date.now(), a = { ok: false, json: false, seconds: 0, usd: 0, problems: [] };
        try {
          const prompt = spec.kind === 'quiz' ? quizPrompt({ spec, n: num, total: BENCH_SPECS.length, plan, source, feedback }) : scenePrompt({ spec, n: num, total: BENCH_SPECS.length, plan, prevText: i ? `the previous scene was about: ${BENCH_SPECS[i - 1].topic}` : '', source, feedback, position: ctx.position });
          const r = await complete(strongRoute && attempt >= 3 ? 'script_strong' : 'script', prompt, { json: true, env, maxOut: spec.kind === 'quiz' ? 1500 : 4000 });
          a.ok = true; a.model = `${r.provider}:${r.model}`;
          const raw = JSON.parse(r.text); a.json = true;
          draft = buildScene(raw, spec, num);
          a.problems = await sceneProblems(draft, spec, { env, sourceText: source.text, shortenCuts: false });
          if (!a.problems.length) rec.passedAt = attempt; else feedback = a.problems.map(p => `- ${p}`).join('\n');
        } catch (e) { a.error = e.message; a.exhausted = e.code === 'AI_EXHAUSTED'; feedback = `- the reply could not be used: ${String(e.message).slice(0, 120)}`; if (a.exhausted) { rec.attempts.push(a); break; } }
        a.seconds = Math.round((Date.now() - t) / 100) / 10; const after = sumSnap(env); a.usd = after.usd - before.usd; a.tokIn = after.in - before.in; a.tokOut = after.out - before.out;
        rec.attempts.push(a);
      }
      result.drafts.push({ rep, kind: spec.kind, scene: draft, firstProblems: rec.attempts[0]?.problems || [] });
      result.scenes.push(rec);
      const last = rec.attempts[rec.attempts.length - 1], secs = rec.attempts.reduce((x, a) => x + a.seconds, 0).toFixed(1);
      console.log(`${stamp()}  #${rep}.${num} ${spec.kind.padEnd(8)} ${rec.passedAt ? `passes on try ${rec.passedAt}` : 'DID NOT PASS: ' + (last.json ? kindOf(last.problems[0] || '') : String(last.error).slice(0, 80))}  (${rec.attempts.length} call${rec.attempts.length > 1 ? 's' : ''}, ${secs}s)`);
    }
  }
  const total = sumSnap(env); result.tokens = { in: total.in, out: total.out, listUsd: Math.round(total.usd * 10000) / 10000 }; result.gatewayNotes = gatewayNotes; result.seconds = Math.round((Date.now() - t0) / 1000);
  console.error = realError;
  fs.mkdirSync(outDir, { recursive: true });
  const tag = `${route.replace(/[^a-z0-9]+/gi, '_')}${strongRoute ? '_plus_' + strongRoute.replace(/[^a-z0-9]+/gi, '_') : ''}-lesson${n}`;
  fs.writeFileSync(path.join(outDir, `${tag}.bench.json`), JSON.stringify(result, null, 2));
  const s = scoreCard(result);
  if (s.inconclusive) console.log('INCONCLUSIVE: the provider\'s quota ran out during the run, so no verdict is recorded. Run it again when the quota is back.');
  if (opt('record', false) && !s.inconclusive) {
    const file = path.join('config', 'provider-verdicts.json'); fs.mkdirSync('config', { recursive: true });
    const all = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
    all[route] = { passes: s.pass, date: new Date().toISOString().slice(0, 10), lesson: n, ...Object.fromEntries(Object.entries(s.m).map(([k, v]) => [k, typeof v === 'number' ? Math.round(v * 1000) / 1000 : v])), firstPass: Math.round(s.info.firstPass * 1000) / 1000, failedGates: Object.entries(s.g).filter(([, v]) => !v).map(([k]) => k) };
    fs.writeFileSync(file, JSON.stringify(all, null, 2)); console.log(`verdict recorded in ${file}`);
  }
  console.log('\n===== SCORECARD =====');
  console.log(JSON.stringify({ route, passesAllGates: s.pass, metrics: s.m, firstTryPass: s.info.firstPass, gates: s.g, problemTypesOnFirstTry: s.byKind, providerFailures: s.failures, tokens: result.tokens, minutes: Math.round(result.seconds / 6) / 10 }, null, 2));
}

(opt('compare', false) ? compare() : run()).then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); });
