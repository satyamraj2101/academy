import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { isAnswered, answeredCount, optionIndexForKey, pageSize, paginate, positionLabel, breakdown, attemptsLeft, retryPolicyText, countUpValue, ringOffset } from '../lib/quizFlow';

const api = vi.hoisted(() => ({
  get: vi.fn(), start: vi.fn(), submit: vi.fn(), check: vi.fn(),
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

describe('quiz maths and rules', () => {
  it('maps A to H to an option, and ignores other keys', () => {
    expect(optionIndexForKey('a', 4)).toBe(0);
    expect(optionIndexForKey('D', 4)).toBe(3);
    expect(optionIndexForKey('E', 4)).toBe(-1);
    expect(optionIndexForKey('Enter', 4)).toBe(-1);
  });
  it('shows five at a time only on a wide screen, for a short quiz, without per-question feedback', () => {
    expect(pageSize({ wide: true, questionCount: 8, instantFeedback: false })).toBe(5);
    expect(pageSize({ wide: false, questionCount: 8, instantFeedback: false })).toBe(1);
    expect(pageSize({ wide: true, questionCount: 8, instantFeedback: true })).toBe(1);
    expect(pageSize({ wide: true, questionCount: 25, instantFeedback: false })).toBe(1);
    expect(paginate([1, 2, 3, 4, 5, 6, 7], 5)).toEqual([[1, 2, 3, 4, 5], [6, 7]]);
    expect(positionLabel(0, 1, 10)).toBe('Question 1 of 10');
    expect(positionLabel(1, 5, 7)).toBe('Questions 6 to 7 of 7');
  });
  it('breaks a result down into correct, wrong and awaiting grading', () => {
    expect(breakdown([{ correct: true }, { correct: false }, { correct: null, pendingGrading: true }, { correct: true }])).toEqual({ correct: 2, wrong: 1, pending: 1, total: 4 });
  });
  it('counts attempts left and words the retry policy', () => {
    expect(attemptsLeft(null, 4)).toBeNull();
    expect(attemptsLeft(3, 1)).toBe(2);
    expect(attemptsLeft(3, 5)).toBe(0);
    expect(retryPolicyText({ maxAttempts: null, used: 0, best: null })).toMatch(/as often as you like/);
    expect(retryPolicyText({ maxAttempts: 3, used: 1, best: 60 })).toMatch(/2 of 3 attempts left.*Best so far: 60%/);
    expect(retryPolicyText({ maxAttempts: 1, used: 1, best: 80 })).toMatch(/used all 1 attempts/);
  });
  it('counts the score up over 600 ms and lands on the real score', () => {
    expect(countUpValue(80, 0)).toBe(0);
    expect(countUpValue(80, 300)).toBeGreaterThan(40);
    expect(countUpValue(80, 600)).toBe(80);
    expect(countUpValue(80, 5000)).toBe(80);
    expect(ringOffset(100, 100)).toBe(0);
    expect(ringOffset(0, 100)).toBe(100);
    expect(ringOffset(25, 100)).toBe(75);
  });
});

describe('QuizRunner with instant feedback', () => {
  const two = [
    { id: 'a', question_text: 'How many stages?', question_type: 'mcq', options: ['Four', 'Six', 'Ten'] },
    { id: 'b', question_text: 'Which one signs?', question_type: 'mcq', options: ['Draft', 'Sign'] },
  ];
  const setupInstant = async (extra: Record<string, unknown> = {}) => {
    api.get.mockResolvedValue({ quiz: { id: 'q1', title: 'Lifecycle check', passing_score: 70, course_id: 'c1', ...extra }, questions: two, instantFeedback: true, attempts: [] });
    render(<QuizRunner quizId="q1" onBack={vi.fn()} onReturn={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start quiz' }));
    await screen.findByText('Question 1 of 2');
  };

  it('keeps Check disabled until an answer is picked, then shows Correct with a success tint and no Why? without an explanation', async () => {
    api.check.mockResolvedValue({ correct: true, correctAnswer: 'Six', explanation: null });
    await setupInstant();
    const check = screen.getByRole('button', { name: 'Check' }) as HTMLButtonElement;
    expect(check.disabled).toBe(true);
    expect((screen.getByRole('button', { name: /Next/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: /Six/ }));
    expect(check.disabled).toBe(false);
    fireEvent.click(check);
    expect(await screen.findByText('Correct')).toBeTruthy();
    expect(api.check).toHaveBeenCalledWith('q1', 'a', 'Six', 's1');
    expect(screen.queryByRole('button', { name: 'Why?' })).toBeNull();
    expect((screen.getByRole('button', { name: /Next/ }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole('radio', { name: /Six/ }) as HTMLButtonElement).disabled).toBe(true); // locked once checked
  });

  it('on a wrong answer says Not quite, shows the right answer in words, and Why? opens the author explanation', async () => {
    api.check.mockResolvedValue({ correct: false, correctAnswer: 'Six', explanation: 'There are six stages.' });
    await setupInstant();
    fireEvent.keyDown(screen.getByRole('radiogroup'), { key: 'a' }); // Four
    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('Not quite')).toBeTruthy();
    expect(screen.getByText('The right answer:').textContent).toMatch(/Six/);
    expect(screen.getAllByText('Right answer').length).toBe(1); // marked on the option too, in text
    expect(screen.getAllByText('Your answer').length).toBe(1);
    expect(screen.queryByText('There are six stages.')).toBeNull();
    const why = screen.getByRole('button', { name: 'Why?' });
    fireEvent.click(why);
    expect(screen.getByText('There are six stages.')).toBeTruthy();
    expect(why.getAttribute('aria-expanded')).toBe('true');
  });

  it('does not trap the learner when a check fails', async () => {
    api.check.mockRejectedValue(new Error('boom'));
    await setupInstant();
    fireEvent.click(screen.getByRole('radio', { name: /Ten/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText(/You will see the result when you submit/)).toBeTruthy();
    expect((screen.getByRole('button', { name: /Next/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('shows the retry policy before the quiz starts', async () => {
    api.get.mockResolvedValue({ quiz: { id: 'q1', title: 'T', passing_score: 70, course_id: 'c1', max_attempts: 3 }, questions: two, instantFeedback: false, attempts: [{ score: 50 }], bestScore: 50 });
    render(<QuizRunner quizId="q1" onBack={vi.fn()} onReturn={vi.fn()} />);
    expect(await screen.findByText(/2 of 3 attempts left. Your best score is kept. Best so far: 50%/)).toBeTruthy();
  });

  it('shows the score, breakdown, retry policy and Review mistakes on the results, and shows only the mistakes', async () => {
    api.submit.mockResolvedValue({ score: 50, passed: false, bestScore: 50, review: [
      { questionId: 'a', questionText: 'How many stages?', correct: true, userAnswer: 'Six', correctAnswer: 'Six' },
      { questionId: 'b', questionText: 'Which one signs?', correct: false, userAnswer: 'Draft', correctAnswer: 'Sign', explanation: 'Signing is the act.' },
    ] });
    api.check.mockResolvedValueOnce({ correct: true, correctAnswer: 'Six' }).mockResolvedValueOnce({ correct: false, correctAnswer: 'Sign' });
    await setupInstant();
    fireEvent.click(screen.getByRole('radio', { name: /Six/ })); fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    fireEvent.click(await screen.findByRole('button', { name: /Next/ }));
    fireEvent.click(screen.getByRole('radio', { name: /Draft/ })); fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    fireEvent.click(await screen.findByRole('button', { name: /Review answers/ }));
    fireEvent.click(screen.getByRole('button', { name: /Submit quiz/ }));
    expect(await screen.findByText('Not passed yet')).toBeTruthy();
    expect(screen.getByRole('img', { name: /Score 50 percent/ })).toBeTruthy();
    expect(screen.getByText('1 correct')).toBeTruthy();
    expect(screen.getByText('1 not quite')).toBeTruthy();
    expect(screen.getByText(/as often as you like/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Review mistakes \(1\)/ }));
    expect(screen.getByRole('heading', { name: 'Your mistakes' })).toBeTruthy();
    expect(screen.queryByText(/1\. How many stages\?/)).toBeNull();
    expect(screen.getByText(/2\. Which one signs\?/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Why?' })).toBeTruthy();
  });

  it('hides Try again when every attempt is used', async () => {
    api.submit.mockResolvedValue({ score: 100, passed: true, bestScore: 100, review: [] });
    api.get.mockResolvedValue({ quiz: { id: 'q1', title: 'T', passing_score: 70, course_id: 'c1', max_attempts: 2 }, questions: [two[0]], instantFeedback: false, attempts: [{ score: 40 }] });
    render(<QuizRunner quizId="q1" onBack={vi.fn()} onReturn={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start quiz' }));
    await screen.findByText('Question 1 of 1');
    fireEvent.click(screen.getByRole('radio', { name: /Six/ })); fireEvent.click(screen.getByRole('button', { name: /Review answers/ }));
    fireEvent.click(screen.getByRole('button', { name: /Submit quiz/ }));
    expect(await screen.findByText(/used all 2 attempts/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Retake|Try again/ })).toBeNull();
  });
});
