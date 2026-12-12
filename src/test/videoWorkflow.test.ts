import { describe, it, expect } from 'vitest';
import {
  COURSE_QUESTIONS, LESSON_QUESTIONS, BRIEF_BUDGET, MAX_ANSWER, briefProgress, blockingOf, briefText, cleanAnswers, cleanSuggestions,
  canMove, isActiveDraft, validateWrite, commentsFromLearnerFeedback, sceneNumber, validateFeedback, clock, type BriefRow,
} from '../../functions/api/admin/academy/_videoWorkflow';

const row = (over: Partial<BriefRow> = {}): BriefRow => ({ lesson_id: '', qkey: 'audience', question: 'Who is this for?', answer: null, skipped: 0, required: 0, ...over });

describe('the standard questions', () => {
  it('ask the three things that decide who the video speaks to as required, and nothing else', () => {
    expect(COURSE_QUESTIONS.filter(q => q.required).map(q => q.key)).toEqual(['audience', 'outcome', 'level']);
    expect(LESSON_QUESTIONS.some(q => q.required)).toBe(false);
    const keys = [...COURSE_QUESTIONS, ...LESSON_QUESTIONS].map(q => q.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('briefProgress', () => {
  it('counts answered, skipped and the required ones that are still missing', () => {
    const rows = [
      row({ qkey: 'audience', required: 1, answer: 'Contract analysts' }),
      row({ qkey: 'outcome', required: 1, answer: '   ' }),
      row({ qkey: 'tone', skipped: 1 }),
      row({ qkey: 'must' }),
      row({ lesson_id: 'l1', qkey: 'takeaway', answer: 'Offer, acceptance' }),
    ];
    const p = briefProgress(rows);
    expect(p).toMatchObject({ total: 5, answered: 3, unanswered: 2, required: 2, requiredAnswered: 1, courseAnswered: 2, courseTotal: 4 });
    expect(p.missingRequired.map(m => m.qkey)).toEqual(['outcome']);
  });
  it('does not let a required question count as done by being skipped', () => {
    expect(briefProgress([row({ required: 1, skipped: 1 })]).requiredAnswered).toBe(0);
    expect(briefProgress([row({ required: 1, skipped: 1 })]).answered).toBe(0);
  });
});

describe('briefText', () => {
  const rows = [
    row({ qkey: 'audience', question: 'Who is it for?', answer: 'Junior contract analysts in India' }),
    row({ lesson_id: 'l1', qkey: 'example', question: 'One real example?', answer: 'Acme Foods renews a supplier contract for 12 months' }),
    row({ lesson_id: 'l2', qkey: 'example', question: 'One real example?', answer: 'Only about lesson two' }),
    row({ qkey: 'tone', question: 'Tone?', answer: '' }),
  ];
  it('gives the course answers and only this lesson\'s answers, never another lesson\'s or an empty one', () => {
    const { text, cut } = briefText(rows, 'l1');
    expect(text).toContain('ABOUT THE COURSE');
    expect(text).toContain('Junior contract analysts in India');
    expect(text).toContain('ABOUT THIS LESSON');
    expect(text).toContain('Acme Foods renews');
    expect(text).not.toContain('Only about lesson two');
    expect(text).not.toContain('Tone?');
    expect(cut).toBe(false);
  });
  it('is empty when nothing was answered', () => { expect(briefText([row()], 'l1')).toEqual({ text: '', chars: 0, cut: false }); });
  it('stays inside the budget however much was pasted, and says it cut', () => {
    const big = [row({ qkey: 'sources', question: 'Sources?', answer: 'x'.repeat(30_000) }), row({ lesson_id: 'l1', qkey: 'example', question: 'Example?', answer: 'y'.repeat(30_000) })];
    const r = briefText(big, 'l1');
    expect(r.cut).toBe(true);
    expect(r.chars).toBeLessThan(BRIEF_BUDGET + 600);
    expect(r.text).toContain('x'.repeat(50));
    expect(r.text).toContain('y'.repeat(50));
  });
});

describe('cleanAnswers', () => {
  it('keeps valid answers, turns blanks into null, and treats a missing lesson as course-wide', () => {
    const r = cleanAnswers([{ qkey: 'audience', answer: 'Analysts' }, { lessonId: 'l1', qkey: 'takeaway', answer: '  ' }, { qkey: 'tone', skipped: true, evil: 'x' }]);
    expect(r).toEqual({ ok: true, answers: [{ lessonId: '', qkey: 'audience', answer: 'Analysts', skipped: false }, { lessonId: 'l1', qkey: 'takeaway', answer: null, skipped: false }, { lessonId: '', qkey: 'tone', answer: null, skipped: true }] });
  });
  it('refuses bad keys, too many answers and answers that are too long', () => {
    expect(cleanAnswers([])).toMatchObject({ ok: false });
    expect(cleanAnswers([{ qkey: 'bad key!', answer: 'x' }])).toMatchObject({ ok: false });
    expect(cleanAnswers([{ qkey: 'a', lessonId: '../x', answer: 'x' }])).toMatchObject({ ok: false });
    expect(cleanAnswers(Array.from({ length: 201 }, () => ({ qkey: 'a', answer: 'x' })))).toMatchObject({ ok: false });
    const long = cleanAnswers([{ qkey: 'sources', answer: 'z'.repeat(MAX_ANSWER + 1) }]);
    expect(long).toMatchObject({ ok: false });
    expect((long as any).error).toMatch(/20,000/);
    expect(cleanAnswers([{ qkey: 'sources', answer: 'z'.repeat(MAX_ANSWER) }])).toMatchObject({ ok: true });
  });
});

describe('cleanSuggestions', () => {
  it('keeps real questions, drops duplicates, fragments and non-strings, and stops at five', () => {
    const out = cleanSuggestions(['What is the single biggest risk a beginner misses here?', 'what is the single biggest risk a beginner misses here?', 'short', 42, 'No question mark and long enough to look real', ...Array.from({ length: 8 }, (_, i) => `Which example number ${i} would you use in this lesson?`)], ['Who is it for?']);
    expect(out.length).toBe(5);
    expect(out[0]).toMatch(/biggest risk/);
    expect(new Set(out).size).toBe(5);
  });
  it('does not repeat a question that already exists', () => {
    expect(cleanSuggestions(['Who is it for?', 'What should they remember afterwards?'], ['Who is it for?'])).toEqual(['What should they remember afterwards?']);
  });
});

describe('the draft states', () => {
  it('allows the working order and nothing that skips the review', () => {
    expect(canMove('writing', 'review')).toBe(true);
    expect(canMove('review', 'approved')).toBe(true);
    expect(canMove('approved', 'rendering')).toBe(true);
    expect(canMove('rendering', 'published')).toBe(true);
    expect(canMove('writing', 'approved')).toBe(false);
    expect(canMove('review', 'rendering')).toBe(false);
    expect(canMove('review', 'published')).toBe(false);
    expect(canMove('superseded', 'review')).toBe(false);
    expect(canMove('nonsense', 'review')).toBe(false);
  });
  it('lets a failed draft be retried and an approved one go back to review', () => {
    expect(canMove('failed', 'writing')).toBe(true);
    expect(canMove('approved', 'review')).toBe(true);
  });
  it('knows which states mean a job is working on it', () => {
    expect(isActiveDraft('writing')).toBe(true);
    expect(isActiveDraft('rendering')).toBe(true);
    expect(isActiveDraft('review')).toBe(false);
  });
});

describe('validateWrite', () => {
  it('accepts a first request with only a note', () => {
    expect(validateWrite({ courseId: 'c1', lessonId: 'l1', note: '  focus on risk  ' })).toEqual({ ok: true, req: { courseId: 'c1', lessonId: 'l1', note: 'focus on risk', feedback: [], basedOn: '', feedbackIds: [] } });
  });
  it('accepts comments on scenes of an existing draft, dropping empty ones', () => {
    const r = validateWrite({ courseId: 'c1', lessonId: 'l1', basedOn: 'd1', feedback: [{ scene: 3, text: 'Use a clearer example' }, { text: '   ' }, { sceneId: 's4-define', text: 'Too fast' }] });
    expect(r).toMatchObject({ ok: true });
    expect((r as any).req.feedback).toEqual([{ text: 'Use a clearer example', scene: 3 }, { text: 'Too fast', sceneId: 's4-define' }]);
  });
  it('refuses comments with no draft to apply them to, and oversized or malformed input', () => {
    expect(validateWrite({ courseId: 'c1', lessonId: 'l1', feedback: [{ scene: 1, text: 'x' }] })).toMatchObject({ ok: false });
    expect(validateWrite({ courseId: '', lessonId: 'l1' })).toMatchObject({ ok: false });
    expect(validateWrite({ courseId: 'c1', lessonId: 'l1', note: 'n'.repeat(1501) })).toMatchObject({ ok: false });
    expect(validateWrite({ courseId: 'c1', lessonId: 'l1', basedOn: 'd1', feedback: [{ scene: 1, text: 'c'.repeat(1001) }] })).toMatchObject({ ok: false });
    expect(validateWrite({ courseId: 'c1', lessonId: 'l1', basedOn: 'd1', feedback: Array.from({ length: 21 }, () => ({ scene: 1, text: 'x' })) })).toMatchObject({ ok: false });
    expect(validateWrite({ courseId: 'c1', lessonId: 'l1', basedOn: '../d' })).toMatchObject({ ok: false });
  });
});

describe('learner feedback to scene comments', () => {
  const chapters = [{ id: 's1-hook', start: 0, end: 30 }, { id: 's2-define', start: 30, end: 75 }, { id: 's3-steps', start: 75, end: 140 }];
  it('finds the scene by its id, or by the moment when the id is missing', () => {
    const c = commentsFromLearnerFeedback([
      { message: 'The second step is wrong', category: 'wrong', chapter_id: 's3-steps' },
      { message: 'I did not get this', category: 'unclear', video_time: 40 },
      { message: 'General thought', category: 'idea' },
    ], chapters);
    expect(c[0]).toEqual({ text: 'A learner says something is wrong: The second step is wrong', sceneId: 's3-steps' });
    expect(c[1].sceneId).toBe('s2-define');
    expect(c[2].sceneId).toBeUndefined();
  });
  it('turns a comment into a scene number', () => {
    const ids = ['s1-hook', 's2-define', 's3-steps'];
    expect(sceneNumber({ text: 'x', scene: 2 }, ids)).toBe(2);
    expect(sceneNumber({ text: 'x', sceneId: 's3-steps' }, ids)).toBe(3);
    expect(sceneNumber({ text: 'x', sceneId: 'gone' }, ids)).toBeNull();
    expect(sceneNumber({ text: 'x', scene: 9 }, ids)).toBeNull();
  });
});

describe('validateFeedback (what a learner sends)', () => {
  it('accepts a normal message and attaches the moment', () => {
    expect(validateFeedback({ lessonId: 'l1', category: 'unclear', message: ' I did not understand the 3rd step ', videoTime: 130.456, chapterId: 's3-steps', rating: 2 })).toEqual({ ok: true, fb: { lessonId: 'l1', videoId: '', chapterId: 's3-steps', videoTime: 130.5, category: 'unclear', rating: 2, message: 'I did not understand the 3rd step' } });
  });
  it('refuses an empty message, an unknown category, an overlong message, and ignores a bad moment or rating', () => {
    expect(validateFeedback({ lessonId: 'l1', category: 'unclear', message: '  ' })).toMatchObject({ ok: false });
    expect(validateFeedback({ lessonId: 'l1', category: 'rude', message: 'x' })).toMatchObject({ ok: false });
    expect(validateFeedback({ lessonId: 'l1', category: 'idea', message: 'x'.repeat(2001) })).toMatchObject({ ok: false });
    expect(validateFeedback({ category: 'idea', message: 'x' })).toMatchObject({ ok: false });
    const r = validateFeedback({ lessonId: 'l1', category: 'idea', message: 'ok', videoTime: -5, rating: 9, chapterId: '<script>' }) as any;
    expect(r.fb).toMatchObject({ videoTime: null, rating: null, chapterId: '' });
  });
  it('shows a moment as minutes and seconds', () => { expect(clock(130)).toBe('2:10'); expect(clock(5)).toBe('0:05'); expect(clock(null)).toBe(''); });
});

describe('scripts the writer could not finish', () => {
  const flag = (text: string, level = 'block') => ({ level, text });
  it('blocks approval while a blocking flag is open, and lets it go once a person dismisses it', () => {
    const review = { flags: [flag('scene 3: counts to sixth'), flag('short lesson', 'info'), flag('check this', 'warn')] };
    expect(blockingOf(review)).toEqual(['scene 3: counts to sixth']);
    expect(blockingOf({ ...review, dismissed: ['scene 3: counts to sixth'] })).toEqual([]);
  });
  it('treats a draft with no review, or no flags, as free to approve', () => {
    expect(blockingOf(null)).toEqual([]); expect(blockingOf({})).toEqual([]); expect(blockingOf({ flags: 'x', dismissed: 5 })).toEqual([]);
  });
});
