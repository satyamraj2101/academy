// What a student sees of the AI study aids: the hint ladder, "Why?", the recap and "Last time", and that every one of them hides itself when nothing is approved.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

const events = vi.hoisted(() => ({ list: [] as any[] }));
vi.mock('../academy/api', () => ({ academyAPI: { studyAids: { get: vi.fn(), event: (b: any) => { events.list.push(b); return Promise.resolve({}); } } } }));
import { CheckpointHint, WhyExplanation, LessonRecap, LastTimeCard } from '../components/studyAids/StudyAidParts';
import { NO_AIDS, readStudyAids, nextHintStage, hintButtonLabel, visibleAtStage, onAskSoomy, canAskSoomy, askSoomy, AI_LABEL } from '../lib/studyAids';

afterEach(() => { cleanup(); events.list.length = 0; });
const aids = readStudyAids({ success: true, recap: ['One', 'Two', 'Three'], recall: [{ id: 'r1', question: 'What limits liability?', options: ['A cap', 'A date'], answer: 0, why: 'A cap limits it.' }],
  hints: { s1: { id: 'h1', steps: ['First nudge.', 'Second nudge.'] } }, lastTime: { lessonId: 'L0', title: 'Last lesson', points: ['Earlier point'] } });

describe('the hint ladder', () => {
  it('goes hint 1, hint 2, the answer, and stops', () => {
    let s: 0 | 1 | 2 | 3 = 0; const seen: string[] = [];
    for (let i = 0; i < 5; i++) { seen.push(hintButtonLabel(s)); s = nextHintStage(s); }
    expect(seen).toEqual(['Need a hint?', 'Another hint', 'Show me the answer', '', '']);
    const h = { steps: ['a', 'b'] as [string, string] };
    expect(visibleAtStage(h, 'ANS', 0)).toEqual({ steps: [], answer: null });
    expect(visibleAtStage(h, 'ANS', 1)).toEqual({ steps: ['a'], answer: null });
    expect(visibleAtStage(h, 'ANS', 2)).toEqual({ steps: ['a', 'b'], answer: null });
    expect(visibleAtStage(h, 'ANS', 3)).toEqual({ steps: ['a', 'b'], answer: 'ANS' });
  });

  it('on screen: the answer is never in the page until the third tap, and each step is recorded', () => {
    render(<CheckpointHint aids={aids} sceneId="s1" answerText="The secret answer" lessonId="L1" />);
    expect(document.body.textContent).not.toContain('First nudge');
    fireEvent.click(screen.getByRole('button', { name: 'Need a hint?' }));
    expect(screen.getByText(/First nudge/)).toBeTruthy();
    expect(document.body.textContent).not.toContain('Second nudge');
    fireEvent.click(screen.getByRole('button', { name: 'Another hint' }));
    expect(screen.getByText(/Second nudge/)).toBeTruthy();
    expect(document.body.textContent).not.toContain('The secret answer');
    fireEvent.click(screen.getByRole('button', { name: 'Show me the answer' }));
    expect(document.body.textContent).toContain('The secret answer');
    expect(screen.queryByRole('button', { name: /hint|answer/i })).toBeNull();
    expect(events.list.map(e => e.event)).toEqual(['hint_step', 'hint_step', 'hint_answer']);
    expect(document.body.textContent).toContain(AI_LABEL);
  });

  it('a checkpoint with no approved hint shows nothing at all', () => {
    const { container } = render(<CheckpointHint aids={aids} sceneId="other" answerText="x" lessonId="L1" />);
    expect(container.innerHTML).toBe('');
    const none = render(<CheckpointHint aids={NO_AIDS} sceneId="s1" answerText="x" lessonId="L1" />);
    expect(none.container.innerHTML).toBe('');
  });
});

describe('Why?', () => {
  it('hides when there is no approved explanation; otherwise opens on tap, labelled as AI, with its citation', () => {
    expect(render(<WhyExplanation aid={null} questionText="q" />).container.innerHTML).toBe('');
    cleanup();
    render(<WhyExplanation aid={{ id: 'e1', text: 'Because a cap limits what is owed.', section: 'Liability caps' }} questionText="What does a cap do?" lessonId="L1" />);
    expect(document.body.textContent).not.toContain('Because a cap');
    fireEvent.click(screen.getByRole('button', { name: 'Why?' }));
    expect(screen.getByText(/Because a cap/)).toBeTruthy();
    expect(document.body.textContent).toContain('Liability caps');
    expect(document.body.textContent).toContain(AI_LABEL);
    expect(events.list[0]).toMatchObject({ event: 'why_open', aidId: 'e1' });
  });

  it('"Still confused? Ask Soomy" shows only where a panel can take the question, and hands the question over', () => {
    const aid = { id: 'e1', text: 'Because a cap limits what is owed.' };
    render(<WhyExplanation aid={aid} questionText="What does a cap do?" />);
    fireEvent.click(screen.getByRole('button', { name: 'Why?' }));
    expect(screen.queryByText('Still confused? Ask Soomy')).toBeNull();
    cleanup();
    const got: any[] = []; const off = onAskSoomy(d => got.push(d));
    expect(canAskSoomy()).toBe(true);
    render(<WhyExplanation aid={aid} questionText="What does a cap do?" lessonId="L1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Why?' }));
    fireEvent.click(screen.getByText('Still confused? Ask Soomy'));
    expect(got).toEqual([{ question: 'What does a cap do?', lessonId: 'L1', from: 'quiz-why' }]);
    off(); expect(canAskSoomy()).toBe(false); expect(askSoomy({ question: 'x', from: 'quiz-why' })).toBe(false);
  });
});

describe('recap, recall and "Last time"', () => {
  it('show the approved recap and two-question check; a recall answer is marked and stored for the review queue', () => {
    render(<LessonRecap aids={aids} lessonId="L1" />);
    expect(screen.getByText('One')).toBeTruthy();
    expect(document.body.textContent).toContain('not graded');
    expect(document.body.textContent).toContain(AI_LABEL);
    fireEvent.click(screen.getByRole('button', { name: 'A date' }));
    expect(screen.getByText(/Not quite/)).toBeTruthy();
    expect(events.list[0]).toMatchObject({ event: 'recall_answer', aidId: 'r1', detail: { choice: 1, correct: false } });
    fireEvent.click(screen.getByRole('button', { name: 'A cap' }));   // already answered: ignored
    expect(events.list).toHaveLength(1);
  });

  it('"Last time" shows the previous lesson recap', () => {
    render(<LastTimeCard aids={aids} />);
    expect(screen.getByText(/Last time: Last lesson/)).toBeTruthy();
    expect(screen.getByText('Earlier point')).toBeTruthy();
  });

  it('everything hides when nothing is approved, and a broken server answer is treated as nothing', () => {
    for (const a of [NO_AIDS, readStudyAids(null), readStudyAids({ success: false }), readStudyAids({ success: true, recap: ['only one'], recall: [{ id: 'x', question: 'q', options: ['a'], answer: 0 }], hints: { s: { id: 'h', steps: ['one'] } } })]) {
      expect(render(<><LessonRecap aids={a} lessonId="L" /><LastTimeCard aids={a} /><CheckpointHint aids={a} sceneId="s" answerText="x" lessonId="L" /></>).container.innerHTML).toBe('');
      cleanup();
    }
  });
});
