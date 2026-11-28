import { describe, it, expect } from 'vitest';
import { questionProblems, withQuestion, removeOption } from '../lib/videoQuestions';

const video = JSON.stringify({
  v: 1, videoId: 'v1', title: 'T', src: '/api/assets/a.mp4', duration: 100, chapters: [{ id: 'c1', title: 'A', start: 0, end: 100 }],
  checkpoints: [
    { sceneId: 'q1', question: 'Old?', options: ['a', 'b', 'c'], answer: 1, explanation: 'Because.', pauseAt: 20, revealAt: 25 },
    { sceneId: 'q2', question: 'Other?', options: ['x', 'y'], answer: 0, pauseAt: 60, revealAt: 65 },
  ],
});

describe('questionProblems', () => {
  const ok = { question: 'What?', options: ['one', 'two'], answer: 0 };
  it('accepts a good question', () => expect(questionProblems(ok)).toEqual([]));
  it('asks for the question, enough options, text in each, no duplicates, and a marked answer', () => {
    expect(questionProblems({ ...ok, question: '  ' })).toContain('Write the question.');
    expect(questionProblems({ ...ok, options: ['only'] , answer: 0 })).toContain('Give at least 2 options.');
    expect(questionProblems({ ...ok, options: ['one', ''] })).toContain('Every option needs text.');
    expect(questionProblems({ ...ok, options: ['Same', 'same'] })).toContain('Two options are the same.');
    expect(questionProblems({ ...ok, answer: -1 })).toContain('Mark which option is right.');
    expect(questionProblems({ ...ok, answer: 5 })).toContain('Mark which option is right.');
    expect(questionProblems({ ...ok, options: ['1', '2', '3', '4', '5', '6', '7'] })).toContain('Use at most 6 options.');
  });
});

describe('withQuestion', () => {
  it('changes only the chosen question and leaves the rest of the video alone', () => {
    const next = JSON.parse(withQuestion(video, 'q1', { question: 'New?', options: ['p', 'q'], answer: 0, explanation: 'Now.' }));
    expect(next.checkpoints[0]).toMatchObject({ sceneId: 'q1', question: 'New?', options: ['p', 'q'], answer: 0, explanation: 'Now.', pauseAt: 20, revealAt: 25 });
    expect(next.checkpoints[1]).toEqual(JSON.parse(video).checkpoints[1]);
    expect(next.src).toBe('/api/assets/a.mp4');
    expect(next.chapters).toEqual(JSON.parse(video).chapters);
  });
  it('stores an empty explanation as none and keeps the timing', () => {
    const next = JSON.parse(withQuestion(video, 'q2', { question: 'Other?', options: ['x', 'y'], answer: 1, explanation: null }));
    expect(next.checkpoints[1].explanation).toBeNull();
    expect(next.checkpoints[1].pauseAt).toBe(60);
  });
  it('ignores an unknown question id', () => {
    expect(JSON.parse(withQuestion(video, 'nope', { question: 'x', options: ['a', 'b'], answer: 0 })).checkpoints).toEqual(JSON.parse(video).checkpoints);
  });
});

describe('removeOption', () => {
  it('keeps the right answer on the same option when an earlier option goes', () => expect(removeOption(['a', 'b', 'c'], 2, 0)).toEqual({ options: ['b', 'c'], answer: 1 }));
  it('keeps the answer when a later option goes', () => expect(removeOption(['a', 'b', 'c'], 0, 2)).toEqual({ options: ['a', 'b'], answer: 0 }));
  it('clears the answer when the right option itself goes', () => expect(removeOption(['a', 'b', 'c'], 1, 1)).toEqual({ options: ['a', 'c'], answer: -1 }));
});
