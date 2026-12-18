import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const admin = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock('../admin/hooks/useD1Query', () => ({ adminFetch: admin.fetch }));
vi.mock('../lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import { FailuresPanel } from '../admin/components/engine/FailuresPanel';

const data = (over: object = {}) => ({
  paused: { all: false, allReason: '', courses: [] }, isPaused: false,
  items: [
    { jobId: 'a', lessonId: 'L1', courseId: 'C1', type: 'lesson_script_write', state: 'failed', at: '2026-12-15T10:00:00Z', resumesAt: null, title: 'The AI could not write a clean script', why: 'The script failed the checks three times.', next: 'Write it again with a note about what to change.', retry: 'after_fix', attempts: 1, lessonTitle: 'Indemnity' },
    { jobId: 'b', lessonId: 'L2', courseId: 'C1', type: 'lesson_script_write', state: 'waiting', at: '2026-12-15T10:00:00Z', resumesAt: '2026-12-16T00:00:00Z', title: 'Waiting for free AI capacity', why: 'The free AI limit for today is used up.', next: 'Nothing: it starts again by itself when the limit resets.', retry: 'wait', attempts: 0, lessonTitle: 'Liability' },
  ],
  repeats: [{ lessonId: 'L1', title: 'Indemnity', n: 4, next: 'Rendered 4 times. Look at the script or the lesson text before rendering again.' }], unrebuildable: [],
  summary: { window: 'last 24 hours', moved: { scriptsWritten: 3, scriptsReviewed: 2, videosMade: 1 }, failed: 1, parked: 0, waiting: 1, stuck: 0, paused: false },
  feed: [{ id: 'e1', at: '2026-12-15T09:00:00Z', kind: 'job_done', level: 'info', text: 'The script for "Indemnity" finished.' }], unseen: 1, unseenErrors: 0, backup: { note: 'The database keeps 30 days of history.' }, ...over,
});
beforeEach(() => { admin.fetch.mockReset(); admin.fetch.mockImplementation(async (url: string, init?: any) => (init?.method === 'POST' ? { ok: true } : data())); });

describe('Failures panel', () => {
  it('says what stopped in plain words with one next step, and shows a quota wait as a wait', async () => {
    render(<FailuresPanel courseId="C1" />);
    expect(await screen.findByText('The AI could not write a clean script.')).toBeInTheDocument();
    expect(screen.getByText(/Write it again with a note about what to change/)).toBeInTheDocument();
    expect(screen.getByText('Waiting for free AI capacity.')).toBeInTheDocument();
    expect(screen.getByText(/It resumes about/)).toBeInTheDocument();
    expect(screen.getByText(/Rendered 4 times/)).toBeInTheDocument();
    expect(screen.getByText(/3 scripts written, 2 reviewed, 1 video made/)).toBeInTheDocument();
  });
  it('pauses the course with one tap, and offers to write the script again', async () => {
    render(<FailuresPanel courseId="C1" />);
    fireEvent.click(await screen.findByRole('button', { name: /pause this course/i }));
    await waitFor(() => expect(admin.fetch).toHaveBeenCalledWith('/academy/failures', expect.objectContaining({ body: expect.stringContaining('"action":"pause"') })));
    fireEvent.click(screen.getByRole('button', { name: /write the script again/i }));
    await waitFor(() => expect(admin.fetch).toHaveBeenCalledWith('/academy/video-drafts', expect.objectContaining({ body: expect.stringContaining('"lessonId":"L1"') })));
  });
  it('when paused it says so and offers to switch back on; the feed can be marked as read', async () => {
    admin.fetch.mockImplementation(async (_u: string, init?: any) => (init?.method === 'POST' ? { ok: true } : data({ paused: { all: true, allReason: 'Looked wrong overnight', courses: [] }, isPaused: true })));
    render(<FailuresPanel />);
    expect(await screen.findByText(/The whole engine: paused/)).toBeInTheDocument();
    expect(screen.getByText(/Looked wrong overnight/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /switch it back on/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /mark as read/i }));
    await waitFor(() => expect(admin.fetch).toHaveBeenCalledWith('/academy/failures', expect.objectContaining({ body: expect.stringContaining('"action":"seen"') })));
  });
});
