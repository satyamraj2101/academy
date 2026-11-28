// The rules for finishing a lesson and for moving on from it. Pure functions with no I/O and no React, so the same rules run
// in the student player (to explain what is still open) and on the server (to refuse a completion that is not earned), and
// are unit-tested directly.
//
// A lesson can be marked complete only when ALL of these are done:
//   - every question inside an interactive lesson video is answered (always, whether or not the video is mandatory)
//   - every mandatory interactive video has been watched far enough (MIN_WATCHED)
//   - every exercise (match, order, red flag, calculator) is completed
//   - every quiz placed in the lesson is passed, every assignment is submitted
//   - the lesson's knowledge check, if it has one, is answered
// The next lesson opens only after the current one is complete.

import { parseVideoContent, MIN_WATCHED } from './_interactiveVideo';
import { parseExercise } from './_exercises';

export interface SectionLike { section_type?: string; type?: string; content?: string | null; is_mandatory?: number | boolean | null }

export interface LessonRequirements {
  videos: { videoId: string; title: string; watchRequired: boolean; checkpointIds: string[] }[];
  exercises: { exerciseId: string; title: string }[];
  quizIds: string[];
  assignmentIds: string[];
}

export interface LessonState {
  /** Per video id: the saved progress. A video with no entry has not been started. */
  videos: Record<string, { completed: boolean; watchedFraction: number; answeredIds: string[] }>;
  completedExerciseIds: string[];
  passedQuizIds: string[];
  submittedAssignmentIds: string[];
  /** 'none' when the lesson has no knowledge check. */
  knowledgeCheck: 'none' | 'open' | 'answered';
}

export type BlockerKind = 'video' | 'questions' | 'exercise' | 'quiz' | 'assignment' | 'knowledge_check';
export interface Blocker { kind: BlockerKind; /** How many of this kind are still open. */ remaining: number; /** One plain sentence for the student. */ message: string }

const typeOf = (s: SectionLike) => s.section_type || s.type || '';
const json = <T,>(s: string | null | undefined): T | null => { try { return s ? JSON.parse(s) as T : null; } catch { return null; } };
/** A video is mandatory unless the author set it to optional (0 or false). A missing flag counts as mandatory. */
export const isMandatory = (s: SectionLike) => s.is_mandatory !== 0 && s.is_mandatory !== false;

export function requirementsOf(sections: SectionLike[]): LessonRequirements {
  const req: LessonRequirements = { videos: [], exercises: [], quizIds: [], assignmentIds: [] };
  for (const s of sections) {
    const t = typeOf(s);
    if (t === 'interactive_video') {
      const v = parseVideoContent(s.content || '');
      if (v) req.videos.push({ videoId: v.videoId, title: v.title, watchRequired: isMandatory(s), checkpointIds: v.checkpoints.map(c => c.sceneId) });
    } else if (t === 'exercise') {
      const e = parseExercise(s.content || '');
      if (e) req.exercises.push({ exerciseId: e.exerciseId, title: e.title });
    } else if (t === 'quiz') {
      const id = json<{ quizId?: string }>(s.content)?.quizId;
      if (id) req.quizIds.push(id);
    } else if (t === 'assignment') {
      const id = json<{ assignmentId?: string }>(s.content)?.assignmentId;
      if (id) req.assignmentIds.push(id);
    }
  }
  return req;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Everything still standing between the student and "Mark complete". Empty when the lesson can be completed. */
export function lessonBlockers(req: LessonRequirements, state: LessonState): Blocker[] {
  const out: Blocker[] = [];

  const unwatched = req.videos.filter(v => {
    if (!v.watchRequired) return false;
    const p = state.videos[v.videoId];
    return !p || !(p.completed || p.watchedFraction >= MIN_WATCHED);
  });
  if (unwatched.length) out.push({ kind: 'video', remaining: unwatched.length, message: unwatched.length === 1 ? 'Watch the lesson video to the end.' : `Watch ${unwatched.length} lesson videos to the end.` });

  const unanswered = req.videos.reduce((n, v) => {
    const answered = new Set(state.videos[v.videoId]?.answeredIds || []);
    return n + v.checkpointIds.filter(id => !answered.has(id)).length;
  }, 0);
  if (unanswered) out.push({ kind: 'questions', remaining: unanswered, message: `Answer ${plural(unanswered, 'question', 'questions')} in the video.` });

  const doneEx = new Set(state.completedExerciseIds);
  const exLeft = req.exercises.filter(e => !doneEx.has(e.exerciseId)).length;
  if (exLeft) out.push({ kind: 'exercise', remaining: exLeft, message: `Finish ${plural(exLeft, 'exercise', 'exercises')}.` });

  const passed = new Set(state.passedQuizIds);
  const quizLeft = req.quizIds.filter(id => !passed.has(id)).length;
  if (quizLeft) out.push({ kind: 'quiz', remaining: quizLeft, message: `Pass ${plural(quizLeft, 'quiz', 'quizzes')}.` });

  const submitted = new Set(state.submittedAssignmentIds);
  const asnLeft = req.assignmentIds.filter(id => !submitted.has(id)).length;
  if (asnLeft) out.push({ kind: 'assignment', remaining: asnLeft, message: `Submit ${plural(asnLeft, 'assignment', 'assignments')}.` });

  if (state.knowledgeCheck === 'open') out.push({ kind: 'knowledge_check', remaining: 1, message: 'Answer the knowledge check.' });

  return out;
}

export const canCompleteLesson = (req: LessonRequirements, state: LessonState) => lessonBlockers(req, state).length === 0;

/**
 * Lessons open in order. A lesson is available when it is already complete, is a free preview, or every lesson before it is
 * complete. `lessons` is the course's lessons in reading order.
 */
export function lessonAvailable(lessons: { id: string; completed: boolean; isPreview?: boolean }[], lessonId: string): boolean {
  const at = lessons.findIndex(l => l.id === lessonId);
  if (at < 0) return false;
  const me = lessons[at];
  if (me.completed || me.isPreview) return true;
  return lessons.slice(0, at).every(l => l.completed);
}

/** The id of the first lesson that is not complete, or null when the whole course is done. */
export function firstOpenLesson(lessons: { id: string; completed: boolean }[]): string | null {
  return lessons.find(l => !l.completed)?.id ?? null;
}

// ---- How far along a lesson is (the radial ring) -------------------------------------------------------------------------------
export type PartKey = 'video' | 'questions' | 'exercises' | 'quizzes' | 'assignments' | 'check' | 'notes';
/** One measurable piece of a lesson. `done` can be fractional (a video that is 40% watched counts 0.4). */
export interface ProgressPart { key: PartKey; label: string; done: number; total: number }

/**
 * The pieces of a lesson that count toward its ring. `reading` is how much of the written notes the student has read (0 to 1),
 * or null when the lesson has no notes or reading is not known (for example on the server).
 */
export function progressParts(req: LessonRequirements, state: LessonState, reading: number | null = null): ProgressPart[] {
  const parts: ProgressPart[] = [];
  const watch = req.videos.filter(v => v.watchRequired);
  if (watch.length) {
    const done = watch.reduce((n, v) => { const p = state.videos[v.videoId]; return n + (p ? (p.completed ? 1 : Math.min(1, p.watchedFraction / MIN_WATCHED)) : 0); }, 0);
    parts.push({ key: 'video', label: 'Watch the video', done, total: watch.length });
  }
  const total = req.videos.reduce((n, v) => n + v.checkpointIds.length, 0);
  if (total) {
    const done = req.videos.reduce((n, v) => { const a = new Set(state.videos[v.videoId]?.answeredIds || []); return n + v.checkpointIds.filter(id => a.has(id)).length; }, 0);
    parts.push({ key: 'questions', label: 'Answer the video questions', done, total });
  }
  if (reading !== null) parts.push({ key: 'notes', label: 'Read the notes', done: Math.max(0, Math.min(1, reading)), total: 1 });
  if (req.exercises.length) parts.push({ key: 'exercises', label: 'Finish the exercises', done: req.exercises.filter(e => state.completedExerciseIds.includes(e.exerciseId)).length, total: req.exercises.length });
  if (req.quizIds.length) parts.push({ key: 'quizzes', label: 'Pass the quiz', done: req.quizIds.filter(id => state.passedQuizIds.includes(id)).length, total: req.quizIds.length });
  if (req.assignmentIds.length) parts.push({ key: 'assignments', label: 'Submit the assignment', done: req.assignmentIds.filter(id => state.submittedAssignmentIds.includes(id)).length, total: req.assignmentIds.length });
  if (state.knowledgeCheck !== 'none') parts.push({ key: 'check', label: 'Answer the knowledge check', done: state.knowledgeCheck === 'answered' ? 1 : 0, total: 1 });
  return parts;
}

/**
 * A whole number 0 to 100. Every part weighs the same. It stops at 99 until the lesson is marked complete, so a full ring
 * always means "done", never "done except the last click".
 */
export function lessonPercent(parts: ProgressPart[], completed: boolean): number {
  if (completed) return 100;
  if (!parts.length) return 0;
  const mean = parts.reduce((n, p) => n + (p.total > 0 ? Math.min(1, p.done / p.total) : 1), 0) / parts.length;
  return Math.min(99, Math.round(mean * 100));
}
