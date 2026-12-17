import { describe, it, expect } from 'vitest';
import { lessonStatus, clock, requirementsOf, lessonBlockers, canCompleteLesson, lessonAvailable, firstOpenLesson, progressParts, lessonPercent, type LessonState } from '../../functions/api/academy/_lessonCompletion';

const video = (over: Record<string, unknown> = {}) => JSON.stringify({
  v: 1, videoId: 'vid-1', title: 'Intro', src: '/api/assets/a.mp4', duration: 100, stations: [], chapters: [{ id: 'c1', title: 'A', start: 0, end: 100 }],
  checkpoints: [{ sceneId: 'q1', question: 'Q1', options: ['a', 'b'], answer: 0, pauseAt: 20, revealAt: 25 }, { sceneId: 'q2', question: 'Q2', options: ['a', 'b'], answer: 1, pauseAt: 60, revealAt: 65 }],
  ...over,
});
const exercise = JSON.stringify({ v: 1, exerciseId: 'ex-1', kind: 'order', title: 'Order', prompt: 'Order them', explanation: '', required: false, items: [{ id: 'a', text: 'One' }, { id: 'b', text: 'Two' }] });
const sections = [
  { section_type: 'interactive_video', content: video(), is_mandatory: 1 },
  { section_type: 'markdown', content: '## Notes' },
  { section_type: 'exercise', content: exercise },
  { section_type: 'quiz', content: JSON.stringify({ quizId: 'quiz-1' }) },
  { section_type: 'assignment', content: JSON.stringify({ assignmentId: 'asn-1' }) },
];
const empty: LessonState = { videos: {}, completedExerciseIds: [], passedQuizIds: [], submittedAssignmentIds: [], knowledgeCheck: 'none' };
const done: LessonState = {
  videos: { 'vid-1': { completed: true, watchedFraction: 1, answeredIds: ['q1', 'q2'] } },
  completedExerciseIds: ['ex-1'], passedQuizIds: ['quiz-1'], submittedAssignmentIds: ['asn-1'], knowledgeCheck: 'none',
};

describe('requirementsOf', () => {
  it('lists the video, its questions, exercises, quizzes and assignments, and ignores plain text', () => {
    const r = requirementsOf(sections);
    expect(r.videos).toEqual([{ videoId: 'vid-1', title: 'Intro', watchRequired: true, checkpointIds: ['q1', 'q2'] }]);
    expect(r.exercises.map(e => e.exerciseId)).toEqual(['ex-1']);
    expect(r.quizIds).toEqual(['quiz-1']);
    expect(r.assignmentIds).toEqual(['asn-1']);
  });
  it('treats every exercise as required, even one stored as practice', () => {
    expect(requirementsOf([{ section_type: 'exercise', content: exercise }]).exercises).toHaveLength(1);
  });
  it('reads the video as optional only when the author said so, but its questions stay', () => {
    const r = requirementsOf([{ section_type: 'interactive_video', content: video(), is_mandatory: 0 }]);
    expect(r.videos[0].watchRequired).toBe(false);
    expect(r.videos[0].checkpointIds).toHaveLength(2);
    expect(requirementsOf([{ section_type: 'interactive_video', content: video() }]).videos[0].watchRequired).toBe(true);
  });
  it('skips sections that are not usable', () => {
    expect(requirementsOf([{ section_type: 'interactive_video', content: '{bad' }, { section_type: 'exercise', content: '' }, { section_type: 'quiz', content: '{}' }])).toEqual({ videos: [], exercises: [], quizIds: [], assignmentIds: [] });
  });
  it('understands blocks that use `type` instead of `section_type`', () => {
    expect(requirementsOf([{ type: 'quiz', content: JSON.stringify({ quizId: 'q9' }) }]).quizIds).toEqual(['q9']);
  });
});

describe('lessonBlockers', () => {
  const req = requirementsOf(sections);
  it('blocks a lesson with nothing done, and says what is open', () => {
    const b = lessonBlockers(req, empty);
    expect(b.map(x => x.kind)).toEqual(['video', 'questions', 'exercise', 'quiz', 'assignment']);
    expect(b.find(x => x.kind === 'questions')).toMatchObject({ remaining: 2, message: 'Answer 2 questions in the video.' });
    expect(canCompleteLesson(req, empty)).toBe(false);
  });
  it('opens when everything is done', () => {
    expect(lessonBlockers(req, done)).toEqual([]);
    expect(canCompleteLesson(req, done)).toBe(true);
  });
  it('is not satisfied by watching alone: every video question must be answered', () => {
    const watchedOnly = { ...done, videos: { 'vid-1': { completed: false, watchedFraction: 1, answeredIds: ['q1'] } } };
    const b = lessonBlockers(req, watchedOnly);
    expect(b.map(x => x.kind)).toEqual(['questions']);
    expect(b[0].remaining).toBe(1);
    expect(b[0].message).toBe('Answer 1 question in the video.');
  });
  it('is not satisfied by answering alone: a mandatory video must be watched', () => {
    const answeredOnly = { ...done, videos: { 'vid-1': { completed: false, watchedFraction: 0.4, answeredIds: ['q1', 'q2'] } } };
    expect(lessonBlockers(req, answeredOnly).map(x => x.kind)).toEqual(['video']);
  });
  it('accepts 90% watched as watched', () => {
    const ninety = { ...done, videos: { 'vid-1': { completed: false, watchedFraction: 0.9, answeredIds: ['q1', 'q2'] } } };
    expect(lessonBlockers(req, ninety)).toEqual([]);
  });
  it('still asks for the questions when the video itself is optional', () => {
    const optional = requirementsOf([{ section_type: 'interactive_video', content: video(), is_mandatory: 0 }]);
    expect(lessonBlockers(optional, empty).map(x => x.kind)).toEqual(['questions']);
    expect(lessonBlockers(optional, { ...empty, videos: { 'vid-1': { completed: false, watchedFraction: 0, answeredIds: ['q1', 'q2'] } } })).toEqual([]);
  });
  it('needs the exercise, the quiz and the assignment one by one', () => {
    expect(lessonBlockers(req, { ...done, completedExerciseIds: [] }).map(x => x.kind)).toEqual(['exercise']);
    expect(lessonBlockers(req, { ...done, passedQuizIds: [] }).map(x => x.kind)).toEqual(['quiz']);
    expect(lessonBlockers(req, { ...done, submittedAssignmentIds: [] }).map(x => x.kind)).toEqual(['assignment']);
  });
  it('needs an answered knowledge check when the lesson has one', () => {
    expect(lessonBlockers(req, { ...done, knowledgeCheck: 'open' }).map(x => x.kind)).toEqual(['knowledge_check']);
    expect(lessonBlockers(req, { ...done, knowledgeCheck: 'answered' })).toEqual([]);
  });
  it('lets a lesson with nothing to do be completed', () => {
    expect(canCompleteLesson(requirementsOf([{ section_type: 'markdown', content: 'Hello' }]), empty)).toBe(true);
  });
  it('uses plain singular and plural wording', () => {
    const two = requirementsOf([{ section_type: 'quiz', content: JSON.stringify({ quizId: 'a' }) }, { section_type: 'quiz', content: JSON.stringify({ quizId: 'b' }) }]);
    expect(lessonBlockers(two, empty)[0].message).toBe('Pass 2 quizzes.');
    expect(lessonBlockers(requirementsOf([{ section_type: 'exercise', content: exercise }]), empty)[0].message).toBe('Finish 1 exercise.');
  });
});

describe('lessons open in order', () => {
  const lessons = [{ id: 'a', completed: true }, { id: 'b', completed: false }, { id: 'c', completed: false }, { id: 'd', completed: false, isPreview: true }];
  it('opens the first lesson, the next open one, and completed ones', () => {
    expect(lessonAvailable(lessons, 'a')).toBe(true);
    expect(lessonAvailable(lessons, 'b')).toBe(true);
  });
  it('keeps later lessons closed until the one before is complete', () => {
    expect(lessonAvailable(lessons, 'c')).toBe(false);
  });
  it('always opens a free preview and a lesson that was already completed', () => {
    expect(lessonAvailable(lessons, 'd')).toBe(true);
    expect(lessonAvailable([{ id: 'a', completed: false }, { id: 'b', completed: true }], 'b')).toBe(true);
  });
  it('opens the next lesson the moment the current one is complete', () => {
    expect(lessonAvailable(lessons.map(l => (l.id === 'b' ? { ...l, completed: true } : l)), 'c')).toBe(true);
  });
  it('does not open a lesson that is not in the course', () => {
    expect(lessonAvailable(lessons, 'zzz')).toBe(false);
  });
  it('finds the first lesson still open', () => {
    expect(firstOpenLesson(lessons)).toBe('b');
    expect(firstOpenLesson([{ id: 'a', completed: true }])).toBeNull();
  });
});

describe('the lesson ring', () => {
  const req = requirementsOf(sections);
  it('is empty for a lesson that was only started', () => {
    expect(lessonPercent(progressParts(req, empty), false)).toBe(0);
  });
  it('counts a partly watched video fractionally, relative to the 90% that is needed', () => {
    const half = { ...empty, videos: { 'vid-1': { completed: false, watchedFraction: 0.45, answeredIds: [] } } };
    const parts = progressParts(req, half);
    expect(parts.find(p => p.key === 'video')?.done).toBeCloseTo(0.5);
  });
  it('weighs every part the same', () => {
    const parts = progressParts(req, { ...empty, completedExerciseIds: ['ex-1'] });
    expect(parts.map(p => p.key)).toEqual(['video', 'questions', 'exercises', 'quizzes', 'assignments']);
    expect(lessonPercent(parts, false)).toBe(20);
  });
  it('adds the notes as one more part when reading is known', () => {
    const parts = progressParts(req, empty, 0.5);
    expect(parts.map(p => p.key)).toContain('notes');
    expect(parts.find(p => p.key === 'notes')?.done).toBe(0.5);
    expect(progressParts(req, empty, null).some(p => p.key === 'notes')).toBe(false);
  });
  it('stops at 99 until the lesson is marked complete, then shows 100', () => {
    expect(lessonPercent(progressParts(req, done, 1), false)).toBe(99);
    expect(lessonPercent(progressParts(req, done, 1), true)).toBe(100);
  });
  it('is 100 when only the click is left, so the ring never sits at 99 next to a ready button', () => {
    expect(lessonPercent(progressParts(req, done, 0.3), false, { ready: true })).toBe(100);
  });
  it('does not let unread notes hold the ring back', () => {
    expect(lessonPercent(progressParts(req, done, 0), false, { waitFraction: 1 })).toBe(99);
  });
  it('rounds down, so 99.6% never shows as a finish', () => {
    expect(lessonPercent([{ key: 'video', label: 'v', done: 0.996, total: 1 }], false)).toBe(99);
  });
  it('counts the minimum-time wait as a part while the gate is closed, and alone for a lesson with nothing else', () => {
    expect(lessonPercent([], false, { waitFraction: 0.5 })).toBe(50);
    const k = progressParts(req, done, null).length;
    expect(lessonPercent(progressParts(req, done, null), false, { waitFraction: 0.5 })).toBe(Math.floor(((k + 0.5) / (k + 1)) * 100));
  });
  it('is 100 for a completed lesson with nothing measurable and 0 for an open one', () => {
    expect(lessonPercent([], true)).toBe(100);
    expect(lessonPercent([], false)).toBe(0);
  });
  it('shows the knowledge check as a part', () => {
    expect(progressParts(requirementsOf([]), { ...empty, knowledgeCheck: 'open' })).toEqual([{ key: 'check', label: 'Answer the knowledge check', done: 0, total: 1 }]);
  });
});

describe('lessonStatus: one answer for heading, ring, button and hint', () => {
  it('is complete, checking, open, waiting or ready in that order of precedence', () => {
    expect(lessonStatus({ completed: true, checking: true, blockers: 2, waitSeconds: 9 })).toBe('complete');
    expect(lessonStatus({ completed: false, checking: true, blockers: 0, waitSeconds: 0 })).toBe('checking');
    expect(lessonStatus({ completed: false, checking: false, blockers: 1, waitSeconds: 9 })).toBe('open');
    expect(lessonStatus({ completed: false, checking: false, blockers: 0, waitSeconds: 9 })).toBe('waiting');
    expect(lessonStatus({ completed: false, checking: false, blockers: 0, waitSeconds: 0 })).toBe('ready');
  });
  it('writes the time gate as m:ss', () => {
    expect(clock(45)).toBe('0:45');
    expect(clock(61.2)).toBe('1:02');
    expect(clock(-3)).toBe('0:00');
  });
});
