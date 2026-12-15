import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const api = vi.hoisted(() => ({ state: vi.fn(), publish: vi.fn(), refresh: vi.fn(), assets: vi.fn(), generate: vi.fn(), editPiece: vi.fn(), approvePieces: vi.fn(),
  incoming: vi.fn(), detail: vi.fn(), approve: vi.fn(), reject: vi.fn(), rollback: vi.fn() }));
vi.mock('../admin/components/publish/publishApi', async (orig) => ({ ...(await orig<any>()), publishApi: api }));
vi.mock('../admin/components/publish/incomingApi', async (orig) => ({ ...(await orig<any>()), incomingApi: api }));
vi.mock('../lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import { PublishTab } from '../admin/components/builder/PublishTab';
import IncomingCoursesPage from '../admin/pages/academy/IncomingCoursesPage';

const counts = { modules: 1, lessons: 2, blocks: 3, quizzes: 1, questions: 1, media: 1 };
const state = (over: object = {}) => ({ connected: false, nextVersion: 1, canPublish: false, changedSinceLast: true, findings: [], blocking: 0, warnings: 0, counts, liveVersion: null, versions: [], ...over });
const assets = (over: object = {}) => ({ pieces: [], missing: ['cover', 'description'], required: [], lessons: 2, lessonThumbs: 0, ...over });
beforeEach(() => { Object.values(api).forEach(f => f.mockReset()); });

describe('Publish tab on dev', () => {
  it('lists what must be fixed, keeps Publish off, and says prod is not connected', async () => {
    api.state.mockResolvedValue(state({ findings: [{ id: 'dev-text', level: 'block', area: 'text', text: '2 lessons without reviewed text.', lessons: ['Indemnity'] }, { id: 'no-quiz', level: 'warn', area: 'quiz', text: '1 module has no quiz.', lessons: [] }] }));
    api.assets.mockResolvedValue(assets());
    render(<PublishTab courseId="C1" />);
    expect(await screen.findByText(/1 thing to fix before this can be published/)).toBeInTheDocument();
    expect(screen.getByText(/2 lessons without reviewed text/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /publish version 1/i })).toBeDisabled();
    expect(screen.getByText(/Prod is not connected/)).toBeInTheDocument();
    expect(screen.getByText(/Publish needs these approved: cover, description/)).toBeInTheDocument();
  });
  it('publishes when ready and shows prod\'s rejection notes on a version (P8)', async () => {
    api.state.mockResolvedValue(state({ canPublish: true, connected: true, nextVersion: 2, liveVersion: 1, versions: [{ id: 'v2', version: 1, status: 'rejected', created_by: 'aditya@x.com', created_at: '2026-12-10T10:00:00Z', sent_at: null, decision_reason: 'The title promises more than the lessons cover.' }] }));
    api.assets.mockResolvedValue(assets({ missing: [] }));
    api.publish.mockResolvedValue({ version: 2, status: 'sent', uploaded: 1 });
    render(<PublishTab courseId="C1" />);
    expect(await screen.findByText(/Prod sent this back: The title promises more than the lessons cover/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /publish version 2/i }));
    await waitFor(() => expect(api.publish).toHaveBeenCalledWith('C1'));
  });
  it('shows the asset pack, an out-of-date piece, and approves the drafts', async () => {
    api.state.mockResolvedValue(state());
    api.assets.mockResolvedValue(assets({ pieces: [
      { id: 'a', kind: 'cover', ref: '', status: 'approved', stale: true, content: { url: '/api/assets/c.svg', alt: 'Cover image' }, problems: [] },
      { id: 'b', kind: 'description', ref: '', status: 'draft', stale: false, content: { text: 'A short course on contracts.' }, problems: [] },
    ] }));
    api.approvePieces.mockResolvedValue({ approved: 1, missing: [] });
    render(<PublishTab courseId="C1" />);
    expect(await screen.findByText('Out of date')).toBeInTheDocument();
    expect(screen.getByText('A short course on contracts.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /approve 1 piece/i }));
    await waitFor(() => expect(api.approvePieces).toHaveBeenCalledWith('C1'));
  });
});

describe('Incoming courses on prod', () => {
  const row = { id: 'p1', course_id: 'C1', title: 'Contract basics', version: 2, status: 'pending', created_by: 'dev-intake', created_at: '2026-12-15T10:00:00Z' };
  const detail = (over: object = {}) => ({ id: 'p1', courseId: 'C1', title: 'Contract basics', version: 2, status: 'pending', createdBy: 'dev', createdAt: 'x', findings: [{ id: 'no-video', level: 'warn', area: 'video', text: '1 lesson has no video.', lessons: [] }], blocking: 0, warnings: 1, missingMedia: [], liveVersion: 1, counts,
    diff: { first: false, course: [], modules: { added: [], removed: [], changed: [] }, lessons: { added: ['Caps'], removed: ['Old lesson'], changed: ['Indemnity'], moved: [] }, quizzes: { added: [], removed: [], changed: [] }, media: { added: 0, replaced: [], removed: 0 }, replacedVideos: [], empty: false }, ...over });
  it('shows only what changed since the live version, and approving past a warning needs a reason (P3, P13)', async () => {
    api.incoming.mockResolvedValue({ incoming: [row], recent: [] }); api.detail.mockResolvedValue(detail()); api.approve.mockResolvedValue({ ok: true, live: true, version: 2 });
    render(<IncomingCoursesPage />);
    fireEvent.click(await screen.findByRole('button', { name: /contract basics/i }));
    expect(await screen.findByText('Changes since version 1')).toBeInTheDocument();
    expect(screen.getByText(/New lessons:/).closest('li')!.textContent).toContain('Caps');
    expect(screen.getByText(/Removed lessons \(hidden, learners keep their progress\):/).closest('li')!.textContent).toContain('Old lesson');
    const approve = screen.getByRole('button', { name: /approve and make it live/i });
    expect(approve).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/One-line reason/), { target: { value: 'Videos come next week' } });
    expect(approve).toBeEnabled();
    fireEvent.click(approve);
    await waitFor(() => expect(api.approve).toHaveBeenCalledWith('p1', { 'no-video': 'Videos come next week' }, undefined));
  });
  it('a blocking finding cannot be approved past, and a rejection sends notes back', async () => {
    api.incoming.mockResolvedValue({ incoming: [row], recent: [] });
    api.detail.mockResolvedValue(detail({ findings: [{ id: 'starter-text', level: 'block', area: 'text', text: '1 lesson still has the starter text.', lessons: [] }], blocking: 1, warnings: 0 }));
    api.reject.mockResolvedValue({ ok: true });
    render(<IncomingCoursesPage />);
    fireEvent.click(await screen.findByRole('button', { name: /contract basics/i }));
    expect(await screen.findByText(/Fix these in the studio, then publish again/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /approve and make it live/i })).toBeDisabled();
    fireEvent.change(screen.getByPlaceholderText('What must be fixed'), { target: { value: 'Starter text on lesson 3' } });
    fireEvent.click(screen.getByRole('button', { name: /reject/i }));
    await waitFor(() => expect(api.reject).toHaveBeenCalledWith('p1', 'Starter text on lesson 3'));
  });
  it('offers a roll back on the live version and says when nothing is waiting', async () => {
    api.incoming.mockResolvedValue({ incoming: [], recent: [{ ...row, status: 'live', decided_at: '2026-12-15T11:00:00Z' }] }); api.rollback.mockResolvedValue({ ok: true, version: 1 });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<IncomingCoursesPage />);
    expect(await screen.findByText('Nothing is waiting.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /roll back/i }));
    await waitFor(() => expect(api.rollback).toHaveBeenCalledWith('C1'));
  });
});
