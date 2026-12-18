import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const fetchMock = vi.hoisted(() => vi.fn());
vi.mock('../admin/hooks/useD1Query', () => ({ adminFetch: fetchMock }));
vi.mock('../lib/toast', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
import { LessonSources } from '../admin/components/builder/LessonSources';

const shot = { id: 'r1', kind: 'screenshot', ref: '/api/assets/send.png', title: 'Send screen', origin: '', permission: 'permitted', vendor: 'DocuSign', screenVersion: '2026 R1', refreshBy: null, note: '', checkedBy: null, checkedAt: null };
beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (path: string) => path.startsWith('/academy/lesson-sources?')
    ? { records: [shot], pictures: ['/api/assets/send.png', '/api/assets/logo.png'], vendors: [{ vendor: 'docusign', name: 'DocuSign', currentVersion: '2026 R2' }], state: { sources: 0, unrecorded: ['/api/assets/logo.png'], unchecked: 1, outdated: 1, dueForRefresh: 0, notAllowed: 0, unknown: 0 } }
    : { ok: true });
});

describe('lesson sources panel', () => {
  it('shows what needs attention and records a person\'s check', async () => {
    render(<LessonSources lessonId="L1" />);
    fireEvent.click(screen.getByRole('button', { name: /Sources/ }));
    expect(await screen.findByText('1 not checked yet, 1 show an old screen, 1 picture with no record, no source named for the facts.')).toBeTruthy();
    expect(screen.getByText('Current DocuSign screen is 2026 R2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /I checked it/ }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/academy/lesson-sources', { method: 'POST', body: JSON.stringify({ action: 'check', id: 'r1' }) }));
    fireEvent.click(screen.getByRole('button', { name: 'Add a record' }));
    expect((screen.getByLabelText('Picture in the lesson') as unknown as HTMLSelectElement).value).toBe('/api/assets/logo.png');
  });
});
