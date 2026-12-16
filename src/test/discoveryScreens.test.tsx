import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

const api = vi.hoisted(() => ({
  list: vi.fn(), get: vi.fn(), create: vi.fn(), save: vi.fn(), remove: vi.fn(), createCourse: vi.fn(), outline: vi.fn(), align: vi.fn(), interview: vi.fn(),
  previewImport: vi.fn(), applyImport: vi.fn(), templateSections: vi.fn(async () => ({ version: 1, sections: [] })), templateExtras: vi.fn(async () => ({ extras: [], fields: [] })), templateMarkdown: vi.fn(), templateSchema: vi.fn(), previewTemplate: vi.fn(), submitTemplate: vi.fn(), decideExtra: vi.fn(), addTemplateSection: vi.fn(), startDraft: vi.fn(), latestDraft: vi.fn(), fillBrief: vi.fn(), analysis: vi.fn(), downloadZip: vi.fn(), resources: vi.fn(), addFile: vi.fn(), addText: vi.fn(), addLink: vi.fn(), resourceText: vi.fn(), editResource: vi.fn(), removeResource: vi.fn(),
  planTemplates: vi.fn(async () => []), startFromTemplate: vi.fn(), saveAsTemplate: vi.fn(), deleteTemplate: vi.fn(),
  downloadUrl: (id: string) => `/dl/${id}`,
}));
vi.mock('../admin/components/discovery/discoveryApi', async (orig) => ({ ...(await orig<any>()), discoveryApi: api, planChangesApi: { list: async () => ({ version: 1, pending: [], decided: [], log: [], stale: [] }) } }));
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

beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); api.latestDraft.mockResolvedValue(null); api.resources.mockResolvedValue([]); api.save.mockImplementation(async (_i: string, v: number) => ({ version: v + 1 })); });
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

  it('starts a plan from a template, with the topic typed above (ST10)', async () => {
    api.list.mockResolvedValue([]);
    api.planTemplates.mockResolvedValueOnce([{ id: 'builtin-refresher', name: 'Short refresher', description: 'Four lessons on one change.', builtIn: true, createdBy: null, createdAt: null, modules: 1, lessons: 4, outline: ['What changed'] }] as any);
    api.startFromTemplate.mockResolvedValue({ id: 'fromtpl' });
    render(<MemoryRouter initialEntries={['/admin/academy/courses/discovery']}><Routes><Route path="/admin/academy/courses/discovery" element={<DiscoveryPage />} /><Route path="*" element={<Where />} /></Routes></MemoryRouter>);
    fireEvent.change(await screen.findByLabelText(/start from a template/i), { target: { value: 'builtin-refresher' } });
    expect(screen.getByText('Modules: What changed.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/topic or name/i), { target: { value: 'New renewal rules' } });
    fireEvent.click(screen.getByRole('button', { name: /start from it/i }));
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/admin/academy/courses/discovery/fromtpl'));
    expect(api.startFromTemplate).toHaveBeenCalledWith('builtin-refresher', 'New renewal rules');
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
    fireEvent.click(screen.getByRole('button', { name: /open lesson 1\.1/i }));
    expect(screen.getByText('Complete')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /open lesson 1\.2/i }));
    expect(screen.getByText(/needs a summary of what the lesson teaches, a learning objective, at least two key points, an example/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Summary'), { target: { value: 'How a cap on liability limits what a vendor owes after a failure.' } });
    expect(screen.getByText(/needs a learning objective, at least two key points, an example/i)).toBeInTheDocument();
  });
  it('adds and removes modules and lessons, and moves a lesson to another module', async () => {
    const d = doc(); d.modules.push({ ...newModule('Negotiation'), id: 'mod_b', lessons: [] });
    api.get.mockResolvedValue(session(d));
    workspace();
    fireEvent.click(await screen.findByRole('tab', { name: /outline/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Open module 2' }));
    fireEvent.click(screen.getByRole('button', { name: /add a lesson/i }));
    expect(screen.getByLabelText('Lesson 2.1 title')).toBeInTheDocument();       // the new lesson opens for editing
    fireEvent.click(screen.getByRole('button', { name: /open lesson 1\.1/i }));
    fireEvent.change(screen.getByLabelText(/move lesson 1\.1 to another module/i), { target: { value: 'mod_b' } });
    expect(screen.queryByRole('button', { name: /open lesson 1\.2/i })).toBeNull();
    expect(screen.getByRole('button', { name: /open lesson 2\.2/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /add a module/i }));
    expect(screen.getByLabelText('Module 3 title')).toBeInTheDocument();
    window.confirm = vi.fn(() => true);
    fireEvent.click(screen.getByRole('button', { name: /remove module 3/i }));
    expect(screen.queryByRole('button', { name: 'Open module 3' })).toBeNull();
  });
  it('asks the basic questions, starts the draft in the background and shows its progress', async () => {
    api.get.mockResolvedValue(session(doc({ modules: [] }), { resources: [{ id: 'r1', kind: 'file', name: 'api.docx', url: '', mime: '', size: 1, note: '', extracted: 'ok', chars: 40000, created_at: '', analyzed_at: '2026-12-06', a_topics: 20, a_terms: 8 }] }));
    api.startDraft.mockResolvedValue({ jobId: 'j1', started: true });
    workspace();
    fireEvent.click(await screen.findByRole('tab', { name: /outline/i }));
    expect(screen.getByText(/The documents hold about 20 topics/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Modules'), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText('Lessons per module'), { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText('Minutes per lesson'), { target: { value: '10' } });
    expect(screen.getByText(/5 modules/).closest('p')).toHaveTextContent('5 modules with 4 lessons each, 20 lessons in all, 3 h 20 min of video');
    fireEvent.click(screen.getByRole('radio', { name: /hands-on/i }));
    fireEvent.change(screen.getByLabelText(/anything else the ai should know/i), { target: { value: 'Skip authentication basics' } });
    api.latestDraft.mockResolvedValue({ id: 'j1', status: 'running', progress: { step: 'Reading "api.docx" (part 2 of 3)', done: 1, total: 3 }, result: null, error: null, created_at: '' });
    fireEvent.click(screen.getByRole('button', { name: /^draft the outline$/i }));
    await waitFor(() => expect(api.startDraft).toHaveBeenCalled());
    const [id, options, analyzeOnly] = api.startDraft.mock.calls[0];
    expect(id).toBe('d1'); expect(analyzeOnly).toBe(false);
    expect(options).toMatchObject({ modules: 5, lessonsPerModule: 4, lessonMinutes: 10, approach: 'hands-on', guidance: 'Skip authentication basics', depth: 'standard', mode: 'replace', resourceIds: [] });
    expect(await screen.findByText('Reading "api.docx" (part 2 of 3)')).toBeInTheDocument();
    expect(screen.getAllByText(/you can leave this page/i).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /^draft the outline$/i })).toBeNull();
  });

  const proposal = () => ({
    title: 'API course', modules: [
      { ...newModule('Getting in'), id: 'pm1', lessons: [{ ...goodLesson('pl1', 'Get a token'), minutes: 8 }, { ...goodLesson('pl2', 'Refresh a token'), minutes: 8 }] },
      { ...newModule('Sending'), id: 'pm2', lessons: [{ ...goodLesson('pl3', 'Send an envelope'), minutes: 8, notes: 'Drafted from: api.docx.' }] },
    ],
    glossary: [{ term: 'Token', definition: 'A short-lived credential.' }], questions: ['Get a token: Which environment should the example use?', 'Send an envelope: Who signs?'], unusedResources: ['old.docx'], weak: ['Refresh a token'],
    coverage: [{ item: 'Authenticate', covered: true, lessons: [] }, { item: 'Handle webhooks', covered: false, lessons: [] }],
    shape: { modules: 2, lessonsPerModule: 2, lessons: 3, minutes: 24 }, options: { modules: 2, lessonsPerModule: 2, lessonMinutes: 8, totalHours: 0, depth: 'standard', approach: 'concepts', mode: 'replace', guidance: '', resourceIds: [] },
    stats: { aiCalls: 9, plannedLessons: 3, repaired: 1, addedForCoverage: 0 }, resources: [],
  });
  const doneJob = () => ({ id: 'j9', status: 'done', progress: null, result: proposal(), error: null, created_at: '' });

  it('shows the proposed outline with what is missing, and uses only the modules that are ticked', async () => {
    api.get.mockResolvedValue(session(doc()));
    api.latestDraft.mockResolvedValue(doneJob());
    workspace();
    fireEvent.click(await screen.findByRole('tab', { name: /outline/i }));
    expect(await screen.findByText(/The proposed outline: API course/)).toBeInTheDocument();
    expect(screen.getByText(/Not taught by any lesson: Handle webhooks/)).toBeInTheDocument();
    expect(screen.getByText(/These documents were not used: old\.docx/)).toBeInTheDocument();
    expect(screen.getByText(/Still thin after a second try: Refresh a token/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Sending/ }));                                // open module 2 to read its lessons
    expect(screen.getByText('Drafted from: api.docx.')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /use module 1: getting in/i })).toBeChecked();
  });

  it('replaces the outline with the chosen modules, adds the new terms once, and keeps the open questions as a note', async () => {
    api.get.mockResolvedValue(session(doc()));
    api.latestDraft.mockResolvedValue(doneJob());
    workspace();
    fireEvent.click(await screen.findByRole('tab', { name: /outline/i }));
    await screen.findByText(/The proposed outline/);
    fireEvent.click(screen.getByRole('checkbox', { name: /use module 2: sending/i }));                    // leave module 2 out
    fireEvent.click(screen.getByRole('radio', { name: /replace the current outline/i }));
    fireEvent.click(screen.getByRole('button', { name: /use 1 of 2 modules/i }));
    expect(screen.getByRole('button', { name: 'Open module 1' })).toHaveTextContent('Getting in');
    expect(screen.queryByRole('button', { name: 'Open module 2' })).toBeNull();                          // the old module and the unticked one are gone
    fireEvent.click(screen.getByRole('tab', { name: /notes/i }));
    expect(screen.getByLabelText('Note 1 title')).toHaveValue('Open questions from the outline draft');
    expect(screen.getByLabelText('Note 1 text')).toHaveValue('- Get a token: Which environment should the example use?');   // only the question of a kept lesson
    expect(screen.getByDisplayValue('A short-lived credential.')).toBeInTheDocument();
  });

  it('adds the new modules after the ones already there', async () => {
    api.get.mockResolvedValue(session(doc()));
    api.latestDraft.mockResolvedValue({ ...doneJob(), result: { ...proposal(), options: { ...proposal().options, mode: 'append' } } });
    workspace();
    fireEvent.click(await screen.findByRole('tab', { name: /outline/i }));
    await screen.findByText(/The proposed outline/);
    fireEvent.click(screen.getByRole('button', { name: /use this outline/i }));
    expect(screen.getByRole('button', { name: 'Open module 1' })).toHaveTextContent('Risk clauses');
    expect(screen.getByRole('button', { name: 'Open module 3' })).toHaveTextContent('Sending');
  });

  it('does not break when a finished job only read the documents (it has no draft settings or modules)', async () => {
    api.get.mockResolvedValue(session(doc()));
    api.latestDraft.mockResolvedValue({ id: 'j7', status: 'done', progress: null, error: null, created_at: '', result: { analyzedOnly: true, resources: [{ id: 'r1', name: 'api.docx', analysed: true, summary: '6 topics' }], note: 'The documents were read.' } });
    workspace();
    expect(await screen.findByLabelText('Topic')).toBeInTheDocument();                                    // the page opened
    fireEvent.click(screen.getByRole('tab', { name: /outline/i }));
    expect(await screen.findByText(/The documents were read\./)).toBeInTheDocument();      // the panel opens by itself for a finished job
    expect(screen.getAllByText(/at 8 minutes a lesson/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /dismiss/i }));
    expect(screen.queryByText(/The documents were read\./)).toBeNull();
  });

  it('lets a finished proposal be discarded, and does not show it again', async () => {
    api.get.mockResolvedValue(session(doc()));
    api.latestDraft.mockResolvedValue(doneJob());
    localStorage.clear();
    workspace();
    fireEvent.click(await screen.findByRole('tab', { name: /outline/i }));
    await screen.findByText(/The proposed outline/);
    fireEvent.click(screen.getByRole('button', { name: /^discard$/i }));
    expect(screen.queryByText(/The proposed outline/)).toBeNull();
    expect(localStorage.getItem('discovery:proposal-closed:j9')).toBe('1');
  });

  it('fills the brief from an uploaded Markdown or Word file, ticking only what is new', async () => {
    const d = doc(); d.brief.audience = 'Already written audience here';
    api.get.mockResolvedValue(session(d));
    api.addFile.mockResolvedValue({ id: 'r9', extracted: 'ok', chars: 5000 });
    api.fillBrief.mockResolvedValue({ model: 'm', sampled: false, brief: { topic: 'Contract redlining', audience: 'Someone else entirely', level: 'advanced', goal: 'Negotiate the riskiest clauses in a vendor contract', duration: '3 weeks', tone: '' }, requirements: { must: ['Indemnity', 'Termination'], avoid: [], examples: [], facts: [] }, glossary: [{ term: 'Indemnity', definition: 'A promise.' }], notes: [] });
    workspace();
    await screen.findByLabelText('Topic');
    const file = new File(['# Spec'], 'spec.md', { type: 'text/markdown' });
    fireEvent.change(screen.getByLabelText(/upload a markdown or word file/i), { target: { files: [file] } });
    expect(await screen.findByText(/Found in/)).toBeInTheDocument();
    expect(api.addFile).toHaveBeenCalledWith('d1', file, 'Brief document');
    expect(api.fillBrief).toHaveBeenCalledWith('d1', 'r9');
    expect(screen.getByRole('checkbox', { name: /Audience/ })).not.toBeChecked();                       // already has text: not ticked
    expect(screen.getByRole('checkbox', { name: /Goal/ })).not.toBeChecked();                           // the form has a goal already
    fireEvent.click(screen.getByRole('checkbox', { name: /Goal/ }));                                      // the creator prefers the document's
    expect(screen.getByRole('checkbox', { name: /Level/ })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: /use the ticked parts/i }));
    expect(screen.getByLabelText('Goal')).toHaveValue('Negotiate the riskiest clauses in a vendor contract');
    expect(screen.getByLabelText('Audience')).toHaveValue('Already written audience here');
    expect(screen.getByLabelText('Level')).toHaveValue('Advanced');
    expect(screen.getByLabelText('Duration')).toHaveValue('3 weeks');
    expect(screen.getByDisplayValue(/Termination/)).toBeInTheDocument();                                  // added to "must cover"
  });

  it('says plainly when a file gave no text', async () => {
    api.get.mockResolvedValue(session(doc()));
    api.addFile.mockResolvedValue({ id: 'r9', extracted: 'failed', chars: 0 });
    workspace();
    await screen.findByLabelText('Topic');
    fireEvent.change(screen.getByLabelText(/upload a markdown or word file/i), { target: { files: [new File(['x'], 'scan.docx')] } });
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(api.fillBrief).not.toHaveBeenCalled();
  });

  it('points to the next step from where the discovery stands', async () => {
    const empty = emptyDoc(); empty.brief.level = 'Beginner';
    api.get.mockResolvedValue(session(empty));
    workspace();
    expect((await screen.findAllByText('Describe the course')).length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByRole('tab', { name: /resources/i })[0]);
    expect(screen.getAllByText('Describe the course').length).toBeGreaterThan(0);
  });

  it('shows what the AI found in a document it has read', async () => {
    api.get.mockResolvedValue(session(doc(), { resources: [{ id: 'r1', kind: 'file', name: 'api.docx', url: '', mime: '', size: 9, note: '', extracted: 'ok', chars: 9000, created_at: '', analyzed_at: '2026-12-06', a_topics: 2, a_terms: 1, a_procedures: 1, a_minutes: 12, a_summary: 'About the API.' }] }));
    api.analysis.mockResolvedValue({ id: 'r1', name: 'api.docx', analyzed_at: 'x', analysis: { title: 'API guide', summary: 'How to use it.', level: 'basic', minutesToRead: 12, words: 2600, partsRead: 2, partsFailed: 0, truncated: false, sections: [{ title: 'Auth', summary: 'Tokens' }], topics: [{ name: 'Tokens', summary: 'Get one', level: 'basic' }], terms: [{ term: 'JWT', definition: 'A token.' }], procedures: [], facts: ['Tokens last one hour'], examples: [], warnings: ['Do not share keys'] } });
    workspace();
    fireEvent.click(await screen.findByRole('tab', { name: /resources/i }));
    expect(screen.getByText('Read in full: 2 topics, 1 terms, about 12 min')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /what the ai found/i }));
    expect(await screen.findByText('Tokens last one hour')).toBeInTheDocument();
    expect(screen.getByText('Do not share keys')).toBeInTheDocument();
    expect(screen.getByText(/JWT: A token\./)).toBeInTheDocument();
    expect(screen.getByText(/2,600 words, 2 parts read/)).toBeInTheDocument();
  });

  it('offers to read documents that have not been read, in the background', async () => {
    api.get.mockResolvedValue(session(doc(), { resources: [{ id: 'r1', kind: 'file', name: 'api.docx', url: '', mime: '', size: 9, note: '', extracted: 'ok', chars: 9000, created_at: '' }] }));
    api.startDraft.mockResolvedValue({ jobId: 'j2', started: true });
    workspace();
    fireEvent.click(await screen.findByRole('tab', { name: /resources/i }));
    fireEvent.click(screen.getByRole('button', { name: /read the new document now/i }));
    await waitFor(() => expect(api.startDraft).toHaveBeenCalledWith('d1', {}, true));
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

  it('previews an imported zip, then sends it for approval without touching the plan', async () => {
    api.get.mockResolvedValue(session(doc()));
    const preview = { changes: [{ kind: 'changed', area: 'lesson', label: 'Indemnity', detail: 'key points' }, { kind: 'added', area: 'lesson', label: 'Termination' }], issues: [], readiness: { score: 80, ready: true }, baseVersion: 1, fromVersion: 1, newResources: 0, applied: false };
    api.previewImport.mockResolvedValue(preview);
    api.applyImport.mockResolvedValue({ ...preview, applied: false, proposed: 'p1' });
    workspace();
    fireEvent.click(await screen.findByRole('tab', { name: /export and import/i }));
    const zip = new File(['zip'], 'edited.zip', { type: 'application/zip' });
    fireEvent.change(screen.getByLabelText('Choose the zip'), { target: { files: [zip] } });
    expect(await screen.findByText('1 added, 1 changed')).toBeInTheDocument();
    expect(screen.getByText('Termination')).toBeInTheDocument();
    expect(api.applyImport).not.toHaveBeenCalled();            // nothing is sent before the creator asks
    fireEvent.click(screen.getByRole('button', { name: /send 2 changes for approval/i }));
    await waitFor(() => expect(api.applyImport).toHaveBeenCalledWith('d1', zip, 1, false));
    fireEvent.click(screen.getByRole('tab', { name: /notes/i }));
    expect(screen.queryByLabelText('Note 1 title')).toBeNull();   // D6: the plan itself did not change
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
    expect(screen.getAllByText(/what a learner can do after the course/i).length).toBeGreaterThan(0);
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
