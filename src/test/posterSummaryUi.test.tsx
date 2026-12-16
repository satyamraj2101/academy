import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
vi.mock('../admin/hooks/useD1Query', () => ({ adminFetch: vi.fn() }));
vi.mock('../lib/toast', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
import { VideoPosterPicker } from '../admin/components/builder/VideoPosterPicker';
import { SummaryBlockPreview } from '../admin/components/builder/SummaryBlockPreview';

describe('poster picker and summary preview', () => {
  it('preselects the suggested scene and says when the frame is taken', () => {
    render(<VideoPosterPicker onChange={() => {}} video={{ src: '/api/assets/a.mp4', duration: 100, chapters: [{ id: 'a', title: 'Intro', start: 0, end: 10 }, { id: 'b', title: 'Clauses', start: 10, end: 40, keyPoint: 'x' }] }} />);
    expect((screen.getByLabelText(/take it from the scene/i) as unknown as HTMLSelectElement).value).toBe('b');
    expect(screen.getByText(/taken 0:13 into the video/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Use this scene' })).toBeInTheDocument();
  });
  it('previews the summary from the lesson text blocks only', () => {
    render(<SummaryBlockPreview blocks={[{ type: 'markdown', content: '## Caps\n- A cap limits the total' }, { type: 'quiz', content: '{"quizId":"q"}' }]} />);
    expect(screen.getByText('Caps')).toBeInTheDocument();
    expect(screen.getByText('A cap limits the total')).toBeInTheDocument();
  });
});
