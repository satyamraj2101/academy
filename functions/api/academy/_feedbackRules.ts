// What a learner may send as feedback on a lesson video, and how it is checked. This lives with the student API so the school
// build can take feedback without carrying any of the authoring code; the studio's video workflow re-exports it.
const id = (v: unknown) => (typeof v === 'string' && /^[\w-]{1,80}$/.test(v) ? v : '');

export const FEEDBACK_CATEGORIES = ['wrong', 'unclear', 'typo', 'audio_video', 'idea', 'love'] as const;
export const MAX_FEEDBACK = 2000;
export const FEEDBACK_PER_HOUR = 20;

export function validateFeedback(body: any): { ok: true; fb: { lessonId: string; videoId: string; chapterId: string; videoTime: number | null; category: string; rating: number | null; message: string } } | { ok: false; error: string } {
  const lessonId = id(body?.lessonId);
  if (!lessonId) return { ok: false, error: 'lessonId is required' };
  const category = (FEEDBACK_CATEGORIES as readonly string[]).includes(body?.category) ? body.category : '';
  if (!category) return { ok: false, error: 'Choose what your feedback is about.' };
  const message = typeof body?.message === 'string' ? body.message.trim() : '';
  if (!message) return { ok: false, error: 'Write a few words about what you noticed.' };
  if (message.length > MAX_FEEDBACK) return { ok: false, error: `Keep it under ${MAX_FEEDBACK} characters.` };
  const t = Number(body?.videoTime);
  const rating = Number.isInteger(body?.rating) && body.rating >= 1 && body.rating <= 5 ? body.rating : null;
  return { ok: true, fb: { lessonId, videoId: id(body?.videoId), chapterId: typeof body?.chapterId === 'string' && /^[\w-]{1,60}$/.test(body.chapterId) ? body.chapterId : '', videoTime: Number.isFinite(t) && t >= 0 && t < 86_400 ? Math.round(t * 10) / 10 : null, category, rating, message } };
}
