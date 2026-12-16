import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const api = vi.hoisted(() => ({ list: vi.fn(), approve: vi.fn(), reject: vi.fn(), withdraw: vi.fn(), clearStale: vi.fn() }));
vi.mock('../admin/components/discovery/discoveryApi', async (orig) => ({ ...(await orig<any>()), planChangesApi: api }));
vi.mock('../lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { ChangesTab } from '../admin/components/discovery/ChangesTab';

const proposal = {
  id: 'p1', source: 'sync-pull', summary: '2 changed', why: 'Bring the plan in line', status: 'pending', baseVersion: 1, proposedBy: 'aditya@x.com', proposedAt: '2026-12-15T10:00:00Z',
  decidedBy: null, decidedAt: null, decisionReason: null, applied: null,
  changes: [
    { id: 'c1', kind: 'changed', area: 'lesson', key: 'l1', field: 'summary', label: 'Lesson "Indemnity": summary', before: 'Old words', after: 'New words' },
    { id: 'c2', kind: 'changed', area: 'brief', key: 'tone', field: 'tone', label: 'Brief: tone', before: '(empty)', after: 'Warm' },
  ],
  affects: { lessons: [{ planLessonId: 'l1', lessonId: 'L1', title: 'Indemnity', reasons: ['summary changed'], text: true, script: true, video: false }], quizzes: [], totals: { text: 1, scripts: 1, videos: 0, quizzes: 0 } },
};
const data = (over: object = {}) => ({ version: 1, pending: [proposal], decided: [], log: [{ id: 'g1', at: '2026-12-15T09:00:00Z', actor: 'satyam@x.com', kind: 'approved', source: 'import', summary: 'Approved: 1 changed', detail: null, reason: 'Client case changed', version: 1 }], stale: [{ id: 's1', lesson_id: 'L1', kind: 'video', reason: 'The course builder: summary changed', marked_at: '2026-12-15T09:00:00Z', lesson_title: 'Indemnity' }], ...over });

beforeEach(() => { Object.values(api).forEach(f => f.mockReset()); api.list.mockResolvedValue(data()); });
const open = () => render(<ChangesTab id="d1" flush={async () => true} reload={async () => {}} onCount={() => {}} />);

describe('Changes tab', () => {
  it('shows before and after side by side, what it makes out of date, the log and the out-of-date list', async () => {
    open();
    expect(await screen.findByText('Old words')).toBeInTheDocument();
    expect(screen.getByText('New words')).toBeInTheDocument();
    expect(screen.getByText(/makes out of date: 1 lesson text, 1 script, 0 videos/i)).toBeInTheDocument();
    expect(screen.getByText('Approved: 1 changed')).toBeInTheDocument();
    expect(screen.getByText('Reason: Client case changed')).toBeInTheDocument();
    expect(screen.getByText(/Out of date \(1\)/)).toBeInTheDocument();
  });

  it('approves everything, with the reason typed', async () => {
    api.approve.mockResolvedValue({ ok: true, version: 2, applied: 2, skipped: 0, conflicts: [], staleMarked: 2 });
    open();
    fireEvent.change(await screen.findByPlaceholderText(/client case changed/i), { target: { value: 'Matches the course' } });
    fireEvent.click(screen.getByRole('button', { name: /approve all/i }));
    await waitFor(() => expect(api.approve).toHaveBeenCalledWith('p1', undefined, 'Matches the course'));
  });

  it('approves only the ticked items', async () => {
    api.approve.mockResolvedValue({ ok: true, version: 2, applied: 1, skipped: 1, conflicts: [], staleMarked: 0 });
    open();
    fireEvent.click(await screen.findByLabelText('Approve: Brief: tone'));
    fireEvent.click(screen.getByRole('button', { name: /approve 1 of 2/i }));
    await waitFor(() => expect(api.approve).toHaveBeenCalledWith('p1', ['c1'], ''));
  });

  it('rejects with a reason', async () => {
    api.reject.mockResolvedValue({ ok: true, version: 1, applied: 0, skipped: 2, conflicts: [], staleMarked: 0 });
    open();
    fireEvent.change(await screen.findByPlaceholderText(/client case changed/i), { target: { value: 'Not what we planned' } });
    fireEvent.click(screen.getByRole('button', { name: /^reject/i }));
    await waitFor(() => expect(api.reject).toHaveBeenCalledWith('p1', 'Not what we planned'));
  });

  it('says so when nothing is waiting', async () => {
    api.list.mockResolvedValue(data({ pending: [], stale: [] }));
    open();
    expect(await screen.findByText(/nothing is waiting/i)).toBeInTheDocument();
  });
});
