import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';

const admin = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock('../admin/hooks/useD1Query', () => ({ adminFetch: admin.fetch }));
vi.mock('../lib/toast', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import AiEnginePage from '../admin/pages/academy/AiEnginePage';
import { toast } from '../lib/toast';
import { scriptCapacity, renderCapacity } from '../../functions/api/admin/academy/_aiEngine';

const accounts = [
  { id: 'a1', provider: 'gemini', slot: 1, label: 'Satyam Google project', enabled: true, cap: null, notes: '' },
  { id: 'a2', provider: 'gemini', slot: 2, label: 'Aditya Google project', enabled: true, cap: 200, notes: '' },
  { id: 'a3', provider: 'groq', slot: 1, label: 'Groq', enabled: false, cap: null, notes: '' },
];
const entry = (provider: string, slot: number, model: string, over: any = {}) => ({ key: `${provider}${slot > 1 ? `#${slot}` : ''}:${model}`, provider, slot, model, roles: ['script'], configured: true, ok: true, ms: 310, error: null, limits: { rpd: 450, rpm: 13 }, callsToday: 70, cooldownUntil: null, reason: '', ...over });
function engine(over: any = {}) {
  const rows = accounts.map(a => ({ provider: a.provider as any, slot: a.slot, enabled: a.enabled, cap: a.cap, healthy: a.provider === 'gemini' && a.slot === 2 ? false : true }));
  return {
    accounts, pages: { geminiKeys: 1, workersAi: true, workers: 1 },
    snapshot: { reportedAt: new Date().toISOString(), updatedAt: new Date(Date.now() - 120_000).toISOString(), workerId: 'w1', reportedBy: 'w1',
      accounts: [{ provider: 'gemini', slot: 1, vars: ['GEMINI_API_KEY'], present: true }, { provider: 'gemini', slot: 2, vars: ['GEMINI_API_KEY_2'], present: false }, { provider: 'groq', slot: 1, vars: ['GROQ_API_KEY'], present: true }, { provider: 'cloudflare', slot: 1, vars: ['CF_ACCOUNT_ID', 'CF_API_TOKEN'], present: true }],
      entries: [entry('gemini', 1, 'gemini-3.1-flash-lite'), entry('gemini', 2, 'gemini-3.1-flash-lite', { ok: false, ms: 90, error: 'API key not valid' }), entry('groq', 1, 'openai/gpt-oss-120b', { limits: { rpd: 900 } })],
      routes: { script: ['gemini:gemini-3.1-flash-lite', 'gemini#2:gemini-3.1-flash-lite', 'groq:openai/gpt-oss-120b'] } },
    usage: [{ key: 'gemini:gemini-3.1-flash-lite', provider: 'gemini', slot: 1, day: '2026-12-05', calls: 60, tokens: 400000 }, { key: 'gemini:gemini-3.1-flash-lite', provider: 'gemini', slot: 1, day: '2026-12-06', calls: 120, tokens: 800000 }],
    today: [{ key: 'gemini:gemini-3.1-flash-lite', calls: 70, tokens: 599880, cooldownUntil: null, reason: null }],
    jobs: [{ id: 'j1', type: 'discovery_draft', status: 'done', progress: null, error: null, attempts: 1, created_at: new Date(Date.now() - 600_000).toISOString(), started_at: '2026-12-06T10:00:00Z', finished_at: '2026-12-06T10:00:55Z' }, { id: 'j2', type: 'lesson_video_render', status: 'failed', progress: null, error: 'No frames were produced', attempts: 2, created_at: new Date().toISOString() }],
    queue: { waiting: 1, running: 2 },
    capacity: { scripts: scriptCapacity(rows), render: renderCapacity(1, null), batchOf16: { scriptDays: 1, renderHours: 2.1, renderUsd: 9.92 }, leftToday: 8, waitingScripts: 41, daysToClear: 2 },
    spend: { month: '2026-12', scriptsWritten: 9, videosRendered: 4, estimatedUsd: 2.48, perVideoUsd: 0.62, note: '' },
    vault: { ready: true, problem: '', canEdit: true },
    ...over,
  };
}
const goTab = async (name: string | RegExp) => { fireEvent.click(await screen.findByRole('tab', { name })); };
const row = (name: string) => screen.getByLabelText(`Daily cap for ${name}`).closest('tr')!;

beforeEach(() => { window.history.replaceState(null, '', '/'); vi.clearAllMocks(); admin.fetch.mockImplementation(async (path: string, o?: any) => (o?.method === 'POST' ? { id: 'new', steps: [{ title: 'Create the key', text: 'Go to the site.' }, { title: 'Put it on the worker', text: 'Add GEMINI_API_KEY_3.', command: 'python -X utf8 -m modal secret create academy-cloud --from-dotenv .env --force' }] } : engine())); });

describe('AI engine console', () => {
  it('shows what the team can make today and what is running', async () => {
    render(<AiEnginePage />);
    expect(await screen.findByText('Lesson scripts a day')).toBeInTheDocument();
    const stat = (k: string) => screen.getByText(k).closest('div')!;
    expect(stat('Lesson scripts a day')).toHaveTextContent('Lesson scripts a day38');                 // 38 from the working project; the broken one and the switched-off Groq count for nothing
    expect(stat('Videos at once')).toHaveTextContent('1');
    expect(stat('Jobs now')).toHaveTextContent('3');
    expect(stat('Jobs now')).toHaveTextContent('2 running, 1 waiting');
    expect(screen.getByText(/Estimated Modal spend, 2026-12/).closest('div')).toHaveTextContent('$2.48');
    expect(screen.getByText('Checked 2 min ago')).toBeInTheDocument();
  });

  it('shows for each account whether its key is on the worker, whether it works, and how much it used today', async () => {
    render(<AiEnginePage />);
    await goTab('Accounts and keys');
    await screen.findByLabelText('Daily cap for Satyam Google project');
    const a = within(row('Satyam Google project'));
    expect(a.getByText('On the worker')).toBeInTheDocument();
    expect(a.getByText(/Works, 310 ms/)).toBeInTheDocument();
    expect(a.getByText('70 of 450 calls')).toBeInTheDocument();
    const b = within(row('Aditya Google project'));
    expect(b.getByText('No key')).toBeInTheDocument();
    expect(b.getByText('Failed')).toBeInTheDocument();
    expect(b.getByText('API key not valid')).toBeInTheDocument();
    expect(screen.getByLabelText('Daily cap for Aditya Google project')).toHaveValue('200');
  });

  it('switches an account on or off, and saves a daily cap when the box is left', async () => {
    render(<AiEnginePage />);
    await goTab('Accounts and keys');
    await screen.findByLabelText('Daily cap for Satyam Google project');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Use Groq' }));
    await waitFor(() => expect(admin.fetch.mock.calls.some(c => c[1]?.method === 'POST' && JSON.parse(c[1].body).enabled === true && JSON.parse(c[1].body).id === 'a3')).toBe(true));
    const cap = screen.getByLabelText('Daily cap for Satyam Google project');
    fireEvent.change(cap, { target: { value: '120x' } });
    expect(cap).toHaveValue('120');
    fireEvent.blur(cap);
    await waitFor(() => expect(admin.fetch.mock.calls.some(c => c[1]?.body && JSON.parse(c[1].body).cap === 120)).toBe(true));
  });

  it('lets a second Groq account be added on the screen, and walks through connecting another Gemini project', async () => {
    render(<AiEnginePage />);
    await goTab('Accounts and keys');
    await screen.findByLabelText('Daily cap for Satyam Google project');
    fireEvent.click(screen.getByRole('button', { name: /add an account/i }));
    fireEvent.change(screen.getByLabelText('Provider'), { target: { value: 'groq' } });
    expect(screen.queryByText(/allow only one/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Another' } });
    expect(screen.getByRole('button', { name: /only list it/i })).toBeEnabled();
    fireEvent.change(screen.getByLabelText('Provider'), { target: { value: 'gemini' } });
    expect(screen.getByLabelText('Slot')).toHaveValue('3');                                           // the next free slot
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Third project' } });
    fireEvent.click(screen.getByRole('button', { name: /only list it/i }));
    expect(await screen.findByText(/Connect Google Gemini, slot 3/)).toBeInTheDocument();
    const body = JSON.parse(admin.fetch.mock.calls.find(c => c[1]?.method === 'POST')![1].body);
    expect(body).toMatchObject({ action: 'save-account', provider: 'gemini', slot: 3, label: 'Third project' });
    expect(screen.getByText(/--from-dotenv \.env --force/)).toBeInTheDocument();
    expect(screen.getAllByText(/never shown again/i).length).toBeGreaterThan(0);
  });

  it('offers to list a key the worker holds that nobody has named', async () => {
    render(<AiEnginePage />);
    await goTab('Accounts and keys');
    expect(await screen.findByText(/The worker holds this key \(CF_ACCOUNT_ID, CF_API_TOKEN\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /add to the list/i }));
    await waitFor(() => expect(JSON.parse(admin.fetch.mock.calls.find(c => c[1]?.method === 'POST')![1].body)).toMatchObject({ provider: 'cloudflare', slot: 1 }));
  });

  it('plans a batch from the capacity: days of scripts, hours of video, money', async () => {
    render(<AiEnginePage />);
    await goTab('Capacity');
    fireEvent.change(await screen.findByLabelText('Plan a batch'), { target: { value: '40' } });
    expect(screen.getByText(/Scripts: about 1,000 requests, 2 days \(it crosses 1 daily limit reset; the queue waits at each limit and carries on by itself\)\./)).toBeInTheDocument();      // 40 lessons at 38 a day
    expect(screen.getByText(/Videos: about 3 hours\./)).toBeInTheDocument();
    expect(screen.getByText(/Modal credit: about \$24\.80\./)).toBeInTheDocument();
    // a whole course of 78 lessons: the multi-day time and the number of requests are shown
    fireEvent.change(screen.getByLabelText('Plan a batch'), { target: { value: '78' } });
    expect(screen.getByText(/Scripts: about 1,950 requests, 3 days \(it crosses 2 daily limit resets;/)).toBeInTheDocument();
  });

  it('shows the order each task tries the accounts in, one row per step, with the broken and switched-off ones marked', async () => {
    render(<AiEnginePage />);
    await goTab('Capacity');
    const table = (await screen.findByRole('table', { name: 'Task order' }));
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('Writing lesson scripts'); expect(rows[0]).toHaveTextContent('gemini-3.1-flash-lite'); expect(rows[0]).toHaveTextContent('Google Gemini');
    expect(rows[1]).toHaveTextContent('Google Gemini 2'); expect(rows[1]).toHaveTextContent('Failed');
    expect(rows[2]).toHaveTextContent('Groq'); expect(rows[2]).toHaveTextContent('Switched off');
  });

  it('warns when scripts are waiting, with what is left today and how long the queue takes', async () => {
    render(<AiEnginePage />);
    await goTab('Capacity');
    expect(await screen.findByText(/41 lesson scripts are waiting\. 8 can still be written today\./)).toBeInTheDocument();
    expect(screen.getByText(/the queue clears in about 3 days/)).toBeInTheDocument();
  });

  it('shows the jobs with what went wrong, from the queue manager', async () => {
    const row = (o: any) => ({ id: 'job-1', type: 'lesson_video_render', typeName: 'Render a video', status: 'failed', state: 'failed', courseId: '', courseTitle: '', lessonId: '', lessonTitle: 'Payment terms', attempts: 2, createdAt: new Date().toISOString(), startedAt: null, finishedAt: null, runAfter: null, lockedUntil: null, ranOn: '', account: '', createdBy: 'sam@x.y', priority: 0, step: '', error: 'No frames were produced', errorPlain: 'No frames were produced', errorNext: '', why: { kind: 'failed', text: 'Try again.' }, ...o });
    const base = admin.fetch.getMockImplementation()!;
    admin.fetch.mockImplementation(async (path: string, o?: any) => path.startsWith('/academy/job-queue') ? { jobs: [row({})], total: 1, more: false, limit: 50, offset: 0, pageMax: 100, counts: { byStatus: { failed: 1 }, byType: { lesson_video_render: 1 }, windowDays: 30, olderActive: 0 }, paused: { all: false, allReason: '', courses: [] }, proposals: [], now: new Date().toISOString(), me: { email: 'sam@x.y', bulk: true, person: true } } : base(path, o));
    render(<AiEnginePage />);
    await goTab('Queue and jobs');
    expect(await screen.findByText('Payment terms')).toBeInTheDocument();
    expect(screen.getByText('No frames were produced')).toBeInTheDocument();
  });

  it('asks every worker to look at itself and waits for the new report', async () => {
    let step = 0;
    admin.fetch.mockImplementation(async (path: string, o?: any) => {
      if (o?.method === 'POST') return { jobId: 'c1', started: true, workers: 1 };
      step++;
      const e = engine(); if (step >= 3) e.snapshot.updatedAt = new Date().toISOString(); return e;
    });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<AiEnginePage />);
    await screen.findByText('Lesson scripts a day');
    fireEvent.click(screen.getByRole('button', { name: /check everything/i }));
    expect(await screen.findByRole('button', { name: /checking/i })).toBeDisabled();
    await vi.advanceTimersByTimeAsync(9000);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('The workers reported back'));
    vi.useRealTimers();
  });

  it('tells the team when nothing has reported yet and no key is ever shown', async () => {
    admin.fetch.mockResolvedValue(engine({ snapshot: null, accounts: [] }));
    render(<AiEnginePage />);
    expect(await screen.findByText(/Nothing is known about the worker yet/)).toBeInTheDocument();
    expect(screen.getByText('No worker has reported yet')).toBeInTheDocument();
    expect(document.body.innerHTML).not.toMatch(/AIza|sk_/);
  });
});

describe('keys stored on the page', () => {
  const GEM = 'AIza' + 'k'.repeat(35);
  const withKey = (over: any = {}) => engine({ accounts: [{ ...accounts[0], key: { provider: 'gemini', slot: 1, last4: 'x9Kf', addedBy: 'satyam@x.com', addedAt: new Date(Date.now() - 3_600_000).toISOString(), replacedAt: null, test: { at: new Date(Date.now() - 600_000).toISOString(), ok: true, ms: 220, message: 'The provider accepted the key.' } } }, accounts[1], accounts[2]], ...over });
  const calls = () => admin.fetch.mock.calls.filter(c => c[1]?.method === 'POST').map(c => JSON.parse(c[1].body));

  it('shows a stored key by its last four characters, who added it, and how the last test went', async () => {
    admin.fetch.mockResolvedValue(withKey());
    render(<AiEnginePage />);
    await goTab('Accounts and keys');
    await screen.findByLabelText('Daily cap for Satyam Google project');
    const a = within(row('Satyam Google project'));
    expect(a.getByText('…x9Kf')).toBeInTheDocument();
    expect(a.getByText(/stored here/)).toBeInTheDocument();
    expect(a.getByText(/Accepted, 220 ms/)).toBeInTheDocument();
    expect(a.getByText(/Added by satyam@x.com/)).toBeInTheDocument();
    expect(a.getByRole('button', { name: 'Test now' })).toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain('AIza');
  });

  it('adds a key to a new account: password boxes, the name of the variable it goes to, cleared after saving', async () => {
    let state: any = engine();
    admin.fetch.mockImplementation(async (_p: string, o?: any) => (o?.method === 'POST' ? { ok: true, replaced: false, last4: 'kkkk', test: { ok: true, ms: 150, message: 'The provider accepted the key.' } } : state));
    render(<AiEnginePage />);
    await goTab('Accounts and keys');
    await screen.findByLabelText('Daily cap for Satyam Google project');
    fireEvent.click(screen.getByRole('button', { name: /add an account/i }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Third project' } });
    const box = screen.getByLabelText('API key') as HTMLInputElement;
    expect(box.type).toBe('password'); expect(box.autocomplete).toBe('off');
    const submit = screen.getByRole('button', { name: /test and store the key/i });
    expect(submit).toBeDisabled();
    fireEvent.change(box, { target: { value: `  ${GEM}  ` } });
    state = withKey();
    fireEvent.click(submit);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('The key was stored', expect.stringContaining('kkkk')));
    expect(calls()[0]).toEqual({ action: 'save-key', provider: 'gemini', slot: 3, values: { GEMINI_API_KEY_3: `  ${GEM}  ` }, label: 'Third project' });
    expect(document.body.innerHTML).not.toContain('kkkkkkkkkk');                                                   // nothing of the key is left on the page
  });

  it('shows why a key was refused, and keeps the form open without the key being shown', async () => {
    admin.fetch.mockImplementation(async (_p: string, o?: any) => { if (o?.method === 'POST') throw new Error(JSON.stringify({ error: 'The provider refused the key (400): API key not valid.' })); return engine(); });
    render(<AiEnginePage />);
    await goTab('Accounts and keys');
    await screen.findByLabelText('Daily cap for Satyam Google project');
    fireEvent.click(screen.getByRole('button', { name: /add an account/i }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Bad' } });
    fireEvent.change(screen.getByLabelText('API key'), { target: { value: GEM } });
    fireEvent.click(screen.getByRole('button', { name: /test and store the key/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The provider refused the key (400): API key not valid.');
    expect(screen.getByRole('button', { name: /test and store the key/i })).toBeEnabled();
  });

  it('replaces, tests and removes a stored key', async () => {
    admin.fetch.mockImplementation(async (_p: string, o?: any) => {
      if (!o?.method) return withKey();
      const b = JSON.parse(o.body);
      if (b.action === 'test-key') return { test: { ok: true, ms: 90, message: 'The provider accepted the key.' } };
      if (b.action === 'delete-key') return { ok: true, note: 'The stored key was removed.' };
      return { ok: true, replaced: true, last4: 'ABCD', test: { ok: true, ms: 1, message: 'ok' } };
    });
    window.confirm = vi.fn(() => true);
    render(<AiEnginePage />);
    await goTab('Accounts and keys');
    await screen.findByLabelText('Daily cap for Satyam Google project');
    const a = within(row('Satyam Google project'));
    fireEvent.click(a.getByRole('button', { name: 'Test now' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Tested', 'The provider accepted the key.'));
    fireEvent.click(a.getByRole('button', { name: 'Replace the key' }));
    fireEvent.change(screen.getByLabelText('API key'), { target: { value: GEM } });
    fireEvent.click(screen.getByRole('button', { name: /test and replace the key/i }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('The key was replaced', expect.stringContaining('ABCD')));
    expect(calls().find(c => c.action === 'save-key')).toMatchObject({ provider: 'gemini', slot: 1, values: { GEMINI_API_KEY: GEM } });
    fireEvent.click(a.getByRole('button', { name: 'Remove the key' }));
    await waitFor(() => expect(calls().some(c => c.action === 'delete-key' && c.provider === 'gemini' && c.slot === 1)).toBe(true));
  });

  it('asks for two values for Cloudflare, and tells apart a key from the console and one from the worker\'s own secret', async () => {
    const e = withKey(); e.snapshot.accounts[0].source = 'vault';
    admin.fetch.mockResolvedValue(e);
    render(<AiEnginePage />);
    await goTab('Accounts and keys');
    await screen.findByLabelText('Daily cap for Satyam Google project');
    expect(within(row('Satyam Google project')).getByText('Worker uses it')).toBeInTheDocument();
    expect(within(row('Groq')).getByText('On the worker')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /add an account/i }));
    fireEvent.change(screen.getByLabelText('Provider'), { target: { value: 'cloudflare' } });
    expect(screen.getByLabelText('Account id')).toBeInTheDocument(); expect(screen.getByLabelText('API token')).toBeInTheDocument();
  });

  it('does not offer keys to someone who is not a superadmin, and says so', async () => {
    admin.fetch.mockResolvedValue(withKey({ vault: { ready: true, problem: '', canEdit: false } }));
    render(<AiEnginePage />);
    await goTab('Accounts and keys');
    await screen.findByLabelText('Daily cap for Satyam Google project');
    expect(screen.getByText(/Only a superadmin can add, replace or remove a key/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Replace the key' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /add an account/i }));
    expect(screen.queryByLabelText('API key')).toBeNull();
    expect(screen.getByRole('button', { name: /add and show the steps/i })).toBeInTheDocument();
  });

  it('says plainly when the vault is not set up, and falls back to the terminal steps', async () => {
    admin.fetch.mockResolvedValue(engine({ vault: { ready: false, problem: 'The key vault is not set up: the website has no KEYVAULT_MASTER_KEY secret.', canEdit: true } }));
    render(<AiEnginePage />);
    expect(await screen.findByText(/Keys cannot be stored on this page yet\. The key vault is not set up/)).toBeInTheDocument();
    await goTab('Accounts and keys');
    fireEvent.click(screen.getByRole('button', { name: /add an account/i }));
    expect(screen.queryByLabelText('API key')).toBeNull();
  });
});
