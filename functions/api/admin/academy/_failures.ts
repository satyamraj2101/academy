// Failures in plain words (F1-F9): what stopped, why, and the ONE next step, for each lesson; waiting on free quota is a wait, never a failure (F1); a job that keeps
// failing is parked and shown (F4); a lesson rendered more than three times is flagged (C4); a summary of the last day for the operator (F7).
// Pure functions only; failures.ts reads the rows.

export const MAX_ATTEMPTS = 3;                    // the queue's own limit (ai-jobs/claim.ts): a job that loses its runner this many times is parked
export const REPEAT_RENDERS = 3;

export type Retry = 'safe' | 'after_fix' | 'wait' | 'operator';
export interface Explained { title: string; why: string; next: string; retry: Retry }

const RULES: { re: RegExp; out: (m: RegExpMatchArray) => Explained }[] = [
  { re: /^Stopped by ([^:]+)(?:: (.*))?$/s, out: m => ({ title: 'Stopped by an admin', why: `${m[1]} stopped it${m[2] ? `: ${m[2].slice(0, 120)}` : ''}.`, next: 'Nothing. Use Retry now in the queue manager if it should run again.', retry: 'operator' }) },
  { re: /AI capacity (is )?used up|rate.?limit|\b429\b|quota|daily limit|exhausted/i, out: () => ({ title: 'Waiting for free AI capacity', why: 'The free AI limit for today is used up.', next: 'Nothing: it starts again by itself when the limit resets.', retry: 'wait' }) },
  { re: /too little (lesson )?text|plan (record )?is not complete|lesson record/i, out: () => ({ title: 'Not enough to write from', why: 'The lesson has no text and its plan record is not complete.', next: 'Complete the lesson in the plan (summary, one goal, two key points), then write the script again.', retry: 'after_fix' }) },
  { re: /budget|over the monthly/i, out: () => ({ title: 'Monthly render budget reached', why: 'Rendering would go over the budget that was set.', next: 'Raise the budget on the AI Engine page, or wait for next month.', retry: 'operator' }) },
  { re: /zero.?spend|spending limit is zero|no paid/i, out: () => ({ title: 'Stopped by the zero-spend switch', why: 'Spending is set to zero, and this step would cost money.', next: 'Nothing, unless a person turns paid use on for this course.', retry: 'operator' }) },
  { re: /Runner lost the job (\d+) times/i, out: m => ({ title: 'The worker kept losing this job', why: `The worker stopped answering ${m[1]} times in a row, so the job was parked instead of retried forever.`, next: 'Ask the operator to check the worker, then try again.', retry: 'operator' }) },
  { re: /could not produce a valid script|invalid script|3 tries/i, out: () => ({ title: 'The AI could not write a clean script', why: 'The script failed the checks three times.', next: 'Write it again with a note about what to change, or complete the lesson text or plan record first.', retry: 'after_fix' }) },
  { re: /timed? ?out|timeout|deadline/i, out: () => ({ title: 'It took too long', why: 'The step did not finish in time.', next: 'Try again. If it keeps happening, the operator should look at the worker.', retry: 'safe' }) },
  { re: /not found|no longer exists|gone/i, out: () => ({ title: 'Something it needed is gone', why: 'The lesson, script or file it worked on no longer exists.', next: 'Open the lesson and check it still exists, then try again.', retry: 'after_fix' }) },
  { re: /api key|unauthorized|forbidden|invalid.*key|401|403/i, out: () => ({ title: 'A key stopped working', why: 'A provider refused the key.', next: 'The operator should check the AI Engine page; the engine uses other accounts meanwhile.', retry: 'operator' }) },
  { re: /audio|voice|tts|caption/i, out: () => ({ title: 'The audio or captions step failed', why: 'The voice-over or caption step did not finish.', next: 'Try again. If it fails again, tell the operator.', retry: 'safe' }) },
];

/** Turns a technical error into a title, a reason, one next step, and whether trying again is safe. */
export function explain(error: string | null | undefined, type = ''): Explained {
  const e = String(error || '').trim();
  for (const r of RULES) { const m = e.match(r.re); if (m) return r.out(m); }
  const what = type === 'lesson_video_render' ? 'making the video' : type === 'lesson_script_review' ? 'reviewing the script' : type === 'lesson_script_write' ? 'writing the script' : 'this step';
  return { title: `Something went wrong ${what}`, why: e ? e.slice(0, 160) : 'No reason was recorded.', next: 'Try again. If it fails again, tell the operator.', retry: 'safe' };
}

export type JobState = 'queued' | 'running' | 'waiting' | 'stuck' | 'parked' | 'failed' | 'done' | 'cancelled';
export interface JobRow { id: string; type: string; status: string; error: string | null; attempts: number; run_after: string | null; locked_until: string | null; created_at: string; finished_at: string | null; payload: any }

/** What a job row means for a person. A queued job with a start time is waiting for quota; a running job whose lease ran out is stuck; a failed job that ran out of attempts is parked. */
export function jobState(j: JobRow, now: Date): JobState {
  if (j.status === 'queued') return j.run_after && Date.parse(j.run_after) > now.getTime() ? 'waiting' : 'queued';
  if (j.status === 'running') return j.locked_until && Date.parse(j.locked_until) < now.getTime() ? (j.attempts >= MAX_ATTEMPTS ? 'parked' : 'stuck') : 'running';
  if (j.status === 'failed') return j.attempts >= MAX_ATTEMPTS || /lost the job/i.test(j.error || '') ? 'parked' : 'failed';
  return j.status === 'done' ? 'done' : 'cancelled';
}

export interface FailureItem {
  jobId: string; lessonId: string; courseId: string; type: string; state: JobState; at: string; resumesAt: string | null;
  title: string; why: string; next: string; retry: Retry; attempts: number;
}

/** The jobs a person has to know about: failed, parked, stuck, and waiting for quota (the last is shown as a wait). Done and running jobs are not failures. */
export function failureItems(jobs: JobRow[], now: Date): FailureItem[] {
  const out: FailureItem[] = [];
  for (const j of jobs) {
    const st = jobState(j, now);
    if (!['failed', 'parked', 'stuck', 'waiting'].includes(st)) continue;
    const p = j.payload || {};
    const e = st === 'waiting' ? explain('AI capacity used up', j.type) : st === 'stuck' ? { title: 'No answer from the worker', why: 'The worker stopped reporting on this job.', next: 'Nothing yet: another worker takes it over by itself. If it stays like this for an hour, tell the operator.', retry: 'wait' as Retry } : explain(j.error, j.type);
    out.push({ jobId: j.id, lessonId: p.lessonId || '', courseId: p.courseId || '', type: j.type, state: st, at: j.finished_at || j.created_at, resumesAt: st === 'waiting' ? j.run_after : null, attempts: j.attempts, ...e });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

/** C4: a lesson rendered more than three times usually means the script or the text is the real problem. */
export function repeatedRenders(renders: { lessonId: string; title: string; n: number }[]): { lessonId: string; title: string; n: number; next: string }[] {
  return renders.filter(r => r.n > REPEAT_RENDERS).map(r => ({ ...r, next: `Rendered ${r.n} times. Look at the script or the lesson text before rendering again.` }));
}

export interface Summary { window: string; moved: { scriptsWritten: number; scriptsReviewed: number; videosMade: number }; failed: number; parked: number; waiting: number; stuck: number; paused: boolean }
/** F7: one short summary of the last day for the operator. */
export function summarize(jobs: JobRow[], now: Date, paused: boolean, hours = 24): Summary {
  const since = now.getTime() - hours * 3600_000;
  const recent = jobs.filter(j => Date.parse(j.finished_at || j.created_at) >= since);
  const done = (t: string) => recent.filter(j => j.type === t && j.status === 'done').length;
  const states = jobs.map(j => jobState(j, now));
  return {
    window: `last ${hours} hours`,
    moved: { scriptsWritten: done('lesson_script_write'), scriptsReviewed: done('lesson_script_review'), videosMade: done('lesson_video_render') },
    failed: recent.filter(j => jobState(j, now) === 'failed').length, parked: states.filter(s => s === 'parked').length, waiting: states.filter(s => s === 'waiting').length, stuck: states.filter(s => s === 'stuck').length, paused,
  };
}

/** The line a person reads for a finished job, for the feed that says what happened while they were away (S9, F9). */
export function eventText(type: string, status: 'done' | 'failed', lessonTitle: string, error?: string | null): { text: string; level: 'info' | 'error' } {
  const what = type === 'lesson_video_render' ? 'The video' : type === 'lesson_script_review' ? 'The script review' : type === 'lesson_script_write' ? 'The script' : 'A job';
  if (status === 'done') return { text: `${what} for "${lessonTitle}" finished.`, level: 'info' };
  const e = explain(error, type);
  return { text: `${what} for "${lessonTitle}" did not finish: ${e.title.toLowerCase()}. ${e.next}`, level: 'error' };
}
