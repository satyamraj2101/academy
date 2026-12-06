import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

const api = vi.hoisted(() => ({
  list: vi.fn(), get: vi.fn(), create: vi.fn(), save: vi.fn(), remove: vi.fn(), createCourse: vi.fn(), outline: vi.fn(), align: vi.fn(), interview: vi.fn(),
  previewImport: vi.fn(), applyImport: vi.fn(), downloadZip: vi.fn(), resources: vi.fn(), addFile: vi.fn(), addText: vi.fn(), addLink: vi.fn(), resourceText: vi.fn(), editResource: vi.fn(), removeResource: vi.fn(),
  downloadUrl: (id: string) => `/dl/${id}`,
}));
vi.mock('../admin/components/discovery/discoveryApi', async (orig) => ({ ...(await orig<any>()), discoveryApi: api }));
vi.mock('../lib/toast', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import DiscoveryPage from '../admin/pages/academy/DiscoveryPage';
import DiscoveryWorkspacePage from '../admin/pages/academy/DiscoveryWorkspacePage';
import { emptyDoc, newLesson, newModule, readiness, type DiscoveryDoc } from '../../functions/api/admin/academy/_discovery';
import { toast } from '../lib/toast';

const goodLesson = (id: string, title: string) => ({ ...newLesson(title), id, summary: 'Teaches how to read an indemnity clause and spot the risk in it.', objectives: ['Identify an indemnity clause'], keyPoints: ['Who pays', 'What triggers it'], example: 'A vendor agrees to cover legal costs.' });
function doc(over: Partial<DiscoveryDoc> = {}): DiscoveryDoc {
  const d = emptyDoc();
  d.brief = { topic: 'Contract redlining', audience: 'In-house counsel new to CLM', level: 'Beginner', goal: 'Identify and negotiate the ten riskiest clauses in a vendor contract', duration: '', tone: '' };
  d.modules = [{ ...newModule('Risk clauses'), id: 'mod_a', lessons: [goodLesson('les_1', 'Indemnity')] }];
  return { ...d, ...over };
}
const session = (d: DiscoveryDoc, extra: Record<string, unknown> = {}) => ({ id: 'd1', title: 'Contract course', status: 'draft', version: 1, course_id: null, doc: d, resources: [], readiness: readiness(d), ...extra });

const Where = () => <p data-testid="where">{useLocation().pathname}</p>;
const workspace = () => render(
  <MemoryRouter initialEntries={['/admin/academy/courses/discovery/d1']}>
    <Routes><Route path="/admin/academy/courses/discovery/:id" element={<DiscoveryWorkspacePage />} /><Route path="*" element={<Where />} /></Routes>
  </MemoryRouter>);

beforeEach(() => { vi.clearAllMocks(); api.resources.mockResolvedValue([]); api.save.mockImplementation(async (_i: string, v: number) => ({ version: v + 1 })); });
afterEach(() => { vi.useRealTimers(); });

describe('discovery list', () => {
  it('lists the sessions and starts a new one', async () => {
    api.list.mockResolvedValue([{ id: 'a', title: 'First', status: 'draft', course_id: null, version: 2, created_at: '2026-12-01', updated_at: '2026-12-02', modules: 3, lessons: 9, score: 72, ready: true }, { id: 'b', title: 'Done', status: 'converted', course_id: 'c1', version: 4, created_at: '2026-11-01', modules: 1, lessons: 2, score: 90, ready: true }]);
    api.create.mockResolvedValue({ id: 'new1' });
    render(<MemoryRouter initialEntries={['/admin/academy/courses/discovery']}><Routes><Route path="/admin/academy/courses/discovery" element={<DiscoveryPage />} /><Route path="*" element={<Where />} /></Routes></MemoryRouter>);
    expect(await screen.findByText('First')).toBeInTheDocument();
    expect(screen.getByText(/3 modules, 9 lessons/)).toBeInTheDocument();
    expect(screen.getByText('Course created')).toBeInTheDocument();
    expect(screen.getByText('Ready, 72')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/topic or name/i), { target: { value: 'Contract redlining' } });
    fireEvent.click(screen.getByRole('button', { name: /start the discovery/i }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/admin/academy/courses/discovery/new1'));
    expect(api.create).toHaveBeenCalledWith('Contract redlining', { brief: { topic: 'Contract redlining' } });
  });

  it('points to the other ways to start a course', async () => {
    api.list.mockResolvedValue([]);
    render(<MemoryRouter><DiscoveryPage /></MemoryRouter>);
    expect(await screen.findByText('No discoveries yet.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /generate a course with ai/i })).toHaveAttribute('href', '/admin/academy/courses/wizard');
    expect(screen.getByRole('link', { name: /create an empty course/i })).toHaveAttribute('href', '/admin/academy/courses/new');
  });
});

describe('discovery workspace', () => {
  it('saves a moment after typing stops, with the version it was loaded at', async () => {
    api.get.mockResolvedValue(session(doc()));
    workspace();
    const topic = await screen.findByLabelText('Topic');
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.change(topic, { target: { value: 'Contract redlining basics' } });
    expect(screen.getByRole('status')).toHaveTextContent('Unsaved changes');
    expect(api.save).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(1300); });
    expect(api.save).toHaveBeenCalledTimes(1);
    const [id, version, saved] = api.save.mock.calls[0];
    expect([id, version, saved.brief.topic]).toEqual(['d1', 1, 'Contract redlining basics']);
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Saved'));
    fireEvent.change(topic, { target: { value: 'Contract redlining basics, second edit' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(1300); });
    expect(api.save.mock.calls[1][1]).toBe(2);
  });

  it('does not overwrite typing with the saved copy', async () => {
    api.get.mockResolvedValue(session(doc()));
    workspace();
    const topic = await screen.findByLabelText('Topic') as HTMLInputElement;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.change(topic, { target: { value: 'Typed with a trailing space ' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(1300); });
    expect((screen.getByLabelText('Topic') as HTMLInputElement).value).toBe('Typed with a trailing space ');
  });

  it('offers to reload or keep my version when someone else saved first', async () => {
    api.get.mockResolvedValue(session(doc()));
    api.save.mockRejectedValueOnce(new Error(JSON.stringify({ error: 'Someone saved a newer version.', version: 5 })));
    workspace();
    fireEvent.change(await screen.findByLabelText('Topic'), { target: { value: 'Mine' } });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await act(async () => { await vi.advanceTimersByTimeAsync(1300); });
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/newer version/);
    api.get.mockResolvedValue(session(doc(), { version: 5 }));
    fireEvent.click(within(alert).getByRole('button', { name: /keep my version/i }));
    await waitFor(() => expect(api.save).toHaveBeenCalledTimes(2));
    expect(api.save.mock.calls[1][1]).toBe(5);
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('shows what a lesson still needs and turns complete when it has everything', async () => {
    const d = doc(); d.modules[0].lessons.push({ ...newLesson('Liability caps'), id: 'les_2' });
    api.get.mockResolvedValue(session(d));
    workspace();
    fireEvent.click(await screen.findByRole('tab', { name: /outline/i }));
    expect(screen.getByText('Complete')).toBeInTheDocument();
    expect(screen.getByText('Needs 4')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /open lesson 1\.2/i }));
    fireEvent.change(screen.getByLabelText('Summary'), { target: { value: 'How a cap on liability limits what a vendor owes after a failure.' } });
    expect(screen.getByText('Needs 3')).toBeInTheDocument();
  });

  it('adds and removes modules and lessons, and moves a lesson to another module', async () => {
    const d = doc(); d.modules.push({ ...newModule('Negotiation'), id: 'mod_b', lessons: [] });
    api.get.mockResolvedValue(session(d));
    workspace();
    fireEvent.click(await screen.findByRole('tab', { name: /outline/i }));
    fireEvent.click(screen.getAllByRole('button', { name: /add a lesson/i })[1]);
    expect(screen.getByLabelText('Lesson 2.1 title')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /open lesson 1\.1/i }));
    fireEvent.change(screen.getByLabelText(/move lesson 1\.1 to another module/i), { target: { value: 'mod_b' } });
    expect(screen.queryByLabelText('Lesson 1.1 title')).toBeNull();
    expect(screen.getByLabelText('Lesson 2.2 title')).toHaveValue('Indemnity');
    fireEvent.click(screen.getByRole('button', { name: /add a module/i }));
    expect(screen.getByLabelText('Module 3 title')).toBeInTheDocument();
    window.confirm = vi.fn(() => true);
    fireEvent.click(screen.getByRole('button', { name: /remove module 3/i }));
    expect(screen.queryByLabelText('Module 3 title')).toBeNull();
  });

  it('drafts an outline from the brief and adds it after what is there', async () => {
    api.get.mockResolvedValue(session(doc({ modules: [] })));
    api.outline.mockResolvedValue({ modules: [{ ...newModule('Spotting risk'), id: 'mod_x', lessons: [goodLesson('les_x', 'Indemnity')] }], model: 'm' });
    workspace();
    fireEvent.click(await screen.findByRole('tab', { name: /outline/i }));
    fireEvent.click(screen.getByRole('button', { name: /draft an outline from my brief/i }));
    expect(await screen.findByLabelText('Module 1 title')).toHaveValue('Spotting risk');
    expect(api.outline).toHaveBeenCalledWith('d1');
  });

  it('applies the fixes the agent proposes, one at a time or all at once', async () => {
    api.get.mockResolvedValue(session(doc()));
    api.align.mockResolvedValue({ summary: 'Mostly aligned.', model: 'm', findings: [
      { id: 'f1', severity: 'gap', text: 'The lesson has no common mistake.', lessonId: 'les_1', op: { op: 'set_lesson', lessonId: 'les_1', field: 'mistake', value: 'Treating indemnity as insurance.' }, label: 'Set common mistake of "Indemnity"' },
      { id: 'f2', severity: 'gap', text: 'No term is defined.', op: { op: 'add_glossary', term: 'Indemnity', definition: 'A promise to cover a loss.' }, label: 'Define "Indemnity"' },
      { id: 'f3', severity: 'tip', text: 'Ask the creator which jurisdiction applies.' },
    ] });
    workspace();
    fireEvent.click(await screen.findByRole('tab', { name: /agent/i }));
    fireEvent.click(screen.getByRole('button', { name: /check alignment/i }));
    expect(await screen.findByText('Mostly aligned.')).toBeInTheDocument();
    expect(screen.getByText(/needs your answer/i)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Apply' })[0]);
    expect(screen.getAllByText('Applied')).toHaveLength(1);
    fireEvent.click(screen.getByRole('tab', { name: /outline/i }));
    fireEvent.click(screen.getByRole('button', { name: /open lesson 1\.1/i }));
    expect(screen.getByLabelText('Common mistake')).toHaveValue('Treating indemnity as insurance.');
    fireEvent.click(screen.getByRole('tab', { name: /agent/i }));
    expect(screen.queryByRole('button', { name: /apply all/i })).toBeNull();   // one fix left, so no "all"
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    fireEvent.click(screen.getByRole('tab', { name: /notes/i }));
    expect(screen.getByDisplayValue('A promise to cover a loss.')).toBeInTheDocument();
  });

  it('turns the answers to the interview into notes', async () => {
    api.get.mockResolvedValue(session(doc()));
    api.interview.mockResolvedValue({ model: 'm', questions: [{ q: 'Which clauses cause the most disputes?', why: 'Sets the order.', area: 'outline' }, { q: 'Who signs off the contracts?', why: '', area: 'brief' }] });
    workspace();
    fireEvent.click(await screen.findByRole('tab', { name: /agent/i }));
    fireEvent.click(screen.getByRole('button', { name: /ask me questions/i }));
    fireEvent.change(await screen.findByLabelText('Which clauses cause the most disputes?'), { target: { value: 'Indemnity and liability.' } });
    fireEvent.click(screen.getByRole('button', { name: /save answers as notes/i }));
    fireEvent.click(screen.getByRole('tab', { name: /notes/i }));
    expect(screen.getByLabelText('Note 1 title')).toHaveValue('Which clauses cause the most disputes');
    expect(screen.getByLabelText('Note 1 text')).toHaveValue('Indemnity and liability.');
  });

  it('previews an imported zip, then applies it', async () => {
    api.get.mockResolvedValue(session(doc()));
    const preview = { changes: [{ kind: 'changed', area: 'lesson', label: 'Indemnity', detail: 'key points' }, { kind: 'added', area: 'lesson', label: 'Termination' }], issues: [], readiness: { score: 80, ready: true }, baseVersion: 1, fromVersion: 1, newResources: 0, applied: false };
    api.previewImport.mockResolvedValue(preview);
    api.applyImport.mockResolvedValue({ ...preview, applied: true, version: 2, doc: doc({ notes: [{ id: 'n', title: 'From the zip', text: 'x' }] }) });
    workspace();
    fireEvent.click(await screen.findByRole('tab', { name: /export and import/i }));
    const zip = new File(['zip'], 'edited.zip', { type: 'application/zip' });
    fireEvent.change(screen.getByLabelText('Choose the zip'), { target: { files: [zip] } });
    expect(await screen.findByText('1 added, 1 changed')).toBeInTheDocument();
    expect(screen.getByText('Termination')).toBeInTheDocument();
    expect(api.applyImport).not.toHaveBeenCalled();            // nothing is saved before the creator applies
    fireEvent.click(screen.getByRole('button', { name: /apply 2 changes/i }));
    await waitFor(() => expect(api.applyImport).toHaveBeenCalledWith('d1', zip, 1, false));
    fireEvent.click(screen.getByRole('tab', { name: /notes/i }));
    expect(await screen.findByLabelText('Note 1 title')).toHaveValue('From the zip');
  });

  it('shows a removals choice that previews again', async () => {
    api.get.mockResolvedValue(session(doc()));
    api.previewImport.mockResolvedValue({ changes: [{ kind: 'removed', area: 'lesson', label: 'Indemnity' }], issues: ['The folder "x" has no module.md.'], readiness: { score: 1, ready: false }, baseVersion: 1, fromVersion: 3, newResources: 0, applied: false });
    workspace();
    fireEvent.click(await screen.findByRole('tab', { name: /export and import/i }));
    fireEvent.change(screen.getByLabelText('Choose the zip'), { target: { files: [new File(['z'], 'a.zip')] } });
    expect(await screen.findByText(/exported from version 3/)).toBeInTheDocument();
    expect(screen.getByText(/has no module\.md/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /also remove what is missing/i }));
    await waitFor(() => expect(api.previewImport).toHaveBeenLastCalledWith('d1', expect.any(File), true));
  });

  it('downloads the zip after saving what is on screen', async () => {
    api.get.mockResolvedValue(session(doc()));
    api.downloadZip.mockResolvedValue({ blob: new Blob(['z']), name: 'contract-discovery-v1.zip' });
    (URL as any).createObjectURL = vi.fn(() => 'blob:x'); (URL as any).revokeObjectURL = vi.fn();
    workspace();
    fireEvent.click(await screen.findByRole('tab', { name: /export and import/i }));
    fireEvent.click(screen.getByRole('button', { name: /download the zip/i }));
    await waitFor(() => expect(api.downloadZip).toHaveBeenCalledWith('d1'));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('The zip was downloaded', 'contract-discovery-v1.zip'));
  });

  it('will not create the course until the discovery is ready, then creates it', async () => {
    const incomplete = doc(); incomplete.brief.goal = '';
    api.get.mockResolvedValueOnce(session(incomplete));
    workspace();
    fireEvent.click(await screen.findByRole('tab', { name: /create the course/i }));
    expect(screen.getByRole('button', { name: /^create the course$/i })).toBeDisabled();
    expect(screen.getByText(/what a learner can do after the course/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /brief/i }));
    fireEvent.change(screen.getByLabelText('Goal'), { target: { value: 'Identify and negotiate the ten riskiest clauses in a vendor contract' } });
    fireEvent.click(screen.getByRole('tab', { name: /create the course/i }));
    const button = screen.getByRole('button', { name: /^create the course$/i });
    expect(button).toBeEnabled();
    api.createCourse.mockResolvedValue({ courseId: 'course-9', modules: 1, lessons: 1 });
    api.get.mockResolvedValue(session(doc(), { status: 'converted', course_id: 'course-9', version: 3 }));
    fireEvent.click(button);
    await waitFor(() => expect(api.createCourse).toHaveBeenCalled());
    expect(await screen.findByText('The course exists')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /open the course/i })).toHaveAttribute('href', '/admin/academy/courses/course-9');
  });

  it('keeps a list of resources with what could be read from each', async () => {
    api.get.mockResolvedValue(session(doc(), { resources: [
      { id: 'r1', kind: 'file', name: 'policy.pdf', url: '', mime: 'application/pdf', size: 2_000_000, note: '', extracted: 'failed', chars: 0, created_at: '' },
      { id: 'r2', kind: 'text', name: 'Playbook', url: '', mime: 'text/plain', size: 10, note: 'internal', extracted: '', chars: 1200, created_at: '' },
      { id: 'r3', kind: 'link', name: 'Policy page', url: 'https://example.com/p', mime: '', size: 0, note: '', extracted: '', chars: 0, created_at: '' },
    ] }));
    workspace();
    fireEvent.click(await screen.findByRole('tab', { name: /resources/i }));
    expect(screen.getByText(/text could not be read/i)).toBeInTheDocument();
    expect(screen.getByText('1,200 characters read')).toBeInTheDocument();
    expect(screen.getByText(/link only: add a summary/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /download policy\.pdf/i })).toHaveAttribute('href', '/dl/r1');
    expect(screen.getByDisplayValue('internal')).toBeInTheDocument();
  });
});
