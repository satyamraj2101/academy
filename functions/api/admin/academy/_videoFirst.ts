// The video-first path (ST-F to ST-J): a lesson's script is written from its approved plan record, and its text is written from the approved script.
// Pure functions only; video-drafts.ts and lesson-record.ts apply them. The writer in oracle-runner/ reads the same record (see lessonSource there).

import { MIN_LESSON_TEXT } from './_courseChecklist';
import type { DLesson } from './_discovery';

export const MIN_RECORD_GOALS = 1;
export const MIN_RECORD_POINTS = 2;

export interface RecordGate { ok: boolean; missing: string[] }

/**
 * ST-G: a script may be written when the lesson record in the plan is complete enough to teach from: a summary, at least one goal and two key points.
 * The creator is told what is missing, not only that it is too short (E6).
 */
export function planRecordGate(l: Pick<DLesson, 'summary' | 'objectives' | 'keyPoints'> | null | undefined): RecordGate {
  if (!l) return { ok: false, missing: ['a lesson record in the plan'] };
  const missing: string[] = [];
  if (l.summary.trim().split(/\s+/).filter(Boolean).length < 5) missing.push('a summary of at least a sentence');
  if (l.objectives.length < MIN_RECORD_GOALS) missing.push('at least one goal (what the learner can do afterwards)');
  if (l.keyPoints.length < MIN_RECORD_POINTS) missing.push(`at least ${MIN_RECORD_POINTS} key points`);
  return { ok: missing.length === 0, missing };
}

/** Can a script be written? Lesson text of the usual minimum, or a complete plan record. Returns why not, in plain words. */
export function scriptGate(textChars: number, record: Pick<DLesson, 'summary' | 'objectives' | 'keyPoints'> | null | undefined): { ok: true; from: 'text' | 'plan' } | { ok: false; error: string } {
  if (textChars >= MIN_LESSON_TEXT) return { ok: true, from: 'text' };
  const g = planRecordGate(record);
  if (g.ok) return { ok: true, from: 'plan' };
  return { ok: false, error: `A script needs lesson text (${textChars} of ${MIN_LESSON_TEXT} characters so far) or a complete lesson record in the plan. The plan record still needs ${g.missing.join(', ')}.` };
}

const clean = (s: string) => s.replace(/\bC L M\b/g, 'CLM').replace(/\s+/g, ' ').trim();

/**
 * ST-I: the first draft of the lesson text, made from an approved script without any AI call. Each scene becomes a section, in order. Quiz scenes
 * are left out (the quiz is its own block, and it must never show the answer), and so is the fixed welcome scene. The draft always needs a person's review.
 * Returns null when the script has nothing to write from.
 */
export function textFromScript(script: any): string | null {
  const scenes: any[] = Array.isArray(script?.scenes) ? script.scenes : [];
  const out: string[] = [];
  let takeaways: string[] = [];
  for (const sc of scenes) {
    if (!sc || sc.slide?.layout === 'quiz') continue;
    const spoken = typeof sc.spoken === 'string' ? sc.spoken.split('||')[0] : '';
    if (/^Hi, I'm Soomy, your instructor/.test(spoken.trim())) continue;
    const body = clean(spoken);
    if (!body) continue;
    const title = clean(String(sc.slide?.title || sc.title || ''));
    out.push(`${title ? `## ${title}\n\n` : ''}${body}`);
    const t: unknown[] = Array.isArray(sc.slide?.takeaways) ? sc.slide.takeaways : [];
    if (t.length) takeaways = t.map(x => clean(typeof x === 'string' ? x : String((x as any)?.text || ''))).filter(Boolean);
  }
  if (!out.length) return null;
  if (takeaways.length) out.push(`## Key takeaways\n\n${takeaways.map(x => `- ${x}`).join('\n')}`);
  return out.join('\n\n');
}

/** Are the pieces of a lesson that must be approved before it goes live all there (ST-I, P5)? One reason per missing piece. */
export function liveGate(f: { videoLive: boolean; textReviewed: boolean; quizApproved: boolean }): { ok: boolean; missing: string[] } {
  const missing: string[] = [];
  if (!f.videoLive) missing.push('an approved video');
  if (!f.textReviewed) missing.push('reviewed lesson text');
  if (!f.quizApproved) missing.push('an approved quiz');
  return { ok: missing.length === 0, missing };
}
