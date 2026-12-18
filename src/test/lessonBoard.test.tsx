import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { emptyDoc, newLesson, newModule } from '../../functions/api/admin/academy/_discovery';
import { buildBoard } from '../../functions/api/admin/academy/_board';

const api = vi.hoisted(() => ({ get: vi.fn(), textFromScript: vi.fn() }));
vi.mock('../admin/components/discovery/discoveryApi', async (orig) => ({ ...(await orig<any>()), boardApi: api, videoFirstApi: api, memoryApi: { timeline: async () => [{ at: '2026-12-12T10:00:00Z', kind: 'rejection', who: 'aditya@x.com', what: 'Script rejected', why: 'Repeats itself' }] } }));
vi.mock('../lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import { LessonBoard } from '../admin/components/discovery/LessonBoard';

const d = emptyDoc();
d.modules = [{ ...newModule('Risk'), id: 'm1', moduleId: 'M1', lessons: [
  { ...newLesson('Indemnity'), id: 'a', lessonId: 'A', summary: 'Teaches indemnity.' },
  { ...newLesson('Liability'), id: 'b', lessonId: 'B', wantVideo: false },
] }];
const facts = { course: { id: 'C', title: '', description: '', level: '', duration: '' }, modules: [{ id: 'M1', title: 'Risk', description: '', sort: 1, quizzes: 0, lessons: [
  { id: 'A', title: 'Indemnity', sort: 1, textChars: 500, review: 'reviewed' as const, hasVideo: false, draft: 'review', assignments: 0 },
  { id: 'B', title: 'Liability', sort: 2, textChars: 0, review: 'none' as const, hasVideo: false, draft: null, assignments: 0 },
] }] };
const board = () => buildBoard(d, facts, [{ lessonId: 'B', kind: 'text', reason: 'The course builder: summary changed' }], { A: 'Indemnity means paying for loss.' }, { A: 'draft-a' });
const open = () => render(<MemoryRouter><LessonBoard id="d1" courseId="C" /></MemoryRouter>);

beforeEach(() => { localStorage.clear(); api.get.mockReset(); api.get.mockResolvedValue({ courseId: 'C', version: 1, board: board() }); });

describe('Lesson board', () => {
  it('counts each output on its own and lists every lesson with what it waits on', async () => {
    open();
    expect(await screen.findByText(/Text: 1 of 2 reviewed/)).toBeInTheDocument();
    expect(screen.getByText(/Videos: 0 of 1 live/)).toBeInTheDocument();
    expect(screen.getByText('Review the script')).toBeInTheDocument();
    expect(screen.getByText(/Out of date: text/)).toBeInTheDocument();
  });

  it('the Videos view leaves out lessons with no video planned; the filter narrows the list', async () => {
    open();
    await screen.findByText('Liability');
    fireEvent.click(screen.getByRole('tab', { name: 'Videos' }));
    expect(screen.queryByText('Liability')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Lesson text' }));
    expect(screen.getByText('Liability')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filter lessons'), { target: { value: 'stale' } });
    expect(screen.queryByText('Indemnity')).toBeNull();
    expect(screen.getByText('Liability')).toBeInTheDocument();
  });

  it('opens one lesson with plan, text and video side by side, and steps to the next', async () => {
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Indemnity' }));
    const panel = screen.getByRole('region', { name: 'Lesson Indemnity' });
    expect(within(panel).getByText('Teaches indemnity.')).toBeInTheDocument();
    expect(within(panel).getByText('Indemnity means paying for loss.')).toBeInTheDocument();
    expect(within(panel).getByText('Script in review')).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole('button', { name: 'Next lesson' }));
    expect(await screen.findByRole('region', { name: 'Lesson Liability' })).toBeInTheDocument();
  });

  it('drafts the text from the approved script when asked, and refreshes', async () => {
    api.textFromScript.mockResolvedValue({ ok: true, chars: 900, versionKept: false, needsReview: true });
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Indemnity' }));
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: /write the text again from the script/i }));
    await waitFor(() => expect(api.textFromScript).toHaveBeenCalledWith('draft-a', true));
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
  });

  it('remembers the view, the filter and the open lesson for the course (V6)', async () => {
    const first = open();
    fireEvent.click(await screen.findByRole('tab', { name: 'Plan' }));
    fireEvent.click(screen.getByRole('button', { name: 'Liability' }));
    first.unmount();
    open();
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Plan', selected: true })).toBeInTheDocument());
    expect(screen.getByRole('region', { name: 'Lesson Liability' })).toBeInTheDocument();
  });

  it('shows the history of the open lesson, with the reason a script was rejected (M1, M2)', async () => {
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Indemnity' }));
    fireEvent.click(await screen.findByText(/History of this lesson \(1\)/));
    expect(screen.getByText('Script rejected')).toBeInTheDocument();
    expect(screen.getByText(/Repeats itself/)).toBeInTheDocument();
  });

  it('shows the order check from the plan: an idea used too early, and overlap', async () => {
    api.get.mockResolvedValue({ courseId: 'C', version: 1, board: board(), order: [{ kind: 'ahead', lessonIds: ['a', 'b'], text: '"Indemnity" uses "Liability", which "Liability" teaches later.' }, { kind: 'overlap', lessonIds: ['a', 'b'], text: '"A" and "B" cover almost the same ground.' }] });
    open();
    fireEvent.click(await screen.findByText(/Order check: 2 things to look at/));
    expect(screen.getByText(/uses "Liability", which "Liability" teaches later/)).toBeInTheDocument();
    expect(screen.getByText('used too early')).toBeInTheDocument(); expect(screen.getByText('overlap')).toBeInTheDocument();
  });

  it('says the board opens once the course exists', async () => {
    api.get.mockResolvedValue({ courseId: null, version: 1, board: buildBoard(d, null, []) });
    render(<MemoryRouter><LessonBoard id="d1" courseId={null} /></MemoryRouter>);
    expect(await screen.findByText(/opens once the course exists/i)).toBeInTheDocument();
  });
});
