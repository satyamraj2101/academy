// The batch queue for lesson videos: write many scripts for free, let people read and approve them, then build ONLY the approved ones on Modal.
//   write  -> batch/<course>/L04/script.json, review.json, meta.json     (the free AI chain; never our rented GPU unless asked)
//   pack   -> batch/<course>/REVIEW.md                                   (what the team reads)
//   approve-> a person marks a lesson approved (the gate: nothing unapproved is ever built)
//   build  -> Modal builds the approved lessons, two at a time, and publishes them
// This file is the logic with no network or process calls, so it can be tested.
import { VOICE_SPEED } from './stage/pace.mjs';
import fs from 'node:fs';
import path from 'node:path';

// The free chain, WITHOUT our own rented GPU (modal:llm, about $4.50 an hour): a batch must never start it by surprise.
export const SAFE_SCRIPT = 'gemini:gemini-3.1-flash-lite,cloudflare:@cf/openai/gpt-oss-120b,groq:openai/gpt-oss-120b,meta:muse-ember-1.0,deepinfra:openai/gpt-oss-120b';
export const SAFE_STRONG = 'groq:openai/gpt-oss-120b,cloudflare:@cf/openai/gpt-oss-120b,meta:muse-ember-1.0,deepinfra:openai/gpt-oss-120b';
export const SAFE_JUDGE = 'cloudflare:@cf/openai/gpt-oss-120b,gemini:gemini-3.5-flash-lite,groq:openai/gpt-oss-120b,meta:muse-ember-1.0,deepinfra:openai/gpt-oss-120b';
export const COST_PER_VIDEO_USD = 0.7;      // measured on Modal's own bill: $0.54 to $0.69 for a 6 to 8 minute video
export const STATUS = ['pending', 'writing', 'written', 'approved', 'building', 'built', 'failed', 'waiting'];

/** "4-6,9" -> [4,5,6,9]; "all" -> 1..total. */
export function parseLessons(spec, total) {
  const s = String(spec ?? '').trim().toLowerCase();
  if (!s) return [];
  if (s === 'all') return Array.from({ length: total }, (_, i) => i + 1);
  const out = new Set();
  for (const part of s.split(',').map(x => x.trim()).filter(Boolean)) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(part);
    if (!m) throw new Error(`"${part}" is not a lesson number or a range like 4-6`);
    const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
    if (a < 1 || b < a) throw new Error(`"${part}" is not a valid range`);
    for (let n = a; n <= b; n++) out.add(n);
  }
  const list = [...out].sort((x, y) => x - y);
  if (total && list.some(n => n > total)) throw new Error(`the course has only ${total} lessons`);
  return list;
}

export const lessonDir = (dir, n) => path.join(dir, `L${String(n).padStart(2, '0')}`);
export const batchDir = (root, courseId) => path.join(root, 'batch', courseId);

export function loadState(dir, courseId = '', courseTitle = '') {
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8')); } catch { return { courseId, courseTitle, lessons: {} }; }
}
export function saveState(dir, st) {
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, 'state.json.tmp');
  fs.writeFileSync(tmp, JSON.stringify(st, null, 2));
  fs.renameSync(tmp, path.join(dir, 'state.json'));      // never leaves a half-written state behind
}

/** A rough video length. Measured on lessons 1 to 3: about half a second of video per spoken word, plus the quiz pauses. */
export function estimateMinutes(script) {
  const scenes = script?.scenes || [];
  const words = scenes.reduce((a, s) => a + String(s.narration || '').split(/\s+/).filter(Boolean).length, 0);
  const pauses = scenes.reduce((a, s) => a + (s.quiz ? 8 : 0) + (Number(s.pause) || 0), 0);
  return Math.round(((words * 0.5 / VOICE_SPEED + pauses + scenes.length * 1.2) / 60) * 10) / 10;       // 0.5 s a word at the base pace; the voice is spoken faster by VOICE_SPEED
}

/** What a person should look at first, from what the writer and the reviewer reported. */
export function flagsOf({ script, review, warnings = [], minutes, plan, blocking = [], readiness = null, minutesRange = null }) {
  const flags = [];
  // problems the writer could not put right: the script is kept so no work is lost, but it cannot be approved until a person rewrites the scene or dismisses the flag
  for (const b of blocking) flags.push({ level: 'block', text: b });
  if (readiness && (readiness.level === 'short' || readiness.level === 'very-short')) flags.push({ level: 'info', text: readiness.message });
  const scenes = script?.scenes || [];
  // the course's own minutes per lesson (from its plan) replace the engine's default idea of a short video
  // Q11: lessons run 4 to 6 minutes; a longer one only with an approved mark in the plan (then minutesRange is that lesson's own range)
  const range = minutesRange || { min: 4, max: 6 }, what = range.longer ? `this lesson's approved length is about ${range.target} minutes` : `lessons run ${range.min} to ${range.max} minutes`;
  if (minutes != null && minutes < range.min) flags.push({ level: 'warn', text: `too short: about ${minutes} minutes, and ${what} (the lesson text may need more detail)` });
  else if (minutes != null && minutes > range.max) flags.push({ level: 'warn', text: `too long: about ${minutes} minutes, and ${what} (trim a scene or split the lesson${range.longer ? '' : ', or ask in the plan for a longer video for an admin to approve'})` });
  if (review?.skipped) flags.push({ level: 'warn', text: `not reviewed by a second model: ${review.skipped}` });
  if (review?.paidReview) flags.push({ level: 'info', text: `reviewed by our own model on Modal (paid GPU time), because the free reviewers were used up for now: ${review.paidReview}` });
  if (review?.sameFamily) flags.push({ level: 'info', text: `reviewed by the same model family as the writer (less independent), because the other reviewers were used up for now: ${review.sameFamily}` });
  if (review?.incomplete) flags.push({ level: 'warn', text: `review incomplete: ${review.incomplete}` });
  const weak = review?.summary?.weak || [];
  if (weak.length) flags.push({ level: 'warn', text: `the reviewer still rates ${weak.length} scene${weak.length > 1 ? 's' : ''} low: ${weak.map(n => `#${n}`).join(', ')}` });
  const cov = (review?.lesson?.coverage || []).filter(c => c && (c.taught === false || c.checked === false));
  if (cov.length) flags.push({ level: 'warn', text: `objective${cov.length > 1 ? 's' : ''} ${cov.map(c => c.objective).join(', ')} not fully taught or checked` });
  for (const r of review?.lesson?.repeats || []) flags.push({ level: 'info', text: `repeats: ${r}` });
  for (const o of review?.lesson?.order || []) flags.push({ level: 'info', text: `order: ${o}` });
  // what the one combined fix could not settle (the review does not loop: whatever is left is listed here for a person)
  for (const o of review?.open || []) if (o.type === 'ahead') flags.push({ level: 'info', text: `order: scene ${o.scenes[0]}: ${o.note}` });
  if (review?.changes?.kept === false && review.changes.note) flags.push({ level: 'warn', text: `the reviewer's fixes were not kept: ${review.changes.note}` });
  if (scenes.filter(s => s.quiz).length < 2) flags.push({ level: 'warn', text: 'fewer than 2 quiz questions' });
  // the writer's own warning list repeats that no review happened: it is already flagged above
  for (const w of warnings) if (/manual look|could not|not reviewed/i.test(w) && !(review?.skipped && /not reviewed/i.test(w)) && !(blocking.length && /manual look/i.test(w))) flags.push({ level: 'warn', text: w.slice(0, 200) });
  if (plan?.objectives?.length && plan.objectives.length < 3) flags.push({ level: 'info', text: 'fewer than 3 learning objectives' });
  return flags;
}

/** Marks lessons approved. Only a written lesson can be approved; the reasons for any refusal are returned. */
export function approve(st, ids, by = '', now = new Date().toISOString()) {
  const done = [], skipped = [];
  for (const n of ids) {
    const l = st.lessons[n];
    if (!l || !l.scriptFile) skipped.push({ n, why: 'it has not been written yet' });
    else if (l.status === 'approved') skipped.push({ n, why: 'already approved' });
    else if (!['written', 'failed', 'built'].includes(l.status)) skipped.push({ n, why: `its status is "${l.status}"` });
    else { l.status = 'approved'; l.approvedAt = now; l.approvedBy = by || l.approvedBy || ''; done.push(n); }
  }
  return { done, skipped };
}

/** The gate: only approved lessons can be built. `ids` (optional) narrows the list; a requested lesson that is not approved is reported, never built. */
export function buildable(st, ids = null) {
  const wanted = ids || Object.keys(st.lessons).map(Number);
  const ok = [], refused = [];
  for (const n of wanted) {
    const l = st.lessons[n];
    if (l?.status === 'approved') ok.push(n);
    else refused.push({ n, why: !l ? 'not written' : l.status === 'built' ? 'already built (use --again to build it again)' : `status is "${l.status}", it must be approved first` });
  }
  return { ok: ok.sort((a, b) => a - b), refused };
}

export const estimateCost = (count) => Math.round(count * COST_PER_VIDEO_USD * 100) / 100;

const strings = (o, out = []) => { if (typeof o === 'string') out.push(o); else if (Array.isArray(o)) o.forEach(v => strings(v, out)); else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) if (!['id', 'icon', 'color', 'x', 'from', 'to'].includes(k)) strings(v, out); return out; };

/** The document the team reads: every lesson, scene by scene, with the reviewer's scores and what to look at. */
export function renderPack(dir, st) {
  const lines = [`# Review pack: ${st.courseTitle || st.courseId}`, '', `Generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC. Read each lesson, then approve it with  \`node --env-file=.env scripts/batch.mjs approve <numbers> --by <your name>\`. Nothing is built until a lesson is approved.`, ''];
  const ns = Object.keys(st.lessons).map(Number).sort((a, b) => a - b);
  lines.push('| Lesson | Title | Status | Minutes | Scenes | Review (1-5) | Flags |', '|---|---|---|---|---|---|---|');
  for (const n of ns) {
    const l = st.lessons[n];
    lines.push(`| ${n} | ${l.title} | ${l.status} | ${l.minutes ?? ''} | ${l.scenes ?? ''} | ${l.reviewOverall ?? ''} | ${(l.flags || []).filter(f => f.level === 'warn').length || ''} |`);
  }
  lines.push('');
  for (const n of ns) {
    const l = st.lessons[n], d = lessonDir(dir, n);
    lines.push(`---`, '', `## Lesson ${n}: ${l.title}`, '', `Status **${l.status}**${l.approvedBy ? ` (approved by ${l.approvedBy})` : ''} · about ${l.minutes ?? '?'} minutes · ${l.scenes ?? '?'} scenes${l.writtenBy ? ` · written by ${l.writtenBy}` : ''}`, '');
    if (l.error) lines.push(`> Problem: ${l.error}`, ...(l.problems || []).map(p => `> - ${p}`), '');
    if (l.flags?.length) { lines.push('**Look at first:**', ...l.flags.map(f => `- ${f.level === 'warn' ? '⚠ ' : ''}${f.text}`), ''); }
    let script = null, rv = null;
    try { script = JSON.parse(fs.readFileSync(path.join(d, 'script.json'), 'utf8')); } catch { /* not written */ }
    try { rv = JSON.parse(fs.readFileSync(path.join(d, 'review.json'), 'utf8')); } catch { /* no review */ }
    if (!script) continue;
    if (rv?.plan?.objectives?.length) lines.push('**Learning objectives**', ...rv.plan.objectives.map((o, i) => `${i + 1}. ${o}`), '');
    const scoreOf = (i) => (rv?.review?.scenes || []).find(r => r.n === i + 1);
    script.scenes.forEach((sc, i) => {
      const r = scoreOf(i), kind = sc.quiz ? 'quiz' : sc.card?.type || 'talk';
      lines.push(`### ${i + 1}. ${kind}${r ? `  (review min ${r.min}/5)` : ''}`);
      if (sc.quiz) lines.push(`**Question:** ${sc.quiz.question}`, ...sc.quiz.options.map((o, k) => `- ${k === sc.quiz.answer ? '**✔** ' : ''}${o}`), `*Why:* ${sc.quiz.explanation}`);
      else {
        lines.push(sc.narration || '');
        const card = sc.card ? strings(sc.card.data).filter(Boolean).slice(0, 14).join(' · ') : '';
        if (card) lines.push('', `*On screen:* ${card}`);
        if (sc.lily?.say) lines.push(`*Lily asks:* ${sc.lily.say}`);
        if (sc.pause >= 3) lines.push(`*(a ${sc.pause}-second pause for the student to answer out loud)*`);
      }
      if (r?.fix && r.min <= 3) lines.push('', `> Reviewer: ${r.fix}`);
      lines.push('');
    });
    if (rv?.review?.lesson?.summary) lines.push(`**Whole-lesson review:** ${rv.review.lesson.summary}`, '');
  }
  return lines.join('\n');
}
