import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
const fetchMock = vi.hoisted(() => vi.fn());
vi.mock('../admin/hooks/useD1Query', () => ({ adminFetch: fetchMock }));
import { CourseVoicePanel } from '../admin/components/builder/CourseVoicePanel';

const base = { voice: 'soomy', style: 'classroom', voices: [{ id: 'soomy', label: 'Soomy' }], styles: [{ id: 'classroom', label: 'Classroom' }] };

describe('course voice panel (X1, X2)', () => {
  it('shows the lock, previews the spoken words and saves the list', async () => {
    fetchMock.mockImplementation(async (_p: string, o?: any) => (o?.method === 'POST' ? { ...base, locked: true, lockedAt: '2026-12-16T10:00:00Z', pronunciations: JSON.parse(o.body).pronunciations } : { ...base, locked: true, lockedAt: '2026-12-16T10:00:00Z', pronunciations: [] }));
    render(<CourseVoicePanel courseId="C1" />);
    expect(await screen.findByText(/locked on/i)).toBeTruthy();
    expect((screen.getByLabelText(/narrator voice/i) as unknown as HTMLSelectElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /add a word/i }));
    fireEvent.change(screen.getByLabelText('Written word 1'), { target: { value: 'Icertis' } });
    fireEvent.change(screen.getByLabelText('Say it as 1'), { target: { value: 'eye sir tis' } });
    fireEvent.change(screen.getByLabelText(/try a sentence/i), { target: { value: 'Open Icertis now.' } });
    expect(screen.getByText('Open eye sir tis now.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /save the list/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/academy/video-voice', expect.objectContaining({ method: 'POST' })));
    const body = JSON.parse(fetchMock.mock.calls.find(c => c[1]?.method === 'POST')![1].body);
    expect(body).toEqual({ courseId: 'C1', pronunciations: [{ written: 'Icertis', say: 'eye sir tis' }] });
  });
});
