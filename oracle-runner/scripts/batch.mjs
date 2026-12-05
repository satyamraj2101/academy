// The batch queue for lesson videos. Write many scripts on the free AI chain, let people read and approve them, then build only the approved ones.
//
//   node --env-file=.env scripts/batch.mjs write   --course <id> --lessons 4-16 [--force] [--instruction "..."] [--allow-modal]
//   node --env-file=.env scripts/batch.mjs status  --course <id>
//   node --env-file=.env scripts/batch.mjs pack    --course <id>                     writes batch/<course>/REVIEW.md for the team
//   node --env-file=.env scripts/batch.mjs approve --course <id> --lessons 4,5 --by "Name"
//   node --env-file=.env scripts/batch.mjs unapprove --course <id> --lessons 5       (sends it back; write it again with --force)
//   node --env-file=.env scripts/batch.mjs build   --course <id> [--lessons 4-6] [--again] [--go]     without --go it only shows what would be built and the cost
//
// --course defaults to BATCH_COURSE in the environment. Files live in oracle-runner/batch/<course>/ (L04/script.json, review.json, meta.json, build.json).
// Safety: a batch never starts our own rented GPU model (about $4.50 an hour) unless --allow-modal; it stops cleanly when a free quota is used up
// (run it again later: finished lessons are skipped); and `build` only ever builds lessons a person approved.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { api } from '../src/api.mjs';
import { fetchLesson } from '../src/video/lesson-to-script.mjs';
import { writeChunkedScript } from '../src/stage/write-chunked.mjs';
import { routeFor } from '../src/ai.mjs';
import { parseLessons, batchDir, lessonDir, loadState, saveState, estimateMinutes, flagsOf, approve, buildable, estimateCost, renderPack, SAFE_SCRIPT, SAFE_STRONG, SAFE_JUDGE, COST_PER_VIDEO_USD } from '../src/batch.mjs';

const [cmd, ...rest] = process.argv.slice(2);
const opt = (n, d) => { const i = rest.indexOf(`--${n}`); return i < 0 ? d : (rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[i + 1] : true); };
const course = opt('course', process.env.BATCH_COURSE);
if (!cmd || !course) { console.error(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(0, 14).map(l => l.replace(/^\/\/ ?/, '')).join('\n')); process.exit(2); }

const root = process.cwd(), dir = batchDir(root, course);
const st = await api(`/academy/courses/${encodeURIComponent(course)}/structure`);
const lessons = (Array.isArray(st.structure) ? st.structure : st.structure.modules).flatMap(m => m.lessons || []);
const state = loadState(dir, course, st.course?.title || course);
state.courseTitle = st.course?.title || state.courseTitle || course;
const ids = () => parseLessons(opt('lessons', ''), lessons.length);
const save = () => saveState(dir, state);
const videoIdOf = (l) => { const sec = (l.sections || []).find(s => s.section_type === 'interactive_video'); if (!sec) return ''; try { const c = typeof sec.content === 'string' ? JSON.parse(sec.content) : sec.content; return c?.videoId || ''; } catch { return ''; } };
const avg = (o) => { const v = Object.values(o || {}).filter(Number.isFinite); return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100 : null; };
const writePack = () => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'REVIEW.md'), renderPack(dir, state)); return path.join(dir, 'REVIEW.md'); };

if (cmd === 'write') {
  const list = ids(); if (!list.length) { console.error('say which lessons: --lessons 4-16'); process.exit(2); }
  const env = { ...process.env, AI_MAX_WAIT_MS: process.env.AI_MAX_WAIT_MS || '900000' };
  if (!opt('allow-modal', false)) {
    env.AI_SCRIPT = process.env.AI_SCRIPT || SAFE_SCRIPT; env.AI_SCRIPT_STRONG = process.env.AI_SCRIPT_STRONG || SAFE_STRONG; env.AI_JUDGE = process.env.AI_JUDGE || SAFE_JUDGE;
    for (const role of ['script', 'script_strong', 'judge']) if (routeFor(role, env).some(e => e.provider === 'modal')) { console.error(`The "${role}" route includes our own rented GPU model (modal). A batch will not start it. Remove it from AI_${role.toUpperCase()} or pass --allow-modal.`); process.exit(2); }
  }
  console.log(`Writing lessons ${list.join(', ')} of "${state.courseTitle}" with: ${env.AI_SCRIPT || '(default chain)'}`);
  for (const n of list) {
    const lesson = lessons[n - 1], cur = state.lessons[n];
    if (cur && ['written', 'approved', 'built', 'building'].includes(cur.status) && !opt('force', false)) { console.log(`lesson ${n}: already ${cur.status}, skipped (--force to write it again)`); continue; }
    state.lessons[n] = { ...(cur || {}), n, lessonId: lesson.id, title: lesson.title, status: 'writing', error: '', startedAt: new Date().toISOString() };
    save();
    const t0 = Date.now(), stamp = () => `${String(Math.round((Date.now() - t0) / 1000)).padStart(4)}s`;
    try {
      const ctx = await fetchLesson(course, lesson.id);
      const result = await writeChunkedScript(ctx, { env, instruction: typeof opt('instruction') === 'string' ? opt('instruction') : '', onProgress: (m) => console.log(`  lesson ${n} ${stamp()} ${m}`) });
      const d = lessonDir(dir, n); fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(path.join(d, 'script.json'), JSON.stringify(result.script, null, 2));
      fs.writeFileSync(path.join(d, 'review.json'), JSON.stringify({ plan: result.plan, review: result.review, warnings: result.warnings }, null, 2));
      fs.writeFileSync(path.join(d, 'meta.json'), JSON.stringify({ n, courseId: course, lessonId: lesson.id, title: lesson.title, videoId: videoIdOf(lesson), position: ctx.position }, null, 2));
      try { fs.rmSync(path.join(d, 'build.json')); } catch { /* none */ }
      const minutes = estimateMinutes(result.script), words = result.script.scenes.reduce((a, s) => a + String(s.narration || '').split(/\s+/).filter(Boolean).length, 0);
      state.lessons[n] = { ...state.lessons[n], status: 'written', scriptFile: `L${String(n).padStart(2, '0')}/script.json`, writtenAt: new Date().toISOString(), seconds: Math.round((Date.now() - t0) / 1000), scenes: result.script.scenes.length, words, minutes,
        reviewOverall: avg(result.review?.summary?.avg), writtenBy: Object.entries(result.writers || {}).map(([k, v]) => `${k} x${v}`).join(', '), escalations: result.escalations || 0,
        flags: flagsOf({ script: result.script, review: result.review, warnings: result.warnings, minutes, plan: result.plan }), approvedAt: undefined, approvedBy: undefined };
      console.log(`lesson ${n} written in ${state.lessons[n].seconds}s: ${state.lessons[n].scenes} scenes, about ${minutes} min, review ${state.lessons[n].reviewOverall ?? 'none'}, ${state.lessons[n].flags.filter(f => f.level === 'warn').length} thing(s) to look at`);
    } catch (e) {
      if (e.code === 'AI_EXHAUSTED') {
        state.lessons[n] = { ...state.lessons[n], status: 'waiting', error: e.message, retryAt: e.retryAt }; save(); writePack();
        console.log(`\nA free quota is used up: ${e.message}\nRun the same command again after ${e.retryAt}; finished lessons are skipped.`); break;
      }
      // keep the WHOLE reason and the unfinished draft, so a person can see what the checks objected to
      const fd = lessonDir(dir, n); fs.mkdirSync(fd, { recursive: true });
      fs.writeFileSync(path.join(fd, 'failed.json'), JSON.stringify({ at: new Date().toISOString(), message: String(e.message), draft: e.raw || null }, null, 2));
      state.lessons[n] = { ...state.lessons[n], status: 'failed', error: String(e.message).split('\n')[0].slice(0, 300), problems: String(e.message).split('\n').slice(1).map(x => x.replace(/^- /, '').slice(0, 260)).filter(Boolean).slice(0, 12) };
      console.log(`lesson ${n} FAILED: ${state.lessons[n].error}\n${(state.lessons[n].problems || []).map(x => '    - ' + x).join('\n')}`);
    }
    save(); writePack();
  }
  console.log(`\nReview pack: ${writePack()}`);
} else if (cmd === 'status') {
  const rows = Object.values(state.lessons).sort((a, b) => a.n - b.n);
  if (!rows.length) console.log('nothing written yet');
  for (const l of rows) console.log(`${String(l.n).padStart(2)}  ${l.status.padEnd(9)} ${String(l.minutes ?? '').padStart(4)} min  review ${String(l.reviewOverall ?? '-').padEnd(4)}  ${(l.flags || []).filter(f => f.level === 'warn').length} flag(s)  ${l.title}${l.error ? '  ! ' + l.error.slice(0, 80) : ''}`);
} else if (cmd === 'pack') {
  console.log(writePack());
} else if (cmd === 'approve' || cmd === 'unapprove') {
  const list = ids(); if (!list.length) { console.error('say which lessons: --lessons 4,5'); process.exit(2); }
  if (cmd === 'approve') {
    const by = typeof opt('by') === 'string' ? opt('by') : '';
    if (!by) { console.error('say who approved them: --by "Name" (a person must read the lesson first)'); process.exit(2); }
    const r = approve(state, list, by); save(); writePack();
    console.log(r.done.length ? `approved: ${r.done.join(', ')} (by ${by})` : 'nothing approved'); for (const s of r.skipped) console.log(`  lesson ${s.n}: ${s.why}`);
  } else {
    for (const n of list) if (state.lessons[n]?.status === 'approved') { state.lessons[n].status = 'written'; delete state.lessons[n].approvedAt; delete state.lessons[n].approvedBy; }
    save(); writePack(); console.log(`back to "written": ${list.join(', ')}`);
  }
} else if (cmd === 'build') {
  const requested = ids().length ? ids() : null;
  if (opt('again', false) && requested) for (const n of requested) if (state.lessons[n]?.status === 'built') state.lessons[n].status = 'approved';
  const { ok, refused } = buildable(state, requested);
  for (const r of refused) if (requested) console.log(`lesson ${r.n}: not built (${r.why})`);
  if (!ok.length) { console.log('No approved lessons to build. Read REVIEW.md, then approve with:  approve --lessons <numbers> --by "Name"'); process.exit(0); }
  const cost = estimateCost(ok.length);
  console.log(`Would build ${ok.length} approved lesson${ok.length > 1 ? 's' : ''}: ${ok.join(', ')}\nEstimated Modal credit: about $${cost} (measured $0.54 to $0.69 a video; planning figure $${COST_PER_VIDEO_USD}). Two build at a time, about 8 to 10 minutes each.`);
  if (!opt('go', false)) { console.log('\nThis was a dry run. Add --go to build and spend the credit.'); process.exit(0); }
  for (const n of ok) state.lessons[n].status = 'building'; save();
  const r = spawnSync('python', ['-X', 'utf8', 'cloud/build_batch.py', dir, ...ok.map(String)], { stdio: 'inherit', cwd: root });
  for (const n of ok) {
    let b = null; try { b = JSON.parse(fs.readFileSync(path.join(lessonDir(dir, n), 'build.json'), 'utf8')); } catch { /* the builder did not get to it */ }
    const l = state.lessons[n];
    if (b?.ok) { l.status = 'built'; l.built = { videoId: b.summary?.published?.videoId, videoSeconds: b.summary?.video_seconds, at: b.at, buildSeconds: b.seconds }; l.error = ''; }
    else { l.status = 'failed'; l.error = (b?.error || `the builder stopped (exit ${r.status})`).slice(0, 300); }
  }
  save(); writePack();
  console.log('\n' + ok.map(n => `lesson ${n}: ${state.lessons[n].status}${state.lessons[n].error ? ' - ' + state.lessons[n].error : ''}`).join('\n'));
} else { console.error(`unknown command "${cmd}"`); process.exit(2); }
process.exit(0);
