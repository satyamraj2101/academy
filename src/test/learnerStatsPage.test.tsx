import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CourseStatsView, clock } from '../admin/pages/academy/LearnerStatsPage';

describe('learner stats screen (M9)', () => {
  it('says where viewers stop and lists the hardest questions', () => {
    render(<CourseStatsView s={{ course: { id: 'C1', title: 'Risk' }, learners: 12, minLearners: 5, finals: [],
      modules: [{ id: 'M1', title: 'Risk', lessons: [{ id: 'L1', title: 'Indemnity', completed: 7, videos: [{ videoId: 'V1', title: 'Indemnity in 5 minutes', duration: 300, viewers: 10, finished: 6, watchedShare: 70, few: false, curve: [100, 90, 40], drop: { at: 130, fall: 50, chapter: 'Caps' }, checkpoints: [] }] }],
        quizzes: [{ id: 'Q1', title: 'Risk quiz', final: false, takers: 9, few: false, questions: [{ id: 'a', text: 'Who pays?', answered: 9, wrong: 6, wrongShare: 67, graded: true }] }] }] }} />);
    expect(screen.getByText(/Most viewers stop around 2:10 in "Caps": 50% fewer/)).toBeInTheDocument();
    expect(screen.getByText(/6 of 9 first tries wrong/)).toBeInTheDocument();
    expect(clock(65)).toBe('1:05');
  });
});
