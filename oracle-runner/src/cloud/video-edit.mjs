// The steps of an "edit this lesson video with AI" job, each a small command the cloud worker runs in order:
//   claim                                  -> prints {"job": {...}|null}   (takes the next queued video-edit job)
//   script <job.json> <out.json>           -> writes the new script; prints a one-line summary
//   progress <jobId> <step text>           -> shows the step in the admin (also keeps the job's lease alive)
//   finish <jobId> done <result.json>      -> marks the job done
//   finish <jobId> failed <message>        -> marks the job failed with a message an admin can read
// The job payload is { courseId, lessonId, videoId, instruction }. If the video kept its script, the AI changes only what the
// request needs; otherwise it writes a new script from the lesson text and the request.
import { readFileSync, writeFileSync } from 'node:fs';
import { api, claimJob, patchJob } from '../api.mjs';
import { fetchLesson, lessonToScript, lessonSource, finalize, isWelcomeScene, INTRO_SCENE } from '../video/lesson-to-script.mjs';
import { writeStageScript } from '../stage/write-script.mjs';
import { writeChunkedScript } from '../stage/write-chunked.mjs';
import { flagsOf, estimateMinutes } from '../batch.mjs';
import { reviewDraftJob, reviewIsPending, REVIEW_JOB } from './review-draft.mjs';

export const JOB_TYPE = 'lesson_video_edit';
export const SCRIPT_JOB = 'lesson_script_write';
export const RENDER_JOB = 'lesson_video_render';
export const VIDEO_JOBS = [JOB_TYPE, SCRIPT_JOB, RENDER_JOB, 'lesson_script_translate', 'lesson_voice_render', REVIEW_JOB];

/** The interactive-video section of a lesson that holds this video, parsed; or null. */
export function findVideo(lesson, videoId) {
  for (const s of lesson.sections || []) {
    if (s.section_type !== 'interactive_video') continue;
    try { const v = JSON.parse(s.content); if (v?.videoId === videoId) return v; } catch { /* not this one */ }
  }
  return null;
}

/** The welcome scene belongs to the very first lesson of a course. `structure` is the course structure from the Academy. */
export function firstLessonId(structure) {
  for (const m of structure || []) { const l = (m.lessons || [])[0]; if (l) return l.id; }
  return null;
}

/** Plain-language reason for a failed job, for the admin to read. */
export function explain(e) {
  if (e?.code === 'AI_EXHAUSTED') return `The free AI limits are used up for now.${e.retryAt ? ` Try again after ${new Date(e.retryAt).toUTCString()}.` : ' Try again later today.'}`;
  return String(e?.message || e).slice(0, 400);
}

async function fetchBaseScript(video) {
  if (!video?.scriptSrc) return null;
  const url = /^https:/.test(video.scriptSrc) ? video.scriptSrc : `${new URL(process.env.ACADEMY_ADMIN_BASE_URL).origin}${video.scriptSrc}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) return null;
    const s = await res.json();
    return Array.isArray(s?.scenes) && s.scenes.length ? s : null;
  } catch { return null; } // an unreadable saved script is not fatal: write a new one from the lesson
}

/**
 * A script the admin edited by hand: checked with the same rules as an AI script, with the fixed welcome scene kept out of the
 * checks and put back first. Throws a plain-language message when something cannot be rendered.
 */
export function checkEditedScript(edited, found, title) {
  const scenes = Array.isArray(edited?.scenes) ? edited.scenes : [];
  const welcome = isWelcomeScene(scenes[0]);
  const body = welcome ? scenes.slice(1) : scenes;
  const out = finalize({ title: edited.title || title, scenes: body }, lessonSource(found.lesson), found);
  if (!out.script) throw new Error(`The edited scenes cannot be used yet: ${out.problems.join('; ')}`);
  if (welcome) {
    for (const sc of out.script.scenes) if (sc.id === INTRO_SCENE.id) sc.id = 'opening';
    out.script.scenes.unshift({ ...INTRO_SCENE });
    out.script.campus = [...new Set(out.script.scenes.map(s => s.station).filter(Boolean))];
  }
  return { script: out.script, warnings: out.warnings };
}

/** The new engine: the AI writes (or, for a change request, revises) a studio script from the lesson's notes. */
export async function buildStageScript(job, onProgress) {
  const { courseId, lessonId, videoId, instruction, create } = job.payload || {};
  if (!courseId || !lessonId) throw new Error('The job is missing the course or lesson.');
  const found = await fetchLesson(courseId, lessonId);
  let base = null;
  // A request that starts with REWRITE writes the whole script again from the lesson notes instead of revising the saved one.
  const fresh = /^\s*rewrite\b/i.test(String(instruction || ''));
  if (!create && videoId && !fresh) {
    const video = findVideo(found.lesson, videoId);
    const saved = video ? await fetchBaseScript(video) : null;
    if (saved?.engine === 'stage') base = { title: saved.title, unit: saved.unit, scenes: saved.scenes };
  }
  const r = await writeStageScript(found, { instruction: String(instruction || '').trim(), base, onProgress });
  return { script: r.script, info: { title: r.script.title, scenes: r.script.scenes.length, warnings: r.warnings, ai: aiLabel(r.ai), usedSavedScript: !!base, engine: 'stage' } };
}

export async function buildEditedScript(job, onProgress) {
  const { courseId, lessonId, videoId, instruction, script: edited, create } = job.payload || {};
  if (!courseId || !lessonId || (!create && !videoId)) throw new Error('The job is missing the course, lesson or video.');
  const found = await fetchLesson(courseId, lessonId);
  if (create) { // the lesson's first video: written by the AI from the lesson text
    if ((found.lesson.sections || []).some(s => s.section_type === 'interactive_video')) throw new Error('This lesson already has a video. Use "Change video" to redo it.');
    const structure = (await api(`/academy/courses/${encodeURIComponent(courseId)}/structure`)).structure;
    const r = await lessonToScript(found, { intro: firstLessonId(structure) === lessonId, instruction: String(instruction || '').trim(), onProgress });
    return { script: r.script, info: { title: r.script.title, scenes: r.script.scenes.length, warnings: r.warnings, ai: aiLabel(r.ai), usedSavedScript: false, created: true } };
  }
  const video = findVideo(found.lesson, videoId);
  if (!video) throw new Error('That video is no longer in the lesson (it may have been replaced or removed). Open the lesson again.');
  if (edited) { // the admin changed the scenes by hand: no AI step, just check and render
    const { script, warnings } = checkEditedScript(edited, found, video.title);
    return { script, info: { title: script.title, scenes: script.scenes.length, warnings, ai: 'manual edit', usedSavedScript: true } };
  }
  const base = await fetchBaseScript(video);
  const intro = video.chapters?.[0]?.title === INTRO_SCENE.slide.title; // the welcome scene is the first chapter
  const r = await lessonToScript(found, { intro, instruction: String(instruction || '').trim(), base, onProgress });
  return { script: r.script, info: { title: r.script.title, scenes: r.script.scenes.length, warnings: r.warnings, ai: aiLabel(r.ai), usedSavedScript: !!base } };
}


// ---------------------------------------------------------------- write -> review -> render
/** Which written scene (0-based) a comment is about. The script may have the fixed classroom scene inserted, which is not one of the written scenes. */
export function partIndexOf(script, comment) {
  const scenes = script?.scenes || [];
  let j = -1;
  if (comment.sceneId) j = scenes.findIndex(s => s.id === comment.sceneId);
  else if (comment.scene >= 1 && comment.scene <= scenes.length) j = comment.scene - 1;
  if (j < 0) return -1;
  if (scenes[j]?.card?.type === 'cast') return -1;                      // the classroom introduction is the same in every course
  const casts = scenes.slice(0, j).filter(s => s.card?.type === 'cast').length;
  return j - casts;
}

/** The comments of a revision, grouped by the scene they are about. Comments with no scene go to every rewritten scene, or (when no scene is named at all) to a full rewrite. */
export function revisionPlan(script, comments, note = '') {
  const by = new Map(), general = [];
  for (const c of comments || []) {
    const k = partIndexOf(script, c);
    if (k < 0) general.push(c.text); else by.set(k, [...(by.get(k) || []), c.text]);
  }
  if (!by.size) return { full: true, instruction: [note, ...general].filter(Boolean).join(' '), rewrite: new Map() };
  const rewrite = new Map();
  for (const [k, texts] of by) rewrite.set(k, `- The course creator asked for this change to this scene: ${[...texts, ...general].join(' ')}${note ? ` (General note: ${note})` : ''}. Keep what is already right.`);
  return { full: false, instruction: '', rewrite };
}

/** Step 1 of a video: write the script (using the creator's answers) and save it as a draft for a person to review. */
export async function buildDraft(job, onProgress) {
  const { courseId, lessonId, draftId, note = '', feedback = [], basedOn = '' } = job.payload || {};
  if (!courseId || !lessonId || !draftId) throw new Error('The job is missing the course, lesson or draft.');
  const found = await fetchLesson(courseId, lessonId);
  const brief = await api(`/academy/course-brief?courseId=${encodeURIComponent(courseId)}&lessonId=${encodeURIComponent(lessonId)}&text=1`).catch(() => ({ text: '', chars: 0 }));
  let resume = null, instruction = String(note || '').trim();
  if (basedOn) {
    const base = await api(`/academy/video-drafts?id=${encodeURIComponent(basedOn)}`);
    if (base?.parts?.length && base?.plan?.scenes?.length && base?.script) {
      const rp = revisionPlan(base.script, feedback, instruction);
      if (!rp.full) resume = { plan: base.plan, parts: base.parts, rewrite: rp.rewrite };
      else instruction = rp.instruction;
    } else instruction = [instruction, ...feedback.map(f => f.text)].filter(Boolean).join(' ');
  }
  let out;
  try { out = await writeChunkedScript(found, { instruction: resume ? '' : instruction, extraFacts: brief.text || '', resume, onProgress }); }
  catch (e) {
    // a failed script still says what it did (calls, models, time per stage), so the failure can be understood and counted
    if (e?.stats) await api('/academy/video-drafts', { method: 'PATCH', body: { id: draftId, review: { stats: e.stats, failed: true } } }).catch(() => {});
    throw e;
  }
  const minutes = estimateMinutes(out.script), words = out.script.scenes.reduce((a, s) => a + String(s.narration || '').split(/\s+/).filter(Boolean).length, 0);
  const rv = out.review || {};
  const review = {
    minutes, words, overall: rv.summary?.avg ? Math.round((Object.values(rv.summary.avg).filter(Number.isFinite).reduce((a, b) => a + b, 0) / Math.max(1, Object.values(rv.summary.avg).filter(Number.isFinite).length)) * 100) / 100 : null,
    summary: rv.summary || null, scenes: (rv.scenes || []).map(r => ({ n: r.n, scores: r.scores, min: r.min, fix: r.fix, issues: r.issues, by: r.by, ...(r.panel ? { panel: r.panel } : {}) })), lesson: rv.lesson || null,
    skipped: rv.skipped || null, incomplete: rv.incomplete || null, rewritten: rv.rewritten || 0, warnings: (out.warnings || []).slice(0, 30), writers: out.writers || {}, escalations: out.escalations || 0, revised: !!resume,
    // what the review did and who did it (these were computed but never saved): open items with the reason, the changes made, which kind of reviewer answered
    // a review that could not be done (the free reviewers were used up) is queued: the script is saved and readable but cannot be approved until it has been reviewed
    pending: reviewIsPending(rv), retryAt: rv.retryAt || null,
    panel: rv.panel || null, open: rv.open || [], changes: rv.changes || null, autoFixed: rv.autoFixed || [], sameFamily: rv.sameFamily || null, paidReview: rv.paidReview || null,
    rules: out.rules || null, length: out.length || null,      // which course rules were applied, and how the length compares with the course's minutes per lesson
    blocking: out.blocking || [], readiness: out.readiness || null, planNotes: out.planNotes || [], stats: out.stats || null,
    flags: flagsOf({ script: out.script, review: rv, warnings: out.warnings || [], minutes, minutesRange: out.rules?.minutes || null, plan: out.plan, blocking: out.blocking, readiness: out.readiness }),
  };
  await api('/academy/video-drafts', { method: 'PATCH', body: { id: draftId, status: 'review', script: out.script, parts: out.parts, plan: out.plan, review, briefChars: brief.chars || 0, error: null } });
  return { script: out.script, info: { title: out.script.title, scenes: out.script.scenes.length, warnings: out.warnings, ai: aiLabel(out.ai), engine: 'stage', draftId, minutes, revised: !!resume, stats: out.stats || null, blocking: (out.blocking || []).length } };
}

/** Step 2: the approved script, as the cloud renderer takes it. Only a draft that a person approved (it is "rendering" once approved) can be rendered. */
export async function loadApprovedDraft(job) {
  const { draftId } = job.payload || {};
  if (!draftId) throw new Error('The job is missing the draft.');
  const d = await api(`/academy/video-drafts?id=${encodeURIComponent(draftId)}`);
  if (d?.status !== 'rendering' || !d?.approved_by || !d?.script?.scenes?.length) throw new Error('This script has not been approved, so it will not be rendered.');
  // X1: the course's pronunciation list comes with the draft (courseVoice); the voice step says those words the course's way
  const pronounce = Array.isArray(d.courseVoice?.pronunciations) ? d.courseVoice.pronunciations : [];
  return { script: { ...d.script, engine: 'stage', ...(pronounce.length ? { pronounce } : {}) }, info: { title: d.script.title, scenes: d.script.scenes.length, warnings: d.review?.warnings || [], ai: `approved draft v${d.version}`, engine: 'stage', draftId, usedSavedScript: true } };
}

/**
 * When the free AI limits ran out, the job goes back in the queue to start again once they do, instead of failing and losing the wait.
 * Returns true when it was put back. Any other error, or a queue that cannot be reached, returns false and the job fails as before.
 */
export async function deferIfExhausted(jobId, e, patch = patchJob) {
  if (e?.code !== 'AI_EXHAUSTED' || !e.retryAt) return false;
  try {
    await patch(jobId, { status: 'queued', runAfter: e.retryAt, progress: { step: `Waiting for the free AI limit to start again (after ${new Date(e.retryAt).toISOString().slice(0, 16).replace('T', ' ')} UTC)` } });
    return true;
  } catch { return false; }
}

/** Which model wrote a script, for the record. A revision that kept every scene made no model call at all, so there may be none. */
export const aiLabel = (ai) => (ai && ai.provider ? `${ai.provider}:${ai.model}` : 'no model call: the earlier version was kept');

if (process.argv[1]?.endsWith('video-edit.mjs')) {
  const [cmd, a, b, c] = process.argv.slice(2);
  let deferId = '';        // the script job being written: if the free AI limits run out, it waits for them instead of failing
  try {
    if (cmd === 'claim') {
      console.log(JSON.stringify({ job: await claimJob(a ? a.split(',').filter(t => VIDEO_JOBS.includes(t)) : VIDEO_JOBS) }));       // a worker may offer only the kinds it can do (see _claimable_types in modal_app.py)
    } else if (cmd === 'script') {
      const job = JSON.parse(readFileSync(a, 'utf8'));
      const { script, info } = await buildEditedScript(job, (m) => console.error(m));
      writeFileSync(b, JSON.stringify(script));
      console.log(JSON.stringify(info));
    } else if (cmd === 'stage-script') {
      const job = JSON.parse(readFileSync(a, 'utf8'));
      const { script, info } = await buildStageScript(job, (m) => console.error(m));
      writeFileSync(b, JSON.stringify(script));
      console.log(JSON.stringify(info));
    } else if (cmd === 'draft-script') {
      const job = JSON.parse(readFileSync(a, 'utf8')); deferId = job.id;
      let chain = Promise.resolve();       // each step is shown in the admin, in order, without slowing the writer
      const { script, info } = await buildDraft(job, (m) => { console.error(m); chain = chain.then(() => patchJob(job.id, { progress: { step: m } })).catch(() => {}); });
      await chain;
      writeFileSync(b, JSON.stringify(script));
      console.log(JSON.stringify(info));
    } else if (cmd === 'review-script') {
      const job = JSON.parse(readFileSync(a, 'utf8')); deferId = job.id;
      const info = await reviewDraftJob(job, { onProgress: (m) => console.error(m) });
      console.log(JSON.stringify(info));
    } else if (cmd === 'render-script') {
      const job = JSON.parse(readFileSync(a, 'utf8'));
      const { script, info } = await loadApprovedDraft(job);
      writeFileSync(b, JSON.stringify(script));
      console.log(JSON.stringify(info));
    } else if (cmd === 'draft-done') {
      await api('/academy/video-drafts', { method: 'PATCH', body: { id: a, status: 'published', ...(b ? { videoId: b } : {}) } });
    } else if (cmd === 'draft-failed') {
      await api('/academy/video-drafts', { method: 'PATCH', body: { id: a, status: 'failed', error: String(b || 'The video could not be made.').slice(0, 1500) } }).catch(() => {});
    } else if (cmd === 'due') {
      console.log(String((await api('/academy/ai-jobs?due=1')).due || 0));
    } else if (cmd === 'progress') {
      await patchJob(a, { progress: { step: [b, c].filter(Boolean).join(' ') } });
    } else if (cmd === 'finish') {
      if (b === 'done') await patchJob(a, { status: 'done', result: JSON.parse(readFileSync(c, 'utf8')), progress: { step: 'Done' } });
      else await patchJob(a, { status: 'failed', error: String(c || 'The video could not be rebuilt.').slice(0, 1500) });
    } else { console.error('usage: video-edit.mjs claim | script <job.json> <out.json> | progress <jobId> <step> | finish <jobId> done|failed <file|message>'); process.exit(2); }
  } catch (e) {
    if (deferId && await deferIfExhausted(deferId, e)) { console.log(JSON.stringify({ deferred: true, runAfter: e.retryAt })); process.exit(0); }
    console.error(explain(e));
    process.exit(1);
  }
}
