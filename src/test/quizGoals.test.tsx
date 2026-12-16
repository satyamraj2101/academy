import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const fetchMock = vi.hoisted(() => vi.fn());
vi.mock('../admin/hooks/useD1Query', () => ({ adminFetch: fetchMock }));
vi.mock('../lib/toast', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
import { useQuizGoals, QuizGoalsSummary, QuestionGoals } from '../admin/components/builder/QuizGoals';

function Harness() {
  const g = useQuizGoals('C1', 'Q1', 1);
  return <div><QuizGoalsSummary scope={g.scope} /><QuestionGoals scope={g.scope} questionId="a" onSave={g.save} /></div>;
}

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (path: string) => path.startsWith('/academy/goal-coverage?')
    ? { final: false, lessons: [{ lessonId: 'L1', title: 'Indemnity', goals: ['Explain who pays', 'Spot an uncapped indemnity'] }], links: { a: [{ lessonId: 'L1', goal: 'Explain who pays' }] } }
    : { ok: true });
});

describe('quiz goals (Q13)', () => {
  it('shows which goals the quiz tests, and links a question to another goal with one click', async () => {
    render(<Harness />);
    expect(await screen.findByText(/1 of 2 learning goals tested here/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Explain who pays' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Spot an uncapped indemnity' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/academy/goal-coverage', expect.objectContaining({ method: 'POST' })));
    const sent = JSON.parse(fetchMock.mock.calls.find(c => c[0] === '/academy/goal-coverage')![1].body);
    expect(sent).toEqual({ courseId: 'C1', questionId: 'a', links: [{ lessonId: 'L1', goal: 'Explain who pays' }, { lessonId: 'L1', goal: 'Spot an uncapped indemnity' }] });
    expect(await screen.findByText(/2 of 2 learning goals tested here/)).toBeTruthy();
  });
});
