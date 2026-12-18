// The queue manager screen with fixtures: the table, the counts, the filters (which go to the server), the warnings before an action, the typed confirmation for delete,
// what a person without superadmin or a read-only connection can press, and the offers from an outside AI.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';

const admin = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock('../admin/hooks/useD1Query', () => ({ adminFetch: admin.fetch }));
vi.mock('../lib/toast', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { JobsManager } from '../admin/components/engine/JobsManager';

const iso = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
const job = (o: any = {}) => ({ id: 'job-0001-aaaa', type: 'lesson_script_write', typeName: 'Write a script', status: 'failed', state: 'parked', courseId: 'c1', courseTitle: 'Contract Basics', lessonId: 'l1', lessonTitle: 'What is a contract', attempts: 3,
  createdAt: iso(5), startedAt: iso(4), finishedAt: iso(3), runAfter: null, lockedUntil: null, ranOn: 'ws-one', account: '', createdBy: 'sam@x.y', priority: 0, step: '',
  error: 'Runner lost the job 3 times', errorPlain: 'The worker kept losing this job. The worker stopped answering 3 times in a row, so the job was parked instead of retried forever.', errorNext: 'Ask the operator to check the worker, then try again.',
  why: { kind: 'no_tries', text: 'Ran out of tries (3 of 3). The worker kept losing this job.' }, ...o });
const page = (o: any = {}) => {
  const jobs = o.jobs || [job(), job({ id: 'job-0002-bbbb', lessonTitle: 'Payment terms', status: 'queued', state: 'waiting', attempts: 0, error: '', errorPlain: '', errorNext: '', runAfter: new Date(Date.now() + 3600_000).toISOString(), why: { kind: 'quota', text: 'Waiting for free AI quota until 2026-12-17 13:00 UTC. It starts by itself then.' } })];
  return { jobs, total: jobs.length, more: false, limit: 50, offset: 0, pageMax: 100, counts: { byStatus: { failed: 19, queued: 40, done: 120 }, byType: { lesson_script_write: 60, lesson_video_render: 5 }, windowDays: 30, olderActive: 0 },
    paused: { all: false, allReason: '', courses: [] }, proposals: [], now: new Date().toISOString(), me: { email: 'sam@x.y', bulk: true, person: true }, ...o, ...(o.jobs ? { jobs } : { jobs }) };
};
const preview = (o: any = {}) => ({ action: 'retry', preview: true, requested: 1, eligible: 1, changed: 0, skipped: 0, skippedBy: {}, skippedList: [], changedIds: [], warnings: [], needs: {}, renders: null, ...o });
const calls = (path: string) => admin.fetch.mock.calls.filter(c => c[0].startsWith(path));
const posts = () => admin.fetch.mock.calls.filter(c => c[0] === '/academy/job-queue' && c[1]?.method === 'POST').map(c => JSON.parse(c[1].body));

let current: any, onPost: (b: any) => any;
beforeEach(() => {
  vi.clearAllMocks(); current = page();
  onPost = b => (b.preview ? preview() : { ...preview(), preview: false, changed: 1 });
  admin.fetch.mockImplementation(async (path: string, o?: any) => (o?.method === 'POST' ? (path === '/academy/failures' ? { ok: true } : onPost(JSON.parse(o.body))) : current));
});
const pick = async (name: RegExp) => { fireEvent.click(await screen.findByRole('checkbox', { name })); };

describe('the table and the counts', () => {
  it('shows every column, the counts per status and per kind, and why a job is waiting', async () => {
    render(<JobsManager />);
    const table = await screen.findByRole('table', { name: 'Jobs in the queue' });
    for (const h of ['Job', 'Status and why', 'Course', 'Lesson', 'Tries', 'Created', 'Started', 'Finished', 'Wait until', 'Ran on', 'Created by', 'What went wrong']) expect(within(table).getByRole('columnheader', { name: h })).toBeInTheDocument();
    expect(within(table).getAllByText('ws-one').length).toBeGreaterThan(0);
    expect(within(table).getByText('Waiting for free AI quota until 2026-12-17 13:00 UTC. It starts by itself then.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /failed 19/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Write a script 60/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /queued 40/ })).toBeInTheDocument();
  });

  it('shortens a long error with "Show more", which also shows what to do and the recorded text', async () => {
    current = page({ jobs: [job({ errorPlain: `Something went wrong writing the script. ${'x'.repeat(200)}` })] });
    render(<JobsManager />);
    const more = await screen.findByRole('button', { name: 'Show more' });
    expect(screen.queryByText(/What to do:/)).toBeNull();
    fireEvent.click(more);
    expect(screen.getByText(/What to do: Ask the operator/)).toBeInTheDocument();
    expect(screen.getByText(/Recorded: Runner lost the job 3 times/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show less' }));
    expect(screen.queryByText(/What to do:/)).toBeNull();
  });

  it('shows the paused state at the top and lets a person pause or resume one course from the row', async () => {
    current = page({ paused: { all: true, allReason: 'testing', courses: ['c1'] } });
    render(<JobsManager />);
    expect(await screen.findByText(/The whole engine is paused \(testing\)/)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Resume this course' })[0]);
    await waitFor(() => expect(admin.fetch).toHaveBeenCalledWith('/academy/failures', expect.objectContaining({ method: 'POST' })));
    expect(JSON.parse(admin.fetch.mock.calls.find(c => c[0] === '/academy/failures')![1].body)).toMatchObject({ action: 'resume', scope: 'course', courseId: 'c1' });
  });

  it('says how many waiting jobs are older than the window', async () => {
    current = page({ counts: { byStatus: {}, byType: {}, windowDays: 30, olderActive: 2 } });
    render(<JobsManager />);
    expect(await screen.findByText(/2 waiting or running jobs are older than 30 days and hidden/)).toBeInTheDocument();
  });
});

describe('filters go to the server', () => {
  it('sends status, kind, lesson words, dates, only-mine, older and the order; and pages', async () => {
    render(<JobsManager />);
    fireEvent.click(await screen.findByRole('button', { name: /failed 19/ }));
    await waitFor(() => expect(calls('/academy/job-queue?').at(-1)![0]).toContain('status=failed'));
    fireEvent.click(screen.getByRole('button', { name: /Write a script 60/ }));
    fireEvent.change(screen.getByLabelText(/Lesson title or job id/), { target: { value: 'payment' } });
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-01' } });
    fireEvent.click(screen.getByLabelText('Only jobs I started'));
    fireEvent.click(screen.getByLabelText('Include older jobs'));
    fireEvent.change(screen.getByLabelText('Order'), { target: { value: 'next' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    await waitFor(() => { const q = new URLSearchParams(calls('/academy/job-queue?').at(-1)![0].split('?')[1]); expect(Object.fromEntries(q)).toMatchObject({ status: 'failed', type: 'lesson_script_write', q: 'payment', from: '2026-12-01', mine: '1', older: '1', sort: 'next', limit: '50', offset: '0' }); });
  });

  it('asks for one page at a time and moves on with "Next page"', async () => {
    current = page({ jobs: Array.from({ length: 50 }, (_, i) => job({ id: `job-${i}-xxxx` })), total: 120 });
    render(<JobsManager />);
    expect(await screen.findByText(/Showing 1 to 50 of 120/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(calls('/academy/job-queue?').at(-1)![0]).toContain('offset=50'));
  });

  it('shows the course filter when a course is clicked, and clears it', async () => {
    render(<JobsManager />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Contract Basics' }))[0]);
    await waitFor(() => expect(calls('/academy/job-queue?').at(-1)![0]).toContain('courseId=c1'));
    fireEvent.click(await screen.findByRole('button', { name: /Course: Contract Basics/ }));
    await waitFor(() => expect(calls('/academy/job-queue?').at(-1)![0]).not.toContain('courseId'));
  });
});

describe('actions', () => {
  it('Retry now: previews first, then sends the ticked job ids', async () => {
    render(<JobsManager />);
    await pick(/Select Write a script What is a contract/);
    fireEvent.click(screen.getByRole('button', { name: 'Retry now' }));
    const dlg = await screen.findByRole('dialog');
    expect(await within(dlg).findByText(/would change/)).toBeInTheDocument();
    expect(posts()[0]).toMatchObject({ action: 'retry', ids: ['job-0001-aaaa'], preview: true });
    fireEvent.click(within(dlg).getByRole('button', { name: 'Retry now' }));
    await waitFor(() => expect(posts().some(b => !b.preview && b.action === 'retry')).toBe(true));
    expect(posts().find(b => !b.preview)).toMatchObject({ ids: ['job-0001-aaaa'] });
  });

  it('shows the new-version warning and keeps the button off until it is ticked', async () => {
    onPost = b => (b.preview ? preview({ warnings: [{ kind: 'new_version', jobId: 'x', text: 'This lesson already has a script waiting for review (version 2). Retrying makes version 3.' }], needs: { ackVersions: true } }) : { ...preview(), preview: false, changed: 1 });
    render(<JobsManager />);
    await pick(/Select Write a script What is a contract/);
    fireEvent.click(screen.getByRole('button', { name: 'Retry now' }));
    const dlg = await screen.findByRole('dialog');
    expect(await within(dlg).findByText('This lesson already has a script waiting for review (version 2). Retrying makes version 3.')).toBeInTheDocument();
    const go = within(dlg).getByRole('button', { name: 'Retry now' });
    expect(go).toBeDisabled();
    fireEvent.click(within(dlg).getByRole('checkbox', { name: /newer version/ }));
    expect(go).toBeEnabled();
    fireEvent.click(go);
    await waitFor(() => expect(posts().find(b => !b.preview)).toMatchObject({ ackVersions: true }));
  });

  it('a render retry shows count times price and needs the cost confirmed', async () => {
    current = page({ jobs: [job({ id: 'r1-aaaa', type: 'lesson_video_render', typeName: 'Render a video' }), job({ id: 'r2-bbbb', type: 'lesson_video_render', typeName: 'Render a video', lessonTitle: 'Payment terms' })] });
    onPost = b => (b.preview ? preview({ requested: 2, eligible: 2, renders: { count: 2, usd: 1.24, each: 0.62 }, needs: { ackRenders: 2 }, warnings: [{ kind: 'render_cost', text: 'This makes 2 video renders on Modal: 2 × about $0.62 = about $1.24 of credit.' }] }) : { ...preview(), preview: false, changed: 2 });
    render(<JobsManager />);
    fireEvent.click(await screen.findByRole('button', { name: 'Select this page' }));
    fireEvent.click(screen.getByRole('button', { name: 'Retry now' }));
    const dlg = await screen.findByRole('dialog');
    expect(await within(dlg).findByText('This makes 2 video renders on Modal: 2 × about $0.62 = about $1.24 of credit.')).toBeInTheDocument();
    const go = within(dlg).getByRole('button', { name: 'Retry now' });
    expect(go).toBeDisabled();
    fireEvent.click(within(dlg).getByRole('checkbox', { name: /I confirm 2 renders, about \$1.24/ }));
    fireEvent.click(go);
    await waitFor(() => expect(posts().find(b => !b.preview)).toMatchObject({ ackRenders: 2 }));
  });

  it('Stop needs a typed reason', async () => {
    render(<JobsManager />);
    await pick(/Select Write a script What is a contract/);
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    const dlg = await screen.findByRole('dialog');
    await within(dlg).findByText(/would change/);
    const go = within(dlg).getByRole('button', { name: 'Stop these jobs' });
    expect(go).toBeDisabled();
    fireEvent.change(within(dlg).getByLabelText('Reason'), { target: { value: 'wrong course' } });
    expect(go).toBeEnabled();
    fireEvent.click(go);
    await waitFor(() => expect(posts().find(b => !b.preview)).toMatchObject({ action: 'stop', reason: 'wrong course' }));
  });

  it('Delay needs a time before it previews', async () => {
    render(<JobsManager />);
    await pick(/Select Write a script Payment terms/);
    fireEvent.click(screen.getByRole('button', { name: 'Delay until' }));
    const dlg = await screen.findByRole('dialog');
    expect(within(dlg).getByRole('button', { name: 'Delay them' })).toBeDisabled();
    expect(posts()).toHaveLength(0);
    fireEvent.change(within(dlg).getByLabelText(/Do not start before/), { target: { value: '2026-12-18T09:00' } });
    await waitFor(() => expect(posts()[0]).toMatchObject({ action: 'delay', preview: true }));
    expect(posts()[0].until).toMatch(/^2026-12-18T/);
  });

  it('"Select all matching" sends the filter, not the ids, and shows the 200 cap', async () => {
    current = page({ jobs: Array.from({ length: 50 }, (_, i) => job({ id: `job-${i}-xxxx`, lessonTitle: `L${i}` })), total: 700, more: true });
    render(<JobsManager />);
    fireEvent.click(await screen.findByRole('button', { name: /Select all 200 matching this filter \(of 700\+, capped at 200\)/ }));
    expect(screen.getByText('200 selected (all matching, at most 200)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry now' }));
    await screen.findByRole('dialog');
    await waitFor(() => expect(posts()[0]).toMatchObject({ action: 'retry', all: true, preview: true }));
    expect(posts()[0].ids).toBeUndefined();
  });

  it('Delete old rows: shows the count, and the button stays off until the count is typed', async () => {
    onPost = b => (b.preview ? preview({ action: 'delete', deleteCount: 37, requested: 37, eligible: 37, needs: { confirm: 'delete 37' } }) : { ...preview({ action: 'delete', deleteCount: 37 }), preview: false, changed: 37 });
    render(<JobsManager />);
    fireEvent.click(await screen.findByRole('button', { name: /Delete old rows/ }));
    const dlg = await screen.findByRole('dialog');
    expect(await within(dlg).findByText('37')).toBeInTheDocument();
    expect(within(dlg).getByText(/Waiting and running jobs are never deleted/)).toBeInTheDocument();
    const go = within(dlg).getByRole('button', { name: 'Delete these rows' });
    fireEvent.change(within(dlg).getByLabelText('Reason'), { target: { value: 'tidy up old runs' } });
    expect(go).toBeDisabled();
    fireEvent.change(within(dlg).getByLabelText(/Type/), { target: { value: 'delete 37' } });
    expect(go).toBeEnabled();
    fireEvent.click(go);
    await waitFor(() => expect(posts().find(b => !b.preview)).toMatchObject({ action: 'delete', confirm: 'delete 37', olderThanDays: 30, reason: 'tidy up old runs' }));
  });

  it('shows what was skipped and why', async () => {
    onPost = b => (b.preview ? preview({ requested: 3, eligible: 1, skipped: 2, skippedBy: { 'it is "queued", only a failed job can be tried again': 2 } }) : preview());
    render(<JobsManager />);
    await pick(/Select Write a script What is a contract/);
    fireEvent.click(screen.getByRole('button', { name: 'Retry now' }));
    expect(await screen.findByText(/2 skipped: it is "queued", only a failed job can be tried again/)).toBeInTheDocument();
  });
});

describe('who can press what', () => {
  it('without superadmin, several jobs at once are refused with a plain note, and Delete is off', async () => {
    current = page({ me: { email: 'ann@x.y', bulk: false, person: true } });
    render(<JobsManager />);
    fireEvent.click(await screen.findByRole('button', { name: 'Select this page' }));
    expect(screen.getByRole('button', { name: 'Retry now' })).toBeDisabled();
    expect(screen.getByText(/needs a superadmin/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Delete old rows/ })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Clear this page' }));
    await pick(/Select Write a script What is a contract/);
    expect(screen.getByRole('button', { name: 'Retry now' })).toBeEnabled();
  });

  it('a read-only connection can look but not act or pause', async () => {
    current = page({ me: { email: 'service-key:bot', bulk: false, person: false }, paused: { all: true, allReason: '', courses: [] } });
    render(<JobsManager />);
    expect(await screen.findByText(/read-only connection/)).toBeInTheDocument();
    await pick(/Select Write a script What is a contract/);
    for (const n of ['Retry now', 'Stop', 'Delay until', 'Run next', 'Release the lock']) expect(screen.getByRole('button', { name: n })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Switch it back on' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pause this course' })).toBeNull();
  });
});

describe('offers from an outside AI', () => {
  const offer = { id: 'p1', action: 'retry', jobIds: ['job-0001-aaaa'], reason: 'They lost their worker overnight', proposedBy: 'ann@x.y', proposedAt: iso(1) };
  it('lists the offer, lets a person review and approve it with the same warnings, or dismiss it', async () => {
    current = page({ proposals: [offer] });
    render(<JobsManager />);
    expect(await screen.findByText(/Retry 1 job/)).toBeInTheDocument();
    expect(screen.getByText(/They lost their worker overnight/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Review and approve' }));
    const dlg = await screen.findByRole('dialog');
    await within(dlg).findByText(/would change/);
    expect(posts()[0]).toMatchObject({ action: 'retry', proposalId: 'p1', preview: true });
    fireEvent.click(within(dlg).getByRole('button', { name: 'Retry now' }));
    await waitFor(() => expect(posts().some(b => b.proposalId === 'p1' && !b.preview)).toBe(true));
  });
  it('dismisses an offer', async () => {
    current = page({ proposals: [offer] });
    render(<JobsManager />);
    fireEvent.click(await screen.findByRole('button', { name: 'Dismiss' }));
    await waitFor(() => expect(posts()).toContainEqual({ action: 'dismiss-proposal', id: 'p1' }));
  });
});
