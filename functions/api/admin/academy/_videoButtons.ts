// Timed video buttons, the authoring side (B4, B5): suggestions made from a video's chapters (no AI model is used, so this costs nothing), and the checks the Publish ready
// check runs on every button. Pure functions, so the rules are unit-tested.
import type { ButtonTarget, VideoButton, VideoContent } from '../../academy/_interactiveVideo';

export interface LessonFacts {
  isPreview: boolean;
  quizzes: { id: string; title: string }[];
  exercises: { id: string; title: string }[];
  assignments: { id: string; title: string }[];
  downloads: string[];                       // /api/assets/... files the lesson itself offers (its document)
}
export interface Suggestion { at: number; seconds: number; label: string; target: ButtonTarget; reason: string }

const RE = {
  exercise: /\b(exercise|practice|try (it|this|out)|hands-on|activity|worked example)\b/,
  quiz: /\b(quiz|test yourself|check your (understanding|knowledge)|self-check)\b/,
  download: /\b(download|template|checklist|worksheet|handout|cheat sheet|playbook)\b/,
  assignment: /\b(assignment|homework|submit|submission)\b/,
};
export const targetKey = (t: ButtonTarget) => (t.type === 'link' || t.type === 'download' ? `${t.type}:${t.url}` : t.type === 'section' ? `section:${t.anchor}` : t.type === 'quiz' ? `quiz:${t.quizId}` : 'enroll');
export const fingerprintOf = (b: { at: number; target: ButtonTarget }) => `${targetKey(b.target)}@${Math.round(b.at / 5) * 5}`;

/**
 * Buttons worth offering, worked out from what the video says in each chapter and what the lesson holds. A suggestion only points at something that exists in the lesson.
 * Nothing here reaches a learner: each one waits for a person's approval.
 */
export function suggestButtons(video: Pick<VideoContent, 'duration' | 'chapters' | 'buttons'>, facts: LessonFacts): Suggestion[] {
  const have = new Set((video.buttons || []).map(b => targetKey(b.target)));
  const out: Suggestion[] = [];
  const used = new Set<string>();
  const add = (s: Suggestion) => { const k = targetKey(s.target); if (have.has(k) || used.has(k) || out.length >= 6) return; used.add(k); out.push({ ...s, at: Math.max(0, Math.min(Math.round(s.at * 10) / 10, Math.max(0, video.duration - 4))) }); };
  const ex = [...facts.exercises], asn = [...facts.assignments];
  for (const c of video.chapters) {
    const text = `${c.title} ${c.keyPoint || ''} ${c.hint || ''}`.toLowerCase();
    if (RE.exercise.test(text) && ex.length) { const e = ex.shift()!; add({ at: c.start + 2, seconds: 10, label: 'Open the exercise', target: { type: 'section', anchor: `ex-${e.id}` }, reason: `The video says "${c.title}" and the lesson has an exercise.` }); }
    if (RE.assignment.test(text) && asn.length) { const a = asn.shift()!; add({ at: c.start + 2, seconds: 10, label: 'Open the assignment', target: { type: 'section', anchor: `asn-${a.id}` }, reason: `The video says "${c.title}" and the lesson has an assignment.` }); }
    if (RE.quiz.test(text) && facts.quizzes.length) add({ at: c.start + 2, seconds: 10, label: 'Take the quiz', target: { type: 'quiz', quizId: facts.quizzes[0].id }, reason: `The video says "${c.title}" and the lesson has a quiz.` });
    if (RE.download.test(text) && facts.downloads.length) add({ at: c.start + 2, seconds: 10, label: 'Download the handout', target: { type: 'download', url: facts.downloads[0] }, reason: `The video mentions a download in "${c.title}" and the lesson offers a file.` });
  }
  if (facts.quizzes.length) add({ at: video.duration - 15, seconds: 12, label: 'Take the quiz', target: { type: 'quiz', quizId: facts.quizzes[0].id }, reason: 'The lesson has a quiz: offer it near the end.' });
  if (facts.isPreview) add({ at: video.duration * 0.6, seconds: 10, label: 'Enroll in the full course', target: { type: 'enroll' }, reason: 'This is a free preview lesson: offer enrolling (shown only to people who have not enrolled).' });
  return out.sort((a, b) => a.at - b.at);
}

/** Every outside address of a course's buttons, once each, for the link check. */
export const linksOf = (videos: Pick<VideoContent, 'buttons'>[]) => [...new Set(videos.flatMap(v => (v.buttons || []).filter((b): b is VideoButton & { target: { type: 'link'; url: string } } => b.target.type === 'link').map(b => b.target.url)))];
