// The study-aids job (`lesson_study_aids`): for each lesson of a course (or one lesson) the AI writes, AHEAD OF TIME and as DRAFTS,
//   - an explanation for every multiple-choice quiz question of the lesson (from the question, the right answer and the lesson text),
//   - a three-point recap and two recall questions for the lesson,
//   - a two-step hint for every checkpoint of an interactive video that does not give the answer away.
// Nothing here reaches a student: the drafts are stored through the admin API, an author reviews, edits and approves them in the studio, and only
// approved rows are ever served (functions/api/academy/_studyAids.ts). Text only, free model chain (role `study_aids`), no paid model, no render.
// The AI is never asked for certificate or grading text; there is no such kind.
import { api } from './api.mjs';
import { complete, stripFences } from './ai.mjs';
import { lessonSource } from './video/lesson-to-script.mjs';

export const STUDY_AIDS_JOB = 'lesson_study_aids';
const MAX_EXPLAIN_BATCH = 12;      // questions per model call
const SAVE_CHUNK = 100;

// ---- the same checks the server makes on save (functions/api/academy/_studyAids.ts); a copy so the runner stays free of the site's code. A test keeps them in step.
const clean = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const norm = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export function hintLeaks(hint, answerText) {
  const h = norm(hint), a = norm(answerText || '');
  if (/\b(the )?(correct |right )?answer is\b/.test(h) || /\boption [a-f]\b/.test(h) || /\bchoose [a-f]\b/.test(h)) return true;
  return a.length >= 4 && h.includes(a);
}
const refersToLetter = (t) => /\b(option|choice|answer)\s+[a-f]\b/i.test(t) || /^\s*[a-f][).:]\s/i.test(t);

/** The lesson's headings and the text under each, so a citation can be checked against what the lesson really contains. */
export function sectionsOf(text) {
  const out = [];
  let cur = { title: '', body: [] };
  for (const line of String(text || '').split('\n')) {
    const m = /^#{1,4}\s+(.*\S)\s*$/.exec(line);
    if (m) { if (cur.title || cur.body.join('').trim()) out.push(cur); cur = { title: m[1].trim(), body: [] }; } else cur.body.push(line);
  }
  if (cur.title || cur.body.join('').trim()) out.push(cur);
  return out.map(s => ({ title: s.title, text: s.body.join('\n').trim() }));
}
const findSection = (secs, name) => { const n = norm(name || ''); return n ? secs.find(s => norm(s.title) === n) || null : null; };
const excerptOf = (secs, name, text) => { const s = findSection(secs, name); return (s ? `Section "${s.title}":\n${s.text}` : `Lesson start:\n${text}`).slice(0, 1200); };

const asJson = (t) => JSON.parse(stripFences(String(t)));
/** The default model call: the free chain of role `study_aids`, JSON back. */
export async function generate(prompt) {
  const { text, provider, model } = await complete('study_aids', prompt, { json: true });
  return { json: asJson(text), model: [provider, model].filter(Boolean).join(':') };
}

const RULES = `Rules: use ONLY what the LESSON TEXT says. Do not add facts, numbers, laws, prices or product features it does not contain. Plain, friendly language for a working professional. Never mention that you are an AI. Never refer to options by letter (the order of options changes). Do not write anything about grades, scores, pass marks or certificates.`;

function explainPrompt(lessonTitle, text, questions) {
  return `You are writing the "Why?" explanation shown to a student AFTER they answered a quiz question in the lesson "${lessonTitle}".
For each question write 2-3 sentences: why the right answer is right, and the usual misunderstanding behind the wrong ones. Name the lesson section the explanation comes from ("section": the exact heading from the lesson, or "" if no heading fits).
${RULES}
Return ONLY JSON: {"items":[{"id":"<question id>","text":"...","section":"..."}]}

QUESTIONS:
${JSON.stringify(questions.map(q => ({ id: q.id, question: q.question, options: q.options, right_answer: q.answerText })))}

LESSON TEXT:
${text}`;
}

function recapPrompt(lessonTitle, text) {
  return `You are writing the end-of-lesson recap for "${lessonTitle}".
Write exactly three key points (one sentence each) and exactly two quick recall questions that check different points. Each recall question has 3 or 4 options, exactly one right ("answer" is its 0-based index), and a one-sentence "why". The recall questions are practice, not a test.
${RULES}
Return ONLY JSON: {"points":["...","...","..."],"recall":[{"question":"...","options":["..."],"answer":0,"why":"..."},{"question":"...","options":["..."],"answer":1,"why":"..."}]}

LESSON TEXT:
${text}`;
}

function hintPrompt(lessonTitle, text, cps) {
  return `You are Indoo, a patient tutor. A student is stuck on a checkpoint question while watching the video of the lesson "${lessonTitle}". Write a two-step hint for each checkpoint.
Step 1: a nudge about what to think about or which idea of the lesson applies (no more than two short sentences). Step 2: a narrower nudge that points at the key idea without saying it. NEITHER step may state the answer, quote the right option, or say which option it is. Do not say "the answer is".
${RULES}
Return ONLY JSON: {"items":[{"id":"<checkpoint id>","steps":["step 1","step 2"]}]}

CHECKPOINTS:
${JSON.stringify(cps.map(c => ({ id: c.id, question: c.question, options: c.options, right_answer: c.answerText })))}

LESSON TEXT:
${text}`;
}

const parseOptions = (o) => { try { const a = typeof o === 'string' ? JSON.parse(o) : o; return Array.isArray(a) ? a.map(String) : []; } catch { return []; } };

/** Multiple-choice questions of the quizzes placed in a lesson. Short-answer and multi-select questions get no explanation (the right answer is not one option). */
export async function questionsOfLesson(lesson, A) {
  const out = [];
  for (const s of lesson.sections || []) {
    if (s.section_type !== 'quiz') continue;
    let quizId = '';
    try { quizId = JSON.parse(s.content || '{}').quizId || ''; } catch { /* not a quiz block */ }
    if (!quizId) continue;
    const r = await A(`/academy/quizzes?id=${encodeURIComponent(quizId)}`);
    for (const q of r?.questions || []) {
      if (q.question_type && !['mcq', 'true_false'].includes(q.question_type)) continue;
      const options = parseOptions(q.options);
      if (!q.question_text || !q.correct_answer || !options.includes(q.correct_answer)) continue;
      out.push({ id: q.id, question: String(q.question_text), options, answerText: String(q.correct_answer) });
    }
  }
  return out;
}

/** The checkpoints of the lesson's interactive videos. */
export function checkpointsOfLesson(lesson) {
  const out = [];
  for (const s of lesson.sections || []) {
    if (s.section_type !== 'interactive_video') continue;
    let c; try { c = JSON.parse(s.content || '{}'); } catch { continue; }
    for (const cp of c.checkpoints || []) {
      const options = Array.isArray(cp.options) ? cp.options.map(String) : [];
      if (!cp.sceneId || !cp.question || !options[cp.answer]) continue;
      out.push({ id: `${c.videoId || 'v'}:${cp.sceneId}`.slice(0, 120), sceneId: String(cp.sceneId), question: String(cp.question), options, answerText: options[cp.answer] });
    }
  }
  return out;
}

/** Writes one lesson's drafts. Returns the items to store (already checked) and a count of what was dropped, and why. */
export async function draftsForLesson({ course, lesson, existing, redo, gen, A }) {
  const src = lessonSource(lesson);
  const text = src.text;
  const items = [], dropped = [];
  const have = (kind, ref) => !redo && existing.has(`${lesson.id}|${kind}|${ref}`);
  const base = { courseId: course.id, lessonId: lesson.id, sourceHash: src.hash };
  const secs = sectionsOf(text);
  let model = '';
  if (text.length < 200) return { items, dropped: [{ lesson: lesson.title, why: 'the lesson has too little text to write from' }], model };

  // 1. explanations for the quiz questions
  const qs = (await questionsOfLesson(lesson, A)).filter(q => !have('explanation', q.id));
  for (let i = 0; i < qs.length; i += MAX_EXPLAIN_BATCH) {
    const batch = qs.slice(i, i + MAX_EXPLAIN_BATCH);
    const { json, model: m } = await gen(explainPrompt(lesson.title, text, batch)); model = m || model;
    for (const it of Array.isArray(json?.items) ? json.items : []) {
      const q = batch.find(x => x.id === it?.id); const t = clean(it?.text, 600);
      if (!q || t.length < 20) continue;
      if (refersToLetter(t)) { dropped.push({ lesson: lesson.title, why: 'an explanation named an option by letter', ref: q.id }); continue; }
      const section = findSection(secs, it.section)?.title || '';
      items.push({ ...base, kind: 'explanation', refId: q.id, body: { text: t, ...(section ? { section } : {}) }, answerText: q.answerText, sourceExcerpt: `Question: ${q.question}\nRight answer: ${q.answerText}\n${excerptOf(secs, section, text)}`, model });
    }
  }

  // 2. the recap and the two recall questions (one call)
  if (!have('recap', '') || !have('recall', '1') || !have('recall', '2')) {
    const { json, model: m } = await gen(recapPrompt(lesson.title, text)); model = m || model;
    const points = (Array.isArray(json?.points) ? json.points : []).map(p => clean(p, 220)).filter(Boolean);
    if (!have('recap', '')) {
      if (points.length === 3) items.push({ ...base, kind: 'recap', refId: '', body: { points }, sourceExcerpt: text.slice(0, 1200), model });
      else dropped.push({ lesson: lesson.title, why: `the recap had ${points.length} points, not three` });
    }
    const recall = Array.isArray(json?.recall) ? json.recall.slice(0, 2) : [];
    recall.forEach((r, i) => {
      const ref = String(i + 1);
      if (have('recall', ref)) return;
      const options = (Array.isArray(r?.options) ? r.options : []).map(o => clean(o, 140)).filter(Boolean);
      const a = Number(r?.answer);
      if (!clean(r?.question, 240) || options.length < 2 || options.length > 4 || !Number.isInteger(a) || a < 0 || a >= options.length || refersToLetter(r.why || '')) { dropped.push({ lesson: lesson.title, why: `recall question ${ref} was not usable` }); return; }
      items.push({ ...base, kind: 'recall', refId: ref, body: { question: clean(r.question, 240), options, answer: a, why: clean(r.why, 240) }, answerText: options[a], sourceExcerpt: text.slice(0, 1200), model });
    });
  }

  // 3. hints for the video checkpoints
  const cps = checkpointsOfLesson(lesson).filter(c => !have('hint', c.sceneId));
  if (cps.length) {
    const { json, model: m } = await gen(hintPrompt(lesson.title, text, cps)); model = m || model;
    for (const it of Array.isArray(json?.items) ? json.items : []) {
      const cp = cps.find(x => x.id === it?.id);
      const steps = (Array.isArray(it?.steps) ? it.steps : []).map(s => clean(s, 280)).filter(Boolean);
      if (!cp || steps.length !== 2) continue;
      if (steps.some(s => hintLeaks(s, cp.answerText) || refersToLetter(s))) { dropped.push({ lesson: lesson.title, why: 'a hint gave the answer away', ref: cp.sceneId }); continue; }
      items.push({ ...base, kind: 'hint', refId: cp.sceneId, body: { steps }, answerText: cp.answerText, sourceExcerpt: `Checkpoint: ${cp.question}\nRight answer (never shown to students): ${cp.answerText}\n${text.slice(0, 700)}`, model });
    }
  }
  return { items, dropped, model };
}

/**
 * The job. `deps` is for tests: `api` replaces the admin API, `gen` replaces the model (it is given the prompt and returns { json, model }).
 * When the free AI limit runs out part-way the error (code AI_EXHAUSTED) is thrown after what was written so far is saved, so a later run carries on with the rest.
 */
export async function runStudyAidsJob(job, report, deps = {}) {
  const A = deps.api || api, gen = deps.gen || generate;
  const { courseId, lessonId, redo } = job.payload || {};
  if (!courseId) throw new Error('The job needs a course.');
  report.setStep?.('Reading the course');
  const r = await A(`/academy/courses/${encodeURIComponent(courseId)}/structure`);
  const course = { id: courseId, title: r?.course?.title || courseId };
  const lessons = (r?.structure || []).flatMap(m => m.lessons || []).filter(l => !lessonId || l.id === lessonId);
  if (!lessons.length) throw new Error(lessonId ? 'That lesson is not in the course.' : 'The course has no lessons.');
  const prior = await A(`/academy/study-aids?courseId=${encodeURIComponent(courseId)}`).catch(() => ({ items: [] }));
  const existing = new Set((prior?.items || []).map(i => `${i.lesson_id}|${i.kind}|${i.ref_id}`));
  report.set?.({ total: lessons.length, done: 0 });

  const totals = { lessons: 0, saved: 0, skipped: 0, dropped: [] };
  let pending = null;
  for (const lesson of lessons) {
    report.setStep?.(`Writing study aids: ${lesson.title}`);
    let made;
    try { made = await draftsForLesson({ course, lesson, existing, redo: !!redo, gen, A }); } catch (e) { if (e?.code === 'AI_EXHAUSTED') { pending = e; break; } throw e; }
    for (let i = 0; i < made.items.length; i += SAVE_CHUNK) {
      const res = await A('/academy/study-aids', { method: 'POST', body: { action: 'save', items: made.items.slice(i, i + SAVE_CHUNK).map(x => ({ ...x, jobId: job.id })) } });
      totals.saved += res?.saved || 0; totals.skipped += res?.skipped || 0;
    }
    totals.dropped.push(...made.dropped);
    totals.lessons++;
    report.set?.({ done: totals.lessons });
  }
  if (pending) { pending.message = `${pending.message} (${totals.lessons} of ${lessons.length} lessons written first)`; throw pending; }
  return { courseId, ...totals, dropped: totals.dropped.slice(0, 30), note: 'Saved as drafts. Nothing reaches students until an author approves it in the study aids review.' };
}
