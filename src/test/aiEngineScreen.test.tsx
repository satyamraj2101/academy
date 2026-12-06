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
    ...over,
  };
}
const row = (name: string) => screen.getByLabelText(`Daily cap for ${name}`).closest('tr')!;

beforeEach(() => { vi.clearAllMocks(); admin.fetch.mockImplementation(async (path: string, o?: any) => (o?.method === 'POST' ? { id: 'new', steps: [{ title: 'Create the key', text: 'Go to the site.' }, { title: 'Put it on the worker', text: 'Add GEMINI_API_KEY_3.', command: 'python -X utf8 -m modal secret create academy-cloud --from-dotenv .env --force' }] } : engine())); });

describe('AI engine console', () => {
  it('shows what the team can make today and what is running', async () => {
    render(<AiEnginePage />);
    expect(await screen.findByText('Lesson scripts a day')).toBeInTheDocument();
    const stat = (k: string) => screen.getByText(k).closest('div')!;
    expect(stat('Lesson scripts a day')).toHaveTextContent('Lesson scripts a day18');                 // 18 from the working project; the broken one and the switched-off Groq count for nothing
    expect(stat('Videos at once')).toHaveTextContent('2');
    expect(stat('Jobs now')).toHaveTextContent('3');
    expect(stat('Jobs now')).toHaveTextContent('2 running, 1 waiting');
    expect(screen.getByText(/Estimated Modal spend, 2026-12/).closest('div')).toHaveTextContent('$2.48');
    expect(screen.getByText('Checked 2 min ago')).toBeInTheDocument();
  });

  it('shows for each account whether its key is on the worker, whether it works, and how much it used today', async () => {
    render(<AiEnginePage />);
    await screen.findByLabelText('Daily cap for Satyam Google project');
    const a = within(row('Satyam Google project'));
    expect(a.getByText('Present')).toBeInTheDocument();
    expect(a.getByText(/Works, 310 ms/)).toBeInTheDocument();
    expect(a.getByText('70 of 450 calls')).toBeInTheDocument();
    const b = within(row('Aditya Google project'));
    expect(b.getByText('Missing')).toBeInTheDocument();
    expect(b.getByText('Failed')).toBeInTheDocument();
    expect(b.getByText('API key not valid')).toBeInTheDocument();
    expect(screen.getByLabelText('Daily cap for Aditya Google project')).toHaveValue('200');
  });

  it('switches an account on or off, and saves a daily cap when the box is left', async () => {
    render(<AiEnginePage />);
    await screen.findByLabelText('Daily cap for Satyam Google project');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Use Groq' }));
    await waitFor(() => expect(admin.fetch.mock.calls.some(c => c[1]?.method === 'POST' && JSON.parse(c[1].body).enabled === true && JSON.parse(c[1].body).id === 'a3')).toBe(true));
    const cap = screen.getByLabelText('Daily cap for Satyam Google project');
    fireEvent.change(cap, { target: { value: '120x' } });
    expect(cap).toHaveValue('120');
    fireEvent.blur(cap);
    await waitFor(() => expect(admin.fetch.mock.calls.some(c => c[1]?.body && JSON.parse(c[1].body).cap === 120)).toBe(true));
  });

  it('refuses a second Groq account on the screen, and walks through connecting another Gemini project', async () => {
    render(<AiEnginePage />);
    await screen.findByLabelText('Daily cap for Satyam Google project');
    fireEvent.click(screen.getByRole('button', { name: /add an account/i }));
    fireEvent.change(screen.getByLabelText('Provider'), { target: { value: 'groq' } });
    expect(screen.getByText(/already has an account, and its terms allow only one/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Another' } });
    expect(screen.getByRole('button', { name: /add and show the steps/i })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Provider'), { target: { value: 'gemini' } });
    expect(screen.getByLabelText('Slot')).toHaveValue('3');                                           // the next free slot
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Third project' } });
    fireEvent.click(screen.getByRole('button', { name: /add and show the steps/i }));
    expect(await screen.findByText(/Connect Google Gemini, slot 3/)).toBeInTheDocument();
    const body = JSON.parse(admin.fetch.mock.calls.find(c => c[1]?.method === 'POST')![1].body);
    expect(body).toMatchObject({ action: 'save-account', provider: 'gemini', slot: 3, label: 'Third project' });
    expect(screen.getByText(/--from-dotenv \.env --force/)).toBeInTheDocument();
    expect(screen.getByText(/Never paste a key into this page/)).toBeInTheDocument();
  });

  it('offers to list a key the worker holds that nobody has named', async () => {
    render(<AiEnginePage />);
    expect(await screen.findByText(/The worker holds this key \(CF_ACCOUNT_ID, CF_API_TOKEN\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /add to the list/i }));
    await waitFor(() => expect(JSON.parse(admin.fetch.mock.calls.find(c => c[1]?.method === 'POST')![1].body)).toMatchObject({ provider: 'cloudflare', slot: 1 }));
  });

  it('plans a batch from the capacity: days of scripts, hours of video, money', async () => {
    render(<AiEnginePage />);
    await screen.findByLabelText('Daily cap for Satyam Google project');
    fireEvent.change(screen.getByLabelText('Plan a batch'), { target: { value: '40' } });
    expect(screen.getByText(/Scripts: 3 days\./)).toBeInTheDocument();                                // 40 lessons at 18 a day
    expect(screen.getByText(/Videos: about 5.3 hours\./)).toBeInTheDocument();
    expect(screen.getByText(/Modal credit: about \$24\.80\./)).toBeInTheDocument();
  });

  it('shows the order each task tries the accounts in, with the broken and switched-off ones marked', async () => {
    render(<AiEnginePage />);
    await screen.findByText('Writing lesson scripts');
    const li = screen.getByText('Writing lesson scripts').closest('li')!;
    expect(within(li).getAllByRole('listitem')).toHaveLength(3);
    expect(li).toHaveTextContent('gemini: gemini-3.1-flash-lite');
    expect(li).toHaveTextContent('gemini 2: gemini-3.1-flash-lite');
  });

  it('warns when scripts are waiting, with what is left today and how long the queue takes', async () => {
    render(<AiEnginePage />);
    expect(await screen.findByText(/41 lesson scripts are waiting\. 8 can still be written today\./)).toBeInTheDocument();
    expect(screen.getByText(/the queue clears in about 3 days/)).toBeInTheDocument();
  });

  it('shows recent jobs with what went wrong', async () => {
    render(<AiEnginePage />);
    expect(await screen.findByText('Outline draft')).toBeInTheDocument();
    expect(screen.getByText(/took 55 s/)).toBeInTheDocument();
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
    await screen.findByLabelText('Daily cap for Satyam Google project');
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
