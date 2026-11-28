import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { isAnswered, answeredCount } from '../lib/quizFlow';

const api = vi.hoisted(() => ({
  get: vi.fn(), start: vi.fn(), submit: vi.fn(),
}));
vi.mock('../academy/api', () => ({ academyAPI: { quizzes: api } }));
vi.mock('../lib/toast', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { QuizRunner } from '../components/quiz/QuizRunner';

const questions = [
  { id: 'a', question_text: 'How many stages?', question_type: 'mcq', options: ['Four', 'Six', 'Ten'] },
  { id: 'b', question_text: 'Pick all that apply', question_type: 'multi_select', options: ['Draft', 'Sign', 'Bake'] },
  { id: 'c', question_text: 'Explain renewal', question_type: 'short_answer', options: [] },
];

afterEach(cleanup);
beforeEach(() => {
  Object.values(api).forEach(f => f.mockReset());
  api.get.mockResolvedValue({ quiz: { id: 'q1', title: 'Lifecycle check', passing_score: 70, course_id: 'c1' }, questions });
  api.start.mockResolvedValue({ sessionId: 's1' });
  api.submit.mockResolvedValue({ score: 100, passed: true, review: [] });
});

describe('quiz flow rules', () => {
  it('knows when a question is answered, for each kind', () => {
    expect(isAnswered({ id: 'a' }, 'Six')).toBe(true);
    expect(isAnswered({ id: 'a' }, '')).toBe(false);
    expect(isAnswered({ id: 'a' }, undefined)).toBe(false);
    expect(isAnswered({ id: 'b', question_type: 'multi_select' }, [])).toBe(false);
    expect(isAnswered({ id: 'b', question_type: 'multi_select' }, ['x'])).toBe(true);
    expect(isAnswered({ id: 'c', question_type: 'short_answer' }, '   ')).toBe(false);
    expect(isAnswered({ id: 'c', question_type: 'short_answer' }, 'Because')).toBe(true);
  });
  it('counts what is answered', () => {
    expect(answeredCount(questions, { a: 'Six', b: [], c: 'x' })).toBe(2);
  });
});

describe('QuizRunner', () => {
  const setup = async () => {
    const props = { quizId: 'q1', onBack: vi.fn(), onReturn: vi.fn() };
    render(<QuizRunner {...props} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start quiz' }));
    await screen.findByText('Question 1 of 3');
    return props;
  };

  it('shows one question at a time, and Next waits for an answer', async () => {
    await setup();
    expect(screen.getByRole('heading', { name: 'How many stages?' })).toBeTruthy();
    expect(screen.queryByText('Pick all that apply')).toBeNull(); // the others are not on the page yet
    const next = screen.getByRole('button', { name: /Next/ }) as HTMLButtonElement;
    expect(next.disabled).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: /Six/ }));
    expect(next.disabled).toBe(false);
    fireEvent.click(next);
    expect(screen.getByText('Question 2 of 3')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Pick all that apply' })).toBeTruthy();
  });

  it('goes back without losing an answer, and shows the letters A to C', async () => {
    await setup();
    expect(screen.getAllByText(/^[ABC]$/).map(e => e.textContent)).toEqual(['A', 'B', 'C']);
    fireEvent.click(screen.getByRole('radio', { name: /Six/ }));
    fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    expect(screen.getByRole('radio', { name: /Six/ }).getAttribute('aria-checked')).toBe('true');
  });

  it('answers with the keyboard letters', async () => {
    await setup();
    fireEvent.keyDown(screen.getByRole('radiogroup'), { key: 'c' });
    expect(screen.getByRole('radio', { name: /Ten/ }).getAttribute('aria-checked')).toBe('true');
  });

  it('ends with a summary, will not submit while something is open, then submits everything', async () => {
    await setup();
    fireEvent.click(screen.getByRole('radio', { name: /Six/ })); fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Draft/ })); fireEvent.click(screen.getByRole('checkbox', { name: /Sign/ })); fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    expect(screen.getByRole('button', { name: /Review answers/ })).toBeTruthy(); // last question
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'It renews' } });
    fireEvent.click(screen.getByRole('button', { name: /Review answers/ }));

    expect(screen.getByRole('heading', { name: 'Check your answers' })).toBeTruthy();
    expect(screen.getByText('Draft, Sign')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Submit quiz/ }));
    await waitFor(() => expect(api.submit).toHaveBeenCalledWith('q1', { a: 'Six', b: ['Draft', 'Sign'], c: 'It renews' }, 's1'));
    expect(await screen.findByText('You passed')).toBeTruthy();
  });

  it('flags an open question on the summary and keeps Submit closed', async () => {
    await setup();
    fireEvent.click(screen.getByRole('radio', { name: /Six/ }));
    fireEvent.click(screen.getByLabelText('Go to question 3')); // jump ahead without answering the middle one
    fireEvent.click(screen.getByLabelText('Go to question 3'));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: /Review answers/ }));
    expect(screen.getByText(/1 question is still open/)).toBeTruthy();
    expect((screen.getByRole('button', { name: /Submit quiz/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Answer question 2/ }));
    expect(screen.getByRole('heading', { name: 'Pick all that apply' })).toBeTruthy();
    expect(api.submit).not.toHaveBeenCalled();
  });

  it('lets the page that opened it decide what return means', async () => {
    const props = await setup();
    fireEvent.click(screen.getByRole('radio', { name: /Six/ })); fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Draft/ })); fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'y' } });
    fireEvent.click(screen.getByRole('button', { name: /Review answers/ }));
    fireEvent.click(screen.getByRole('button', { name: /Submit quiz/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Return to course' }));
    expect(props.onReturn).toHaveBeenCalledWith(expect.objectContaining({ id: 'q1' }));
  });
});
