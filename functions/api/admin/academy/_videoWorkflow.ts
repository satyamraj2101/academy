// The rules of the video workflow: brief -> write -> review -> approve -> render. Pure functions (no network, no database) so they are unit-tested;
// the endpoints (course-brief.ts, video-drafts.ts, content-feedback.ts) and the screens apply them.

export const SCRIPT_JOB = 'lesson_script_write';
export const RENDER_JOB = 'lesson_video_render';
export const WORKFLOW_JOBS = [SCRIPT_JOB, RENDER_JOB] as const;

// ---------------------------------------------------------------- the brief
export interface Question { key: string; question: string; required: boolean }

/** Asked once per course. The first three decide who the video speaks to, so they must be answered before anything is written. */
export const COURSE_QUESTIONS: Question[] = [
  { key: 'audience', question: 'Who is this course for? Describe the learner: their job, experience and market.', required: true },
  { key: 'outcome', question: 'After the whole course, what should a learner be able to DO that they could not do before?', required: true },
  { key: 'level', question: 'What can you assume they already know, and what must be explained from zero?', required: true },
  { key: 'tone', question: 'How should the teacher sound? For example calm and encouraging, or practical and direct.', required: false },
  { key: 'must', question: 'Topics, terms, frameworks or standards every video should cover.', required: false },
  { key: 'avoid', question: 'Anything the videos must avoid or never claim: legal advice, brand names, outdated practice.', required: false },
  { key: 'examples', question: 'Real examples, industries or situations your learners relate to. The videos may only use facts you give here or in the lesson text.', required: false },
  { key: 'sources', question: 'Paste facts, definitions, numbers or source text the AI should rely on.', required: false },
];

/** Asked for every lesson. Optional, but the more that is answered the less the AI has to guess. */
export const LESSON_QUESTIONS: Question[] = [
  { key: 'takeaway', question: 'What are the 2 to 4 things a learner must remember from this lesson?', required: false },
  { key: 'mistake', question: 'What is the most common mistake or mix-up beginners make here?', required: false },
  { key: 'example', question: 'One real example or story that makes this lesson concrete. Names and numbers are allowed here.', required: false },
  { key: 'include', question: 'Anything specific the video must include, or leave out.', required: false },
];

export const MAX_ANSWER = 20_000;          // one answer can hold a pasted source document
export const MAX_QUESTION = 400;
export const BRIEF_BUDGET = 8_000;         // how much of the brief the AI is given for one lesson (the screens show this meter)

export interface BriefRow { lesson_id: string; qkey: string; question: string; answer: string | null; skipped: number | boolean; required: number | boolean; source?: string }

const filled = (r: BriefRow) => !!(r.answer && r.answer.trim());
const done = (r: BriefRow) => filled(r) || (!!r.skipped && !r.required);

/** How far the creator is: overall, and for the questions that must be answered before anything is written. */
export function briefProgress(rows: BriefRow[]) {
  const required = rows.filter(r => r.required), course = rows.filter(r => !r.lesson_id);
  const answered = rows.filter(done).length;
  return {
    total: rows.length, answered, unanswered: rows.length - answered,
    required: required.length, requiredAnswered: required.filter(filled).length,
    missingRequired: required.filter(r => !filled(r)).map(r => ({ qkey: r.qkey, question: r.question })),
    courseAnswered: course.filter(done).length, courseTotal: course.length,
  };
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

/**
 * The creator's answers as text for the AI: the course-wide ones, then this lesson's. The text is the creator's confirmed material, so the writer
 * may use its names and numbers like lesson text. It is kept within BRIEF_BUDGET (each answer is cut evenly if the whole is too long).
 */
export function briefText(rows: BriefRow[], lessonId: string, budget = BRIEF_BUDGET): { text: string; chars: number; cut: boolean } {
  const pick = (id: string) => rows.filter(r => r.lesson_id === id && filled(r));
  const course = pick(''), lesson = lessonId ? pick(lessonId) : [];
  const all = [...course, ...lesson];
  if (!all.length) return { text: '', chars: 0, cut: false };
  const raw = all.reduce((n, r) => n + (r.answer || '').trim().length, 0);
  const cut = raw > budget;
  const per = cut ? Math.max(200, Math.floor(budget / all.length)) : Infinity;
  const line = (r: BriefRow) => `- ${r.question.replace(/\s+/g, ' ').trim()}\n  ${clip((r.answer || '').trim().replace(/\n{3,}/g, '\n\n'), per).replace(/\n/g, '\n  ')}`;
  const parts: string[] = [];
  if (course.length) parts.push(`ABOUT THE COURSE (the creator's answers):\n${course.map(line).join('\n')}`);
  if (lesson.length) parts.push(`ABOUT THIS LESSON (the creator's answers):\n${lesson.map(line).join('\n')}`);
  const text = parts.join('\n\n');
  return { text, chars: text.length, cut };
}

/** Cleans the answers an admin saves. Unknown fields are dropped; a required question cannot be skipped. */
export function cleanAnswers(raw: unknown): { ok: true; answers: { lessonId: string; qkey: string; answer: string | null; skipped: boolean; question?: string }[] } | { ok: false; error: string } {
  if (!Array.isArray(raw) || !raw.length) return { ok: false, error: 'answers must be a list' };
  if (raw.length > 200) return { ok: false, error: 'Save at most 200 answers at a time.' };
  const out: { lessonId: string; qkey: string; answer: string | null; skipped: boolean; question?: string }[] = [];
  for (const a of raw as any[]) {
    const qkey = typeof a?.qkey === 'string' && /^[\w-]{1,40}$/.test(a.qkey) ? a.qkey : '';
    const lessonId = a?.lessonId == null || a.lessonId === '' ? '' : (typeof a.lessonId === 'string' && /^[\w-]{1,80}$/.test(a.lessonId) ? a.lessonId : null);
    if (!qkey || lessonId === null) return { ok: false, error: 'Each answer needs a valid question key and lesson.' };
    const answer = typeof a.answer === 'string' ? a.answer.replace(/\r\n/g, '\n').slice(0, MAX_ANSWER + 1) : null;
    if (answer && answer.length > MAX_ANSWER) return { ok: false, error: `One answer can hold up to ${MAX_ANSWER.toLocaleString('en-US')} characters. Split a longer source over several questions.` };
    const question = typeof a.question === 'string' ? a.question.trim().slice(0, MAX_QUESTION) : undefined;
    out.push({ lessonId, qkey, answer: answer && answer.trim() ? answer : null, skipped: a?.skipped === true, ...(question ? { question } : {}) });
  }
  return { ok: true, answers: out };
}

/** The questions an AI suggestion may add: cleaned, de-duplicated against what exists, at most 5. */
export function cleanSuggestions(raw: unknown, existing: string[]): string[] {
  const seen = new Set(existing.map(q => q.toLowerCase().replace(/\W+/g, ' ').trim()));
  const out: string[] = [];
  for (const q of Array.isArray(raw) ? raw : []) {
    const s = typeof q === 'string' ? q.replace(/\s+/g, ' ').trim().slice(0, MAX_QUESTION) : '';
    const k = s.toLowerCase().replace(/\W+/g, ' ').trim();
    if (s.length < 12 || !/[?.]$/.test(s) || seen.has(k)) continue;
    seen.add(k); out.push(s);
    if (out.length === 5) break;
  }
  return out;
}

// ---------------------------------------------------------------- drafts
export const DRAFT_STATUS = ['writing', 'review', 'approved', 'rendering', 'published', 'failed', 'rejected', 'superseded'] as const;
export type DraftStatus = typeof DRAFT_STATUS[number];

const MOVES: Record<DraftStatus, DraftStatus[]> = {
  writing: ['review', 'failed'],
  review: ['approved', 'rejected', 'superseded'],
  approved: ['rendering', 'review', 'superseded'],
  rendering: ['published', 'failed'],
  failed: ['writing', 'superseded', 'review'],
  rejected: ['superseded'],
  published: ['superseded'],
  superseded: [],
};
export const canMove = (from: string, to: string) => (MOVES[from as DraftStatus] || []).includes(to as DraftStatus);
export const isActiveDraft = (status: string) => ['writing', 'rendering'].includes(status);

export const MAX_NOTE = 1500;
export const MAX_COMMENT = 1000;
export const MAX_COMMENTS = 20;

export interface SceneComment { scene?: number; sceneId?: string; text: string }
export interface WriteRequest { courseId: string; lessonId: string; note: string; feedback: SceneComment[]; basedOn: string; feedbackIds: string[] }

const id = (v: unknown) => (typeof v === 'string' && /^[\w-]{1,80}$/.test(v) ? v : '');

/** Cleans a "write (or rewrite) this lesson's script" request. */
export function validateWrite(body: any): { ok: true; req: WriteRequest } | { ok: false; error: string } {
  const courseId = id(body?.courseId), lessonId = id(body?.lessonId);
  if (!courseId || !lessonId) return { ok: false, error: 'courseId and lessonId are required' };
  const note = typeof body?.note === 'string' ? body.note.trim() : '';
  if (note.length > MAX_NOTE) return { ok: false, error: `Keep the note under ${MAX_NOTE} characters.` };
  const basedOn = body?.basedOn == null || body.basedOn === '' ? '' : id(body.basedOn);
  if (body?.basedOn && !basedOn) return { ok: false, error: 'basedOn is not a valid draft id' };
  const feedback: SceneComment[] = [];
  if (body?.feedback !== undefined) {
    if (!Array.isArray(body.feedback) || body.feedback.length > MAX_COMMENTS) return { ok: false, error: `Send at most ${MAX_COMMENTS} comments at a time.` };
    for (const c of body.feedback) {
      const text = typeof c?.text === 'string' ? c.text.trim() : '';
      if (!text) continue;
      if (text.length > MAX_COMMENT) return { ok: false, error: `Keep each comment under ${MAX_COMMENT} characters.` };
      const scene = Number.isInteger(c?.scene) && c.scene >= 1 && c.scene <= 60 ? c.scene : undefined;
      const sceneId = typeof c?.sceneId === 'string' && /^[\w-]{1,60}$/.test(c.sceneId) ? c.sceneId : undefined;
      feedback.push({ text, ...(scene ? { scene } : {}), ...(sceneId ? { sceneId } : {}) });
    }
  }
  if (feedback.length && !basedOn) return { ok: false, error: 'Comments are about an existing script: say which draft they are for.' };
  const feedbackIds = (Array.isArray(body?.feedbackIds) ? body.feedbackIds : []).filter((x: unknown) => !!id(x)).slice(0, 50) as string[];
  return { ok: true, req: { courseId, lessonId, note, feedback, basedOn, feedbackIds } };
}

/** Learner feedback turned into scene comments, so "the video said X at 2:10" reaches the scene that said it. */
export function commentsFromLearnerFeedback(items: { message: string; category?: string; chapter_id?: string | null; video_time?: number | null }[], chapters: { id: string; start: number; end: number }[]): SceneComment[] {
  const label: Record<string, string> = { wrong: 'A learner says something is wrong', unclear: 'A learner found this unclear', typo: 'A learner found a typo', audio_video: 'A learner reports an audio or picture problem', idea: 'A learner suggests', love: 'A learner liked this' };
  return items.map(it => {
    const byId = it.chapter_id && chapters.find(c => c.id === it.chapter_id);
    const byTime = !byId && Number.isFinite(it.video_time as number) ? chapters.find(c => (it.video_time as number) >= c.start && (it.video_time as number) < c.end) : null;
    const ch = byId || byTime;
    return { text: `${label[it.category || ''] || 'A learner says'}: ${String(it.message).replace(/\s+/g, ' ').trim().slice(0, 700)}`, ...(ch ? { sceneId: ch.id } : {}) };
  });
}

/** Which scene (1-based) a comment is about: its number, or the position of the scene id in the script. */
export function sceneNumber(c: SceneComment, sceneIds: string[]): number | null {
  if (c.scene && c.scene <= sceneIds.length) return c.scene;
  if (c.sceneId) { const i = sceneIds.indexOf(c.sceneId); if (i >= 0) return i + 1; }
  return null;
}

// ---------------------------------------------------------------- learner feedback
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

/** Plain text a person can read at a glance: "2:10 in 'Offer', a learner says it is unclear". */
export const clock = (s: number | null | undefined) => (Number.isFinite(s as number) ? `${Math.floor((s as number) / 60)}:${String(Math.floor((s as number) % 60)).padStart(2, '0')}` : '');
