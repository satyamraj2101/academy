// A queued review: the second half of a script whose review could not be done when it was written because the free reviewers were used up for the day.
// The script was saved at once (a person can read it), marked "waiting for its review", and this job was queued to start when the limit starts again. Here the
// scenes are scored by the same staged judges (other families first; never the paid model, the point is to wait for free capacity), the whole lesson is reviewed,
// and the draft's review and flags are brought up to date. Nothing is rewritten here: the notes say what to change, and a person sends them with the buttons
// the review screen already has. While it is waiting, the script cannot be approved (video-drafts.ts), so no draft reaches a video unreviewed.
import { api } from '../api.mjs';
import { fetchLesson, lessonSource } from '../video/lesson-to-script.mjs';
import { reviewScenes, reviewLesson, needsRewrite, summarize, makeJudge, finishedNumbering, panelMembers, panelEnabled, ranInWriterFamily } from '../stage/review.mjs';
import { sourceWithNotes } from '../stage/write-chunked.mjs';
import { mergeIssues } from '../stage/review-pass.mjs';
import { flagsOf } from '../batch.mjs';
import { rulesFromPlan, checkScript } from '../stage/course-rules.mjs';
import { withTelemetry } from '../telemetry.mjs';
import { PRICES } from '../ai.mjs';

export const REVIEW_JOB = 'lesson_script_review';

/** Did the review of a freshly written script fail to complete (the free reviewers were used up)? Then it is queued and the script waits. Switched off on purpose is not waiting. */
export const reviewIsPending = (rv) => !!((rv?.skipped && !/switched off/i.test(String(rv.skipped))) || rv?.incomplete);

/**
 * Reviews one saved draft. Returns a short result for the job. Throws the AI_EXHAUSTED error (with retryAt) when the free reviewers are used up again, so the
 * caller can put the job back in the queue for later; `deps` is for tests.
 */
export async function reviewDraftJob(job, { env = process.env, deps = {}, onProgress } = {}) {
  const A = deps.api || api, FL = deps.fetchLesson || fetchLesson;
  const { courseId, lessonId, draftId } = job.payload || {};
  if (!courseId || !lessonId || !draftId) throw new Error('The job is missing the course, lesson or draft.');
  const d = await A(`/academy/video-drafts?id=${encodeURIComponent(draftId)}`);
  if (!d || d.status !== 'review') return { skipped: `the script is "${d?.status || 'gone'}", so there is nothing to review` };
  const parts = d.parts, plan = d.plan;
  if (!Array.isArray(parts) || !parts.length || !plan?.scenes?.length || plan.scenes.length !== parts.length) return { skipped: 'the script has no saved scenes to review' };
  const old = d.review || {};

  const found = await FL(courseId, lessonId);
  const brief = await A(`/academy/course-brief?courseId=${encodeURIComponent(courseId)}&lessonId=${encodeURIComponent(lessonId)}&text=1`).catch(() => ({ text: '' }));
  const own = found.lesson || found;
  const rules = own.courseRules || (own.coursePlan ? rulesFromPlan(own.coursePlan, { lessonId: own.id, n: found.position?.n }) : null);       // the course's own rules from its plan: the reviewer is told them, and the checks below enforce them
  const source = { ...sourceWithNotes(lessonSource(own), brief?.text || ''), rules: String(own.memory?.text || ''), courseRules: rules };   // the reviewer is told the course rules and earlier rejections too
  const firstLesson = !!found.position?.first, kinds = plan.scenes.map(s => s.kind);
  const writers = new Map(Object.entries(old.writers || {}));
  const state = {};
  const { judged, narrowed } = makeJudge(env, writers, (kind, why) => { if (kind === 'same-family') state.sameFamily = why; }, { allowPaid: false });
  const members = panelEnabled(env) ? panelMembers(env, writers) : null;
  const cache = new Map();

  onProgress?.('Reviewing the saved script');
  let done;
  try {
  done = await withTelemetry(async () => {
    const rows = await judged(je => reviewScenes({ lessonTitle: found.lesson?.title || '', source, plan, scenes: parts, kinds, env: je, firstLesson, cache, members: members && members.length >= 2 && je === narrowed ? members : null }));
    let lesson = null, lessonSkipped = null;
    try { lesson = await judged(je => reviewLesson({ lessonTitle: found.lesson?.title || '', source, plan, scenes: parts, kinds, env: je, firstLesson })); } catch (e) { lessonSkipped = String(e.message || e).slice(0, 120); }
    return { rows, lesson, lessonSkipped };
  }, PRICES);
  } catch (e) {
    if (e?.code === 'AI_EXHAUSTED') throw e;                         // used up again: the caller puts the job back in the queue for the next reset
    // a real failure (not a limit): waiting longer will not help, so the script stops waiting and can be approved by a person, flagged as not reviewed
    const msg = String(e?.message || e).slice(0, 200);
    const stopped = { ...old, pending: false, retryAt: null, skipped: msg };
    stopped.flags = flagsOf({ script: d.script, review: stopped, minutes: old.minutes, plan, blocking: old.blocking || [], readiness: old.readiness || null, warnings: old.warnings || [] });
    await A('/academy/video-drafts', { method: 'PATCH', body: { id: draftId, review: stopped } });
    return { draftId, gaveUp: msg };
  }
  const { result, stats } = done;

  const { no, txt } = finishedNumbering(firstLesson);
  const rows = result.rows.map(x => ({ ...x, n: no(x.n) }));
  const lesson = result.lesson && { ...result.lesson, repeats: (result.lesson.repeats || []).map(txt), order: (result.lesson.order || []).map(txt), summary: txt(result.lesson.summary || ''), issues: (result.lesson.issues || []).map(x => ({ ...x, scenes: (x.scenes || []).map(no), note: txt(x.note || '') })) };
  const issues = mergeIssues({ rows: result.rows, lesson: result.lesson, plan, needsRewrite });
  const review = {
    ...old,
    scenes: rows.map(r => ({ n: r.n, scores: r.scores, min: r.min, fix: r.fix, issues: r.issues, by: r.by, ...(r.panel ? { panel: r.panel } : {}) })),
    lesson, summary: summarize(rows),
    skipped: null, incomplete: result.rows.length < parts.length ? `the reviewer scored ${result.rows.length} of ${parts.length} scenes` : null,
    pending: false, retryAt: null, reviewedLater: new Date().toISOString(),
    open: issues.filter(x => x.type !== 'audit').map(({ type, scenes, note }) => ({ type, scenes: (scenes || []).map(no), note: txt(note) })),
    sameFamily: state.sameFamily && ranInWriterFamily(result.rows, writers) ? state.sameFamily : null, paidReview: null,
    stats: { ...(old.stats || {}), queuedReview: { calls: stats.calls, failedCalls: stats.failedCalls, aiSeconds: stats.aiSeconds, listUsd: stats.listUsd } },
    ...(result.lessonSkipped ? { lessonSkipped: result.lessonSkipped } : {}),
  };
  // the hard rules of the course, checked in code on the saved script: a break is a blocking flag with a plain reason (a person rewrites the scene or dismisses it)
  const ruled = rules ? checkScript(d.script, rules, { sourceText: source.text }) : { problems: [], warnings: [] };
  if (rules) review.rules = { active: rules.active, problems: ruled.problems.map(x => x.message).slice(0, 30), warnings: ruled.warnings.slice(0, 10) };
  const blocking = [...new Set([...(old.blocking || []), ...ruled.problems.map(x => x.message)])];
  review.flags = flagsOf({
    script: d.script, review, minutes: old.minutes, minutesRange: rules?.minutes || null, plan, blocking, readiness: old.readiness || null,
    warnings: (old.warnings || []).filter(w => !/not reviewed by a second model|the review is incomplete/i.test(w)),
  });
  await A('/academy/video-drafts', { method: 'PATCH', body: { id: draftId, review } });
  return { draftId, scenes: rows.length, weak: (review.summary?.weak || []).length, open: review.open.length, calls: stats.calls, ...(review.sameFamily ? { sameFamily: true } : {}) };
}
