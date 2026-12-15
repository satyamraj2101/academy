// Replays the reviewer or the planner on the test lessons (bench/lessons, made by bench/collect.mjs) and says what a setting does to speed, calls and agreement.
//
//   node --env-file=<keys> bench/run.mjs judge --model gemini:gemini-3.5-flash-lite --thinking default,low,minimal [--lessons 01,02] [--label name]
//   node --env-file=<keys> bench/run.mjs plan  --model gemini:gemini-3.1-flash-lite --tries 3 [--lessons 01,02]
//   node --env-file=<keys> bench/run.mjs scene --model gemini:gemini-3.6-flash --thinking default,low --lessons 01,04 --per 3
//   node --env-file=<keys> bench/run.mjs panel --single groq:openai/gpt-oss-120b --panel groq:openai/gpt-oss-120b,gemini:gemini-3.5-flash-lite,cloudflare:@cf/meta/llama-3.3-70b-instruct-fp8-fast --runs 2 --lessons 01,04,06
//
// judge: each lesson's saved scenes are scored by the model once per thinking setting. The FIRST setting is the baseline; every other one is compared to it,
//        scene by scene: do they agree on which scenes need a rewrite (score 3 or less), and how far apart are the scores? A faster setting that still agrees
//        with the slow one has lost nothing the reviewer was using.
// plan:  the planner is asked for a plan `tries` times per lesson; the plans are checked with the old rules (3 objectives, no repair) and the current ones.
// scene: the writer a scene is escalated to (role script_strong) writes `per` real scenes of each lesson, once per thinking setting, from the saved plan with no
//        feedback; each scene gets the same checks as in a real script. Shows how long a call takes and how often the scene passes at each setting.
// panel: the scenes are scored `runs` times by ONE reviewer and `runs` times by a PANEL (two judges of different families, a third on disagreement). Two runs of the same
//        thing show how stable it is (a reviewer that disagrees with itself cannot be trusted); the panel and the single reviewer are also compared with each other.
// Only reads the lessons from disk and calls the AI providers named by --model; nothing is written to the studio. Results go to bench/results/<label>.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { reviewScenes, reviewLesson, needsRewrite, panelMembers } from '../src/stage/review.mjs';
import { planPrompt, planProblems, scenePrompt, buildScene, sceneProblems } from '../src/stage/write-chunked.mjs';
import { repairPlan, objectiveFloor } from '../src/stage/plan-fix.mjs';
import { complete } from '../src/ai.mjs';
import { withTelemetry } from '../src/telemetry.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const [mode, ...rest] = process.argv.slice(2);
const opt = (name, def) => { const i = rest.indexOf(`--${name}`); return i >= 0 ? rest[i + 1] : def; };
const model = opt('model', mode === 'plan' ? 'gemini:gemini-3.1-flash-lite' : 'gemini:gemini-3.5-flash-lite');
const settings = String(opt('thinking', 'default')).split(',');
const only = opt('lessons', '') ? String(opt('lessons')).split(',') : null;
const tries = Number(opt('tries', 3));
const label = opt('label', `${mode}-${model.replace(/[^a-z0-9.]+/gi, '_')}-${Date.now().toString(36)}`);

const lessons = fs.readdirSync(path.join(here, 'lessons')).filter(f => f.endsWith('.json')).sort().map(f => JSON.parse(fs.readFileSync(path.join(here, 'lessons', f), 'utf8'))).filter(l => !only || only.includes(l.id));
if (!lessons.length) { console.error('no lessons: run bench/collect.mjs first'); process.exit(2); }
const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
const f1 = (n) => (Number.isFinite(n) ? n.toFixed(1) : '-');
const sceneAvg = (r) => avg(Object.values(r.scores || {}).filter(Number.isFinite));

// "default#2" is the default setting run a second time: two runs of the same setting show how much the scores move by themselves (the noise floor)
const level = (setting) => String(setting).split('#')[0];

async function judgeOnce(lesson, setting) {
  const env = { ...process.env, AI_REGISTRY: 'off', AI_JUDGE: model, AI_THINKING_JUDGE: level(setting), AI_THINKING_JUDGE_SCENES: level(setting), AI_MAX_WAIT_MS: '600000' };
  const t = Date.now();
  try {
    const { result, stats } = await withTelemetry(async () => {
      const rows = await reviewScenes({ lessonTitle: lesson.title, source: { text: lesson.source }, plan: lesson.plan, scenes: lesson.parts, kinds: lesson.kinds, env });
      let les = null;
      try { les = await reviewLesson({ lessonTitle: lesson.title, source: { text: lesson.source }, plan: lesson.plan, scenes: lesson.parts, kinds: lesson.kinds, env }); } catch (e) { les = { failed: String(e.message).slice(0, 80) }; }
      return { rows, les };
    });
    return { ok: true, seconds: (Date.now() - t) / 1000, aiSeconds: stats.aiSeconds, calls: stats.calls, failed: stats.failedCalls, rows: result.rows, les: result.les, scenes: lesson.parts.length };
  } catch (e) { return { ok: false, seconds: (Date.now() - t) / 1000, error: String(e.message).slice(0, 120), scenes: lesson.parts.length }; }
}

async function runJudge() {
  const out = { mode, model, settings, lessons: {} };
  for (const lesson of lessons) {
    out.lessons[lesson.id] = {};
    for (const s of settings) {
      const r = await judgeOnce(lesson, s);
      out.lessons[lesson.id][s] = r;
      console.log(`lesson ${lesson.id} (${lesson.chars} chars, ${lesson.scenes} scenes) ${s.padEnd(8)} ${r.ok ? `${r.aiSeconds.toFixed(1)}s of model time (${r.seconds.toFixed(0)}s wall) ${r.calls} calls, ${r.rows.length}/${r.scenes} scenes scored, ${r.rows.filter(needsRewrite).length} weak` : 'FAILED ' + r.error}`);
    }
  }
  const base = settings[0];
  console.log(`\n${model}  (baseline = ${base})`);
  console.log('setting   | calls | model s/call | full reviews | scenes scored | weak/lesson | agree on weak | score gap | lesson-level agree');
  for (const s of settings) {
    const rs = lessons.map(l => ({ l, r: out.lessons[l.id][s], b: out.lessons[l.id][base] }));
    const good = rs.filter(x => x.r.ok);
    const calls = good.reduce((n, x) => n + x.r.calls, 0), secs = good.reduce((n, x) => n + x.r.aiSeconds, 0);
    const scored = good.reduce((n, x) => n + x.r.rows.length, 0), total = rs.reduce((n, x) => n + x.r.scenes, 0);
    const weak = avg(good.map(x => x.r.rows.filter(needsRewrite).length));
    let same = 0, cmp = 0, gap = [], lessonSame = 0, lessonCmp = 0;
    for (const { r, b } of rs) {
      if (!r.ok || !b.ok) continue;
      for (const row of r.rows) {
        const o = b.rows.find(x => x.n === row.n); if (!o) continue;
        cmp++; if (needsRewrite(row) === needsRewrite(o)) same++;
        gap.push(Math.abs(sceneAvg(row) - sceneAvg(o)));
      }
      if (r.les && b.les && !r.les.failed && !b.les.failed) {
        const sig = (x) => `${(x.coverage || []).filter(c => c && (c.taught === false || c.checked === false)).length > 0}|${(x.repeats || []).length > 0}|${(x.order || []).length > 0}`;
        lessonCmp++; if (sig(r.les) === sig(b.les)) lessonSame++;
      }
    }
    console.log(`${s.padEnd(9)} | ${String(calls).padStart(5)} | ${f1(secs / Math.max(1, calls)).padStart(6)} | ${String(good.length).padStart(2)}/${rs.length}         | ${String(scored).padStart(3)}/${total}        | ${f1(weak).padStart(11)} | ${cmp ? Math.round(100 * same / cmp) + '%' : '-'}`.padEnd(100) + ` | ${f1(avg(gap)).padStart(9)} | ${lessonCmp ? Math.round(100 * lessonSame / lessonCmp) + '%' : '-'}`);
  }
  return out;
}

async function runPlan() {
  const out = { mode, model, tries, lessons: {} };
  let oldOk = 0, newOk = 0, n = 0, calls = 0, secs = 0;
  const env = { ...process.env, AI_REGISTRY: 'off', AI_SCRIPT: model };
  for (const lesson of lessons) {
    const row = out.lessons[lesson.id] = { chars: lesson.chars, old: 0, now: 0, tries: 0, problems: {} };
    for (let i = 0; i < tries; i++) {
      const t = Date.now();
      try {
        const r = await complete('script', planPrompt({ course: { title: 'Course' }, module: { title: 'Module' }, lesson: { title: lesson.title }, source: { text: lesson.source }, position: { first: false }, instruction: '', feedback: '' }), { json: true, env, maxOut: 4000 });
        const p = JSON.parse(r.text);
        const old = planProblems(p), now = planProblems(repairPlan(p).plan, { minObjectives: objectiveFloor(lesson.chars) });
        row.tries++; n++; calls++; secs += (Date.now() - t) / 1000;
        if (!old.length) { row.old++; oldOk++; } if (!now.length) { row.now++; newOk++; }
        for (const x of now) row.problems[x.slice(0, 50)] = (row.problems[x.slice(0, 50)] || 0) + 1;
      } catch (e) { row.problems[`error: ${String(e.message).slice(0, 40)}`] = (row.problems[`error: ${String(e.message).slice(0, 40)}`] || 0) + 1; }
    }
    console.log(`lesson ${lesson.id} (${String(lesson.chars).padStart(5)} chars): first-try plans passing: old rules ${row.old}/${row.tries}, current rules ${row.now}/${row.tries}${Object.keys(row.problems).length ? ' | still failing: ' + Object.entries(row.problems).map(([k, v]) => `${v}x ${k}`).join('; ') : ''}`);
  }
  console.log(`\nALL: old rules ${oldOk}/${n} (${Math.round(100 * oldOk / Math.max(1, n))}%), current rules ${newOk}/${n} (${Math.round(100 * newOk / Math.max(1, n))}%) | ${f1(secs / Math.max(1, calls))} s per plan on ${model}`);
  return out;
}

async function runPanel() {
  const single = opt('single', 'groq:openai/gpt-oss-120b'), panelRoute = opt('panel', ''), runs = Number(opt('runs', 2));
  const base = { ...process.env, AI_REGISTRY: 'off', AI_MAX_WAIT_MS: '600000' };
  const singleEnv = { ...base, AI_JUDGE: single }, panelEnv = { ...base, ...(panelRoute ? { AI_PANEL: panelRoute } : {}) };
  const members = panelMembers(panelEnv, new Map());
  console.log(`single reviewer: ${single}\npanel: ${members.map(m => `${m.label} (${m.family})`).join('  +  ')} (the first two answer, the third on disagreement)\n`);
  const out = { mode, single, panel: members.map(m => m.label), runs, lessons: {} };
  const one = async (lesson, useMembers) => {
    const t = Date.now();
    try {
      const { result, stats } = await withTelemetry(() => reviewScenes({ lessonTitle: lesson.title, source: { text: lesson.source }, plan: lesson.plan, scenes: lesson.parts, kinds: lesson.kinds, env: useMembers ? panelEnv : singleEnv, members: useMembers ? members : null }));
      return { ok: true, rows: result, calls: stats.calls, seconds: stats.aiSeconds, wall: (Date.now() - t) / 1000 };
    } catch (e) { return { ok: false, error: String(e.message).slice(0, 100), calls: 0, seconds: 0 }; }
  };
  for (const lesson of lessons) {
    const rec = out.lessons[lesson.id] = { single: [], panel: [] };
    for (let i = 0; i < runs; i++) { rec.single.push(await one(lesson, false)); rec.panel.push(await one(lesson, true)); }
    console.log(`lesson ${lesson.id} (${lesson.scenes} scenes): single ${rec.single.map(r => r.ok ? `${r.rows.filter(needsRewrite).length} weak/${r.calls}c` : 'FAILED').join(' , ')} | panel ${rec.panel.map(r => r.ok ? `${r.rows.filter(needsRewrite).length} weak/${r.calls}c/${r.rows.filter(x => x.panel?.disagreed).length} split` : 'FAILED ' + r.error).join(' , ')}`);
  }
  // agreement between two sets of rows for the same lesson: same weak decision per scene, and the mean gap between scene averages
  const cmp = (a, b) => { let same = 0, n = 0, gap = 0; for (const r of a) { const o = b.find(x => x.n === r.n); if (!o) continue; n++; if (needsRewrite(r) === needsRewrite(o)) same++; gap += Math.abs(sceneAvg(r) - sceneAvg(o)); } return { same, n, gap }; };
  const tally = (pairs) => { const t = pairs.reduce((a, p) => ({ same: a.same + p.same, n: a.n + p.n, gap: a.gap + p.gap }), { same: 0, n: 0, gap: 0 }); return t.n ? `${Math.round(100 * t.same / t.n)}% agree on weak, scores ${f1(t.gap / t.n)} apart (${t.n} scenes)` : 'no data'; };
  const stable = (kind) => lessons.flatMap(l => { const r = out.lessons[l.id][kind].filter(x => x.ok); return r.length >= 2 ? [cmp(r[0].rows, r[1].rows)] : []; });
  const cross = lessons.flatMap(l => { const a = out.lessons[l.id].single.find(x => x.ok), b = out.lessons[l.id].panel.find(x => x.ok); return a && b ? [cmp(b.rows, a.rows)] : []; });
  const sum = (kind, key) => lessons.reduce((n, l) => n + out.lessons[l.id][kind].reduce((m, r) => m + (r[key] || 0), 0), 0);
  const splits = lessons.reduce((n, l) => n + out.lessons[l.id].panel.reduce((m, r) => m + (r.ok ? r.rows.filter(x => x.panel?.disagreed).length : 0), 0), 0), scenes = lessons.reduce((n, l) => n + out.lessons[l.id].panel.reduce((m, r) => m + (r.ok ? r.rows.length : 0), 0), 0);
  console.log(`\nSTABILITY (run 1 against run 2 of the same thing)\n  single reviewer: ${tally(stable('single'))}\n  panel:           ${tally(stable('panel'))}\nPANEL against SINGLE: ${tally(cross)}\nCALLS: single ${sum('single', 'calls')}, panel ${sum('panel', 'calls')} (${(sum('panel', 'calls') / Math.max(1, sum('single', 'calls'))).toFixed(1)}x) | MODEL TIME: single ${sum('single', 'seconds').toFixed(0)} s, panel ${sum('panel', 'seconds').toFixed(0)} s (the two judges run side by side)\nTHE JUDGES SPLIT on ${splits} of ${scenes} scene scores (${Math.round(100 * splits / Math.max(1, scenes))}%)`);
  return out;
}

async function runScene() {
  const kinds = ['define', 'steps', 'anatomy', 'timeline', 'story'], per = Number(opt('per', 3));
  const out = { mode, model, settings, lessons: {} };
  const tally = Object.fromEntries(settings.map(s => [s, { n: 0, pass: 0, valid: 0, secs: 0, problems: 0 }]));
  for (const lesson of lessons) {
    const idx = lesson.plan.scenes.map((s, i) => (kinds.includes(s.kind) ? i : -1)).filter(i => i >= 0);
    const chosen = idx.filter((_, k) => k % Math.max(1, Math.floor(idx.length / per)) === 0).slice(0, per);
    out.lessons[lesson.id] = [];
    for (const i of chosen) {
      const spec = lesson.plan.scenes[i], n = i + 1, total = lesson.plan.scenes.length;
      const prompt = scenePrompt({ spec, n, total, plan: lesson.plan, prevText: i > 0 && lesson.plan.scenes[i - 1].kind !== 'quiz' ? `the previous scene was about: ${lesson.plan.scenes[i - 1].topic}` : '', source: { text: lesson.source }, feedback: '', position: { first: false } });
      for (const s of settings) {
        const env = { ...process.env, AI_REGISTRY: 'off', AI_SCRIPT_STRONG: model, AI_THINKING_SCRIPT_STRONG: level(s), AI_MAX_WAIT_MS: '600000', AI_TIMEOUT_MS: '300000' };
        const t = Date.now(); let row;
        try {
          const r = await complete('script_strong', prompt, { json: true, env, maxOut: 4000 });
          const secs = (Date.now() - t) / 1000;
          let raw; try { raw = JSON.parse(r.text); } catch { raw = null; }
          if (!raw) row = { n, kind: spec.kind, setting: s, secs, valid: false, problems: ['not JSON'] };
          else { const sc = buildScene(raw, spec, n); const problems = await sceneProblems(sc, spec, { env, sourceText: lesson.source, shortenCuts: false, firstLesson: false, lessonTitle: lesson.title }); row = { n, kind: spec.kind, setting: s, secs, valid: true, problems }; }
        } catch (e) { row = { n, kind: spec.kind, setting: s, secs: (Date.now() - t) / 1000, valid: false, problems: [`error: ${String(e.message).slice(0, 80)}`] }; }
        out.lessons[lesson.id].push(row);
        const ty = tally[s]; ty.n++; ty.secs += row.secs; if (row.valid) { ty.valid++; ty.problems += row.problems.length; if (!row.problems.length) ty.pass++; }
        console.log(`lesson ${lesson.id} scene ${String(n).padStart(2)} ${spec.kind.padEnd(8)} ${s.padEnd(8)} ${row.secs.toFixed(1).padStart(6)}s ${row.valid ? (row.problems.length ? row.problems.length + ' problem(s): ' + String(row.problems[0]).slice(0, 80) : 'passes every check') : 'FAILED ' + row.problems[0]}`);
      }
    }
  }
  console.log(`\n${model}: one try per scene, no feedback`);
  console.log('setting   | scenes | valid JSON | pass every check | avg problems | avg seconds a scene');
  for (const s of settings) { const t = tally[s]; console.log(`${s.padEnd(9)} | ${String(t.n).padStart(6)} | ${String(t.valid).padStart(10)} | ${String(t.pass).padStart(16)} | ${f1(t.valid ? t.problems / t.valid : NaN).padStart(12)} | ${f1(t.n ? t.secs / t.n : NaN).padStart(19)}`); }
  return out;
}

const result = mode === 'judge' ? await runJudge() : mode === 'scene' ? await runScene() : mode === 'plan' ? await runPlan() : mode === 'panel' ? await runPanel() : (console.error('usage: run.mjs judge|plan ...'), process.exit(2));
fs.mkdirSync(path.join(here, 'results'), { recursive: true });
const slim = JSON.parse(JSON.stringify(result, (k, v) => (k === 'rows' ? v.map(r => ({ n: r.n, scores: r.scores, min: r.min })) : k === 'les' ? v && { failed: v.failed, repeats: (v.repeats || []).length, order: (v.order || []).length, gaps: (v.coverage || []).filter(c => c && (c.taught === false || c.checked === false)).length } : v)));
fs.writeFileSync(path.join(here, 'results', `${label}.json`), JSON.stringify(slim, null, 1));
console.log(`saved bench/results/${label}.json`);
