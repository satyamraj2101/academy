// The redesigned AI Engine page: tabs, an overview of the key numbers and what needs attention, and tables that show every fact at once.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';

const admin = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock('../admin/hooks/useD1Query', () => ({ adminFetch: admin.fetch }));
vi.mock('../lib/toast', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import AiEnginePage from '../admin/pages/academy/AiEnginePage';
import { DataTable, type Column } from '../admin/components/engine/DataTable';
import { scriptCapacity, renderCapacity } from '../../functions/api/admin/academy/_aiEngine';
import { accountRows, attention } from '../admin/components/engine/engineView';

const soon = new Date(Date.now() + 25 * 60_000).toISOString();
const accounts = [
  { id: 'a1', provider: 'gemini', slot: 1, label: 'Satyam Google project', enabled: true, cap: null, notes: '' },
  { id: 'a2', provider: 'gemini', slot: 2, label: 'Aditya Google project', enabled: true, cap: 200, notes: '' },
  { id: 'a3', provider: 'groq', slot: 1, label: 'Groq one', enabled: true, cap: null, notes: '' },
  { id: 'a4', provider: 'groq', slot: 2, label: 'Groq two', enabled: true, cap: null, notes: '' },
];
const entry = (provider: string, slot: number, model: string, over: any = {}) => ({ key: `${provider}${slot > 1 ? `#${slot}` : ''}:${model}`, provider, slot, model, roles: ['script'], configured: true, ok: true, ms: 310, error: null, limits: { rpd: 450, rpm: 13, tpd: 200000, concurrency: 2 }, callsToday: 70, cooldownUntil: null, reason: '', ...over });
const failuresData = (over: any = {}) => ({ paused: { all: false, allReason: '', courses: [] }, isPaused: false, items: [], repeats: [{ lessonId: 'L1', title: 'A', n: 4, next: '' }], unrebuildable: [], summary: { window: 'last 24 hours', moved: { scriptsWritten: 3, scriptsReviewed: 2, videosMade: 1 }, failed: 2, parked: 1, waiting: 0, stuck: 0, paused: false }, feed: [], unseen: 0, unseenErrors: 0, backup: { note: 'x' }, spend: { allowPaid: false, freeCreditUsd: 150, by: null, reason: '' }, ...over });
function engine(over: any = {}) {
  const rows = accounts.map(a => ({ provider: a.provider as any, slot: a.slot, enabled: a.enabled, cap: a.cap, healthy: true }));
  return {
    accounts, pages: { geminiKeys: 1, workersAi: true, workers: 1 },
    snapshot: { reportedAt: new Date().toISOString(), updatedAt: new Date(Date.now() - 120_000).toISOString(), workerId: 'w1', reportedBy: 'w1',
      accounts: [{ provider: 'gemini', slot: 1, vars: ['GEMINI_API_KEY'], present: true }, { provider: 'gemini', slot: 2, vars: ['GEMINI_API_KEY_2'], present: true }, { provider: 'groq', slot: 1, vars: ['GROQ_API_KEY'], present: true }, { provider: 'groq', slot: 2, vars: ['GROQ_API_KEY_2'], present: true }],
      entries: [entry('gemini', 1, 'gemini-3.1-flash-lite'), entry('gemini', 2, 'gemini-3.1-flash-lite', { ok: false, ms: 90, error: 'API key not valid' }), entry('groq', 1, 'openai/gpt-oss-120b', { limits: { rpd: 95, tpd: 200000, concurrency: 2 } }), entry('groq', 2, 'openai/gpt-oss-120b', { limits: { rpd: 95, tpd: 200000, concurrency: 2 }, cooldownUntil: soon, reason: 'rate limited' })],
      routes: { script: ['gemini:gemini-3.1-flash-lite', 'groq:openai/gpt-oss-120b', 'groq#2:openai/gpt-oss-120b'] } },
    usage: [{ key: 'gemini:gemini-3.1-flash-lite', provider: 'gemini', slot: 1, day: '2026-12-06', calls: 120, tokens: 800000 }],
    today: [{ key: 'gemini:gemini-3.1-flash-lite', calls: 70, tokens: 59988, cooldownUntil: null, reason: null }, { key: 'groq#2:openai/gpt-oss-120b', calls: 30, tokens: 120000, cooldownUntil: soon, reason: 'rate limited' }],
    jobs: [{ id: 'j1', type: 'lesson_script_write', status: 'done', progress: null, error: null, attempts: 1, created_at: new Date(Date.now() - 600_000).toISOString(), started_at: '2026-12-06T10:00:00Z', finished_at: '2026-12-06T10:00:55Z' }, { id: 'j2', type: 'lesson_video_render', status: 'failed', progress: null, error: 'No frames were produced', attempts: 2, created_at: new Date().toISOString() }],
    queue: { waiting: 1, running: 2 },
    capacity: { scripts: scriptCapacity(rows), render: renderCapacity(1, null), batchOf16: { scriptDays: 1, renderHours: 2.1, renderUsd: 9.92 }, leftToday: 8, waitingScripts: 41, daysToClear: 2 },
    spend: { month: '2026-12', scriptsWritten: 9, videosRendered: 4, estimatedUsd: 2.48, perVideoUsd: 0.62, note: '', budget: { monthlyUsd: 150, warnPct: 80, state: 'ok', pct: 2, leftUsd: 147.52 } },
    vault: { ready: true, problem: '', canEdit: true },
    ...over,
  };
}
const jobRow = (o: any = {}) => ({ id: 'job-aaaa-1111', type: 'lesson_script_write', typeName: 'Write a script', status: 'done', state: 'done', courseId: 'c1', courseTitle: 'Contract Basics', lessonId: 'l1', lessonTitle: 'What is a contract', attempts: 1, createdAt: new Date(Date.now() - 600_000).toISOString(), startedAt: null, finishedAt: null, runAfter: null, lockedUntil: null, ranOn: '', account: '', createdBy: 'sam@x.y', priority: 0, step: '', error: '', errorPlain: '', errorNext: '', why: { kind: 'done', text: 'Finished.' }, ...o });
const jobPage = (jobs: any[] = [jobRow(), jobRow({ id: 'job-bbbb-2222', type: 'lesson_video_render', typeName: 'Render a video', status: 'failed', state: 'failed', error: 'No frames were produced', errorPlain: 'Something went wrong making the video. No frames were produced', why: { kind: 'failed', text: 'Something went wrong making the video.' } })]) => ({ jobs, total: jobs.length, more: false, limit: 50, offset: 0, pageMax: 100, counts: { byStatus: { done: 1, failed: 1 }, byType: { lesson_script_write: 1, lesson_video_render: 1 }, windowDays: 30, olderActive: 0 }, paused: { all: false, allReason: '', courses: [] }, proposals: [], now: new Date().toISOString(), me: { email: 'sam@x.y', bulk: true, person: true } });
const serve = (e = engine(), f: any = failuresData()) => admin.fetch.mockImplementation(async (path: string, o?: any) => (o?.method === 'POST' ? { ok: true } : path.startsWith('/academy/failures') ? f : path.startsWith('/academy/job-queue') ? jobPage() : e));
beforeEach(() => { window.history.replaceState(null, '', '/'); vi.clearAllMocks(); serve(); });
const open = async (name: string) => fireEvent.click(await screen.findByRole('tab', { name: new RegExp(name) }));

describe('the layout', () => {
  it('has a tab for each part, opens on the overview, and remembers the tab in the address', async () => {
    render(<AiEnginePage />);
    const tabs = await screen.findAllByRole('tab');
    expect(tabs.map(t => t.textContent?.replace(/\d+$/, ''))).toEqual(['Overview', 'Accounts and keys', 'Modal workspaces', 'Capacity', 'Queue and jobs', 'Failures', 'Spend and settings']);
    expect(screen.getByRole('tab', { name: /Overview/, selected: true })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Capacity' }));
    expect(window.location.hash).toBe('#capacity');
    expect(screen.getByRole('tab', { name: 'Capacity', selected: true })).toBeInTheDocument();
  });

  it('opens on the tab named in the address', async () => {
    window.history.replaceState(null, '', '/#queue');
    render(<AiEnginePage />);
    expect(await screen.findByRole('table', { name: 'Jobs in the queue' })).toBeInTheDocument();
  });
});

describe('overview', () => {
  it('puts the key numbers on one screen, and lists what needs attention, worst first, with a way to open each', async () => {
    render(<AiEnginePage />);
    expect(await screen.findByText('Needs attention')).toBeInTheDocument();
    const dl = document.querySelector('dl')!;
    expect(dl).toHaveTextContent('Running');                                              // pause state
    expect(dl).toHaveTextContent('Lesson scripts a day'); expect(dl).toHaveTextContent('Videos at once'); expect(dl).toHaveTextContent('$2.48');
    const items = screen.getAllByRole('listitem').map(li => li.textContent || '');
    const bad = items.findIndex(t => /Aditya Google project is not working: API key not valid/.test(t));
    const waiting = items.findIndex(t => /41 lesson scripts are waiting/.test(t));
    expect(bad).toBeGreaterThanOrEqual(0); expect(waiting).toBeGreaterThan(bad);          // an error comes before a note
    expect(screen.getByText(/2 jobs failed in the last day/)).toBeInTheDocument();
    expect(screen.getByText(/1 job is parked after repeated failures/)).toBeInTheDocument();
    expect(screen.getByText(/Groq two is waiting until/)).toBeInTheDocument();
    fireEvent.click(within(screen.getByText(/Aditya Google project is not working/).closest('li')!).getByRole('button', { name: 'Open' }));
    expect(await screen.findByRole('table', { name: 'Connected accounts' })).toBeInTheDocument();
  });

  it('says so when nothing needs a person', async () => {
    const calm = engine({ accounts: [accounts[0]], snapshot: { ...engine().snapshot, entries: [entry('gemini', 1, 'gemini-3.1-flash-lite')], accounts: [{ provider: 'gemini', slot: 1, vars: ['GEMINI_API_KEY'], present: true }] }, today: [], capacity: { ...engine().capacity, waitingScripts: 0 } });
    serve(calm, failuresData({ summary: { window: '', moved: { scriptsWritten: 0, scriptsReviewed: 0, videosMade: 0 }, failed: 0, parked: 0, waiting: 0, stuck: 0, paused: false }, repeats: [] }));
    render(<AiEnginePage />);
    expect(await screen.findByText('Nothing needs you right now.')).toBeInTheDocument();
  });

  it('pauses the whole engine from the overview, with the reason', async () => {
    vi.spyOn(window, 'prompt').mockReturnValue('Looked wrong overnight');
    render(<AiEnginePage />);
    fireEvent.click(await screen.findByRole('button', { name: /pause everything/i }));
    await waitFor(() => expect(admin.fetch).toHaveBeenCalledWith('/academy/failures', expect.objectContaining({ body: expect.stringContaining('"action":"pause"') })));
    expect(JSON.parse(admin.fetch.mock.calls.find(c => c[1]?.method === 'POST')![1].body)).toEqual({ action: 'pause', scope: 'all', reason: 'Looked wrong overnight' });
  });

  it('shows the paused state and offers to switch back on', async () => {
    serve(engine(), failuresData({ paused: { all: true, allReason: 'Looked wrong overnight', courses: [] }, isPaused: true }));
    render(<AiEnginePage />);
    expect(await screen.findByText('Paused')).toBeInTheDocument();
    expect(screen.getByText(/Looked wrong overnight/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /switch it back on/i }));
    await waitFor(() => expect(admin.fetch).toHaveBeenCalledWith('/academy/failures', expect.objectContaining({ body: expect.stringContaining('"action":"resume"') })));
  });
});

describe('accounts table', () => {
  it('shows every fact of every account at once: status, calls and tokens against their limits, at once, waiting, last error', async () => {
    render(<AiEnginePage />);
    await open('Accounts and keys');
    const table = await screen.findByRole('table', { name: 'Connected accounts' });
    const headers = within(table).getAllByRole('columnheader').map(h => h.textContent?.trim());
    expect(headers).toEqual(expect.arrayContaining(['Account', 'Status', 'Key', 'Calls today', 'Tokens today', 'At once', 'Waiting', 'Last error', 'Daily cap']));
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(4);                                                            // all accounts, no hidden ones
    const g1 = rows.find(r => r.textContent?.includes('Satyam Google project'))!;
    expect(g1).toHaveTextContent('70 of 450 calls'); expect(g1).toHaveTextContent('59,988 of 200,000'); expect(g1).toHaveTextContent('Works, 310 ms');
    const g2 = rows.find(r => r.textContent?.includes('Aditya Google project'))!;
    expect(g2).toHaveTextContent('API key not valid'); expect(g2).toHaveTextContent('Failed');
    const q2 = rows.find(r => r.textContent?.includes('Groq two'))!;
    expect(q2).toHaveTextContent('Until'); expect(q2).toHaveTextContent('rate limited'); expect(q2).toHaveTextContent('120,000 of 200,000');
    expect(q2.textContent).toMatch(/\b2\b/);                                                 // two at once
  });

  it('keeps the table header in view, sorts a column, and filters by text', async () => {
    render(<AiEnginePage />);
    await open('Accounts and keys');
    const table = await screen.findByRole('table', { name: 'Connected accounts' });
    expect(within(table).getAllByRole('columnheader')[0].className).toContain('sticky');
    fireEvent.click(within(table).getByRole('button', { name: 'Calls today' }));
    expect(within(table).getByRole('columnheader', { name: /Calls today/ })).toHaveAttribute('aria-sort', 'ascending');
    fireEvent.click(within(table).getByRole('button', { name: 'Calls today' }));
    const first = within(table).getAllByRole('row')[1];
    expect(first).toHaveTextContent('Satyam Google project');                                // most calls first when descending
    fireEvent.change(screen.getByLabelText('Filter connected accounts'), { target: { value: 'groq' } });
    expect(within(table).getAllByRole('row')).toHaveLength(3);                               // header and two Groq accounts
    expect(screen.getByText('2 of 4')).toBeInTheDocument();
  });

  it('allows a second Groq account to be added: both Groq accounts are listed with their own counts', async () => {
    render(<AiEnginePage />);
    await open('Accounts and keys');
    const table = await screen.findByRole('table', { name: 'Connected accounts' });
    expect(within(table).getByText('Groq one')).toBeInTheDocument(); expect(within(table).getByText('Groq two')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /add an account/i }));
    fireEvent.change(screen.getByLabelText('Provider'), { target: { value: 'groq' } });
    expect(screen.queryByText(/allow only one/)).toBeNull();
    expect(screen.getByLabelText('Slot')).toHaveValue('3');
  });

  it('has check all, add an account and per-row test and replace, and never shows a key', async () => {
    render(<AiEnginePage />);
    await open('Accounts and keys');
    expect(await screen.findByRole('button', { name: 'Check all' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /add an account/i })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Add the key here' }).length).toBeGreaterThan(0);
    expect(document.body.innerHTML).not.toMatch(/AIza|gsk_|sk_/);
  });
});

describe('capacity, queue and spend tables', () => {
  it('lists every model with its limits, and the task order as rows', async () => {
    render(<AiEnginePage />);
    await open('Capacity');
    const models = await screen.findByRole('table', { name: 'Models and limits' });
    const headers = within(models).getAllByRole('columnheader').map(h => h.textContent?.trim());
    expect(headers).toEqual(expect.arrayContaining(['Model', 'Account', 'Status', 'Per minute', 'Per day', 'Tokens a day', 'Calls today', 'Last error']));
    expect(within(models).getAllByRole('row')).toHaveLength(5);                              // header and four models
    expect(within(models).getByText('Waiting until', { exact: false })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Scripts a day by account' })).toBeInTheDocument();
  });

  it('lists the jobs in a table, each with its course, lesson and the error in plain words', async () => {
    render(<AiEnginePage />);
    await open('Queue and jobs');
    const table = await screen.findByRole('table', { name: 'Jobs in the queue' });
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(within(table).getAllByText('Contract Basics').length).toBe(2);
    expect(within(table).getAllByText(/Something went wrong making the video/).length).toBeGreaterThan(0);
  });

  it('shows the month in a table, the spending switch, the website settings and the rules', async () => {
    render(<AiEnginePage />);
    await open('Spend and settings');
    const t = await screen.findByRole('table', { name: 'Spend this month' });
    expect(t).toHaveTextContent('$2.48'); expect(t).toHaveTextContent('$150');
    expect(await screen.findByText(/Spending: zero/)).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'The website itself' })).toBeInTheDocument();
    expect(screen.getByText(/Several Groq accounts are connected on the team's confirmation/)).toBeInTheDocument();
  });

  it('the failures tab holds the failures panel', async () => {
    render(<AiEnginePage />);
    await open('Failures');
    expect(await screen.findByText(/The whole engine: running/)).toBeInTheDocument();
    expect(screen.queryByText(/Spending: zero/)).toBeNull();
  });
});

describe('what the page works out', () => {
  it('turns an engine report into one row per account, plus the keys nobody listed', () => {
    const e = engine();
    e.snapshot.accounts.push({ provider: 'cloudflare', slot: 1, vars: ['CF_ACCOUNT_ID', 'CF_API_TOKEN'], present: true });
    const rows = accountRows(e as any);
    expect(rows.map(r => r.label)).toEqual(['Satyam Google project', 'Aditya Google project', 'Groq one', 'Groq two', 'Cloudflare Workers AI 1']);
    expect(rows[1]).toMatchObject({ status: 'not_working', lastError: 'API key not valid' });
    expect(rows[3]).toMatchObject({ cooldownReason: 'rate limited', tokensToday: 120000, tokensLimit: 200000, concurrency: 2 });
    expect(rows[4].account).toBeNull();
  });
  it('orders what needs attention: errors, then warnings, then notes', () => {
    const levels = attention(engine() as any, { paused: { all: true }, summary: { failed: 1, parked: 0, stuck: 0, waiting: 0 } }).map(a => a.level);
    expect(levels).toEqual([...levels].sort((a, b) => ({ error: 0, warn: 1, info: 2 } as any)[a] - ({ error: 0, warn: 1, info: 2 } as any)[b]));
    expect(levels).toContain('error'); expect(levels).toContain('warn'); expect(levels).toContain('info');
  });
});

describe('DataTable', () => {
  type R = { n: string; v: number };
  const cols: Column<R>[] = [{ id: 'n', header: 'Name', sort: r => r.n, render: r => r.n }, { id: 'v', header: 'Value', align: 'right', sort: r => r.v, render: r => r.v }];
  const rows: R[] = [{ n: 'b', v: 2 }, { n: 'a', v: 10 }, { n: 'c', v: 1 }];
  it('sorts numbers as numbers, shows a message when nothing matches, and has no filter box without a filter', () => {
    const { rerender } = render(<DataTable caption="Things" columns={cols} rows={rows} rowKey={r => r.n} />);
    expect(screen.queryByRole('searchbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Value' }));
    expect(within(screen.getByRole('table')).getAllByRole('row').slice(1).map(r => r.textContent)).toEqual(['c1', 'b2', 'a10']);
    rerender(<DataTable caption="Things" columns={cols} rows={rows} rowKey={r => r.n} filterText={r => r.n} />);
    fireEvent.change(screen.getByLabelText('Filter things'), { target: { value: 'zzz' } });
    expect(screen.getByText('No row matches the filter.')).toBeInTheDocument();
  });
});
