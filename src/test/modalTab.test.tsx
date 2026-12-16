// The Modal workspaces tab: one row per workspace with every fact in its own column, the totals strip, the row actions, and an add form that never takes a token.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';

const admin = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock('../admin/hooks/useD1Query', () => ({ adminFetch: admin.fetch }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('../lib/toast', () => ({ toast }));

import { ModalTab, useWorkspaces } from '../admin/components/engine/ModalTab';
import { RUNNER_SHA, attention, type WorkspaceRow } from '../admin/components/engine/engineView';

const OLD = '1234567890abcdef1234567890abcdef12345678';
const NEW = RUNNER_SHA || 'f'.repeat(40);
const ws = (id: string, slot: number, over: any = {}) => ({ id, slot, address: `https://${id}--academy-video-web.modal.run`, running: [], rendering: 0, gpusInUse: 0, videosThisMonth: 3, creditUsedUsd: 1.86, freeCreditUsd: 30, creditLeftUsd: 28.14, lastJob: { type: 'lesson_video_render', status: 'done', at: new Date(Date.now() - 3600_000).toISOString(), error: '', lesson: 'Liability' }, source: 'site', hasDeployToken: false, jobsLast4: '', addedBy: null, addedAt: null, spend: { source: 'estimate', usd: 1.86, creditLeftUsd: 28.14, freeCreditUsd: 30, byApp: null, asOf: null, lastInterval: null, stale: false, note: 'No Modal token is stored for this workspace, or its spend has not been read yet.' }, ...over });
const list = (over: any = {}) => ({ workspaces: [ws('satyamraj620', 1, { rendering: 1, gpusInUse: 10, running: [{ jobId: 'r1', type: 'lesson_video_render', lesson: 'Indemnity', since: null }] }), ws('adiroy12266', 2), ws('zed', 3, { source: 'stored', hasDeployToken: true, jobsLast4: '6789', addedBy: 'satyam@x.com', addedAt: new Date(Date.now() - 86400_000).toISOString() })], unassignedVideos: 2, freeCreditUsd: 30, gpuLimit: 10, gpusPerVideo: 10, perVideoUsd: 0.62, videosAtOnceEach: 1, room: true, maxWorkspaces: 9, vault: { ready: true, problem: '' }, canAdd: true, deploy: { configured: false, last4: '', by: null, at: null, repo: 'satyamraj2101/academy' }, ...over });
const probes: Record<string, any> = {
  satyamraj620: { state: 'up', sha: NEW, account: 'satyamraj620', deployedAt: new Date(Date.now() - 7200_000).toISOString(), ms: 210, message: 'The worker answered.' },
  adiroy12266: { state: 'up', sha: OLD, account: 'adiroy12266', deployedAt: '', ms: 300, message: 'The worker answered.' },
  zed: { state: 'unreachable', sha: '', account: '', deployedAt: '', ms: 5, message: 'The address could not be reached (refused). Check that it is typed right and the app is deployed.' },
};
function T() { const w = useWorkspaces(); return <ModalTab w={w} />; }
const serve = (data: any = list()) => admin.fetch.mockImplementation(async (path: string, o?: any) => {
  if (o?.method === 'POST') { const b = JSON.parse(o.body); if (b.action === 'probe') return { id: b.id, probe: probes[b.id] }; if (b.action === 'wake') return { id: b.id, started: true, message: 'The worker was woken.' }; if (b.action === 'save') return { ok: true, replaced: false, probe: probes.satyamraj620, note: 'Stored. The worker will be deployed here at the next automatic deploy.' }; if (b.action === 'delete') return { ok: true, note: 'Forgotten.' }; if (b.action === 'billing-refresh') return { started: true, running: true, message: 'The spend read was started.' }; if (b.action === 'save-github') return { ok: true, message: 'GitHub accepted the token and found the deploy workflow.' }; if (b.action === 'deploy') return { started: true, message: 'The deploy was started.' }; if (b.action === 'deploy-status') return { run: { status: 'in_progress', conclusion: null, at: new Date().toISOString(), url: 'https://github.com/x/y/actions/runs/1', event: 'workflow_dispatch' } }; }
  return data;
});
const rowOf = (name: string) => screen.getByText(name, { selector: 'span.font-medium' }).closest('tr') as HTMLElement;
beforeEach(() => { vi.clearAllMocks(); serve(); });

describe('Modal workspaces tab', () => {
  it('shows one row per workspace with each fact in its own column', async () => {
    render(<T />);
    await screen.findByText('adiroy12266', { selector: 'span.font-medium' });
    await waitFor(() => expect(within(rowOf('zed')).getByText('Unreachable')).toBeInTheDocument());
    for (const h of ['Workspace', 'Worker', 'Build', 'Last deploy', 'Videos at once', 'Voice GPUs', 'Videos this month', 'Spend this month', 'Credit left', 'Last job']) expect(screen.getAllByRole('columnheader').some(c => c.textContent?.includes(h))).toBe(true);
    const mine = rowOf('satyamraj620');
    expect(within(mine).getByText('Up, 210 ms')).toBeInTheDocument();
    expect(within(mine).getByText('1 of 1')).toBeInTheDocument();
    expect(within(mine).getByText(/Indemnity/)).toBeInTheDocument();          // what it is rendering now
    expect(within(mine).getByText('10 of 10')).toBeInTheDocument();            // voice GPUs
    expect(within(mine).getByText(/\$28\.14/)).toBeInTheDocument();
    expect(within(mine).getByText(/Liability/)).toBeInTheDocument();           // last job
    expect(within(rowOf('zed')).getByText(/could not be reached/)).toBeInTheDocument();   // the error in plain words
  });

  it('flags a workspace that is behind main, and shows the totals across workspaces', async () => {
    render(<T />);
    await waitFor(() => expect(within(rowOf('adiroy12266')).getByText('Behind main')).toBeInTheDocument());
    if (RUNNER_SHA) expect(within(rowOf('satyamraj620')).getByText('Current')).toBeInTheDocument();
    const strip = document.querySelector('dl')!;
    expect(within(strip as HTMLElement).getByText('2 of 3')).toBeInTheDocument();     // workspaces up
    expect(within(strip as HTMLElement).getByText('1 of 3')).toBeInTheDocument();     // videos at once
    expect(within(strip as HTMLElement).getByText('Behind main').nextElementSibling?.textContent).toBe('1');
  });

  it('tests a worker, wakes it, copies its address, and shows how to deploy without any token', async () => {
    const clip = vi.fn(async () => {}); Object.assign(navigator, { clipboard: { writeText: clip } });
    render(<T />);
    await screen.findByLabelText('Test adiroy12266');
    admin.fetch.mockClear();
    fireEvent.click(screen.getByLabelText('Test adiroy12266'));
    await waitFor(() => expect(admin.fetch.mock.calls.some(c => JSON.parse(c[1].body).action === 'probe' && JSON.parse(c[1].body).id === 'adiroy12266')).toBe(true));
    fireEvent.click(screen.getByLabelText('Wake adiroy12266'));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('The worker was woken.'));
    fireEvent.click(screen.getByLabelText('Copy the address of adiroy12266'));
    await waitFor(() => expect(clip).toHaveBeenCalledWith('https://adiroy12266--academy-video-web.modal.run'));
    fireEvent.click(screen.getByLabelText('How to deploy an update to adiroy12266'));
    expect(await screen.findByText(/deploy-modal-all.ps1 -Profiles adiroy12266/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /deploy workflow/i })).toHaveAttribute('href', expect.stringContaining('deploy-modal.yml'));
    expect(screen.getByText(/Nothing here shows|Tokens are never shown again/)).toBeInTheDocument();
  });

  it('the add form takes the tokens in password boxes, sends them once, and clears them; nothing comes back', async () => {
    render(<T />);
    await screen.findByText('Add a workspace or replace its tokens');
    for (const l of ['Wake token', 'Modal token ID', 'Modal token secret']) expect(screen.getByLabelText(l)).toHaveAttribute('type', 'password');
    expect(screen.getByLabelText('Workspace name')).not.toHaveAttribute('type', 'password');
    fireEvent.change(screen.getByLabelText('Workspace name'), { target: { value: 'newone' } });
    fireEvent.change(screen.getByLabelText('Wake address'), { target: { value: 'https://newone--academy-video-web.modal.run' } });
    fireEvent.change(screen.getByLabelText('Wake token'), { target: { value: 'wake-token-newone-0123456789' } });
    fireEvent.change(screen.getByLabelText('Modal token ID'), { target: { value: 'ak-newid' } });
    fireEvent.change(screen.getByLabelText('Modal token secret'), { target: { value: 'as-newsecret' } });
    admin.fetch.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /Save and test/ }));
    expect(await screen.findByText('The worker answered')).toBeInTheDocument();
    const call = admin.fetch.mock.calls.find(c => c[1]?.method === 'POST' && JSON.parse(c[1].body).action === 'save')!;
    expect(JSON.parse(call[1].body)).toMatchObject({ name: 'newone', jobsToken: 'wake-token-newone-0123456789', modalTokenId: 'ak-newid', modalTokenSecret: 'as-newsecret' });
    expect((screen.getByLabelText('Wake token') as HTMLInputElement).value).toBe('');           // cleared after saving
    expect((screen.getByLabelText('Modal token secret') as HTMLInputElement).value).toBe('');
    expect(document.body.textContent).not.toContain('as-newsecret');
  });

  it('shows what is stored for a workspace without any token, and can remove a stored one', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<T />);
    await screen.findByLabelText('How to deploy an update to zed');
    expect(within(rowOf('zed')).getByText(/Added here, deploys automatically/)).toBeInTheDocument();
    expect(within(rowOf('adiroy12266')).getByText('Site setting')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('How to deploy an update to zed'));
    expect(await screen.findByText(/ends in 6789/)).toBeInTheDocument();
    expect(screen.getByText(/the site deploys the worker here automatically/)).toBeInTheDocument();
    admin.fetch.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Remove workspace' }));
    await waitFor(() => expect(admin.fetch.mock.calls.some(c => c[1]?.method === 'POST' && JSON.parse(c[1].body).action === 'delete' && JSON.parse(c[1].body).name === 'zed')).toBe(true));
  });

  it('only a superadmin gets the form, and nothing can be added while the vault is not set up', async () => {
    serve(list({ canAdd: false }));
    const first = render(<T />);
    expect(await screen.findByText(/Only a superadmin can add or change a workspace/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Wake token')).toBeNull();
    first.unmount();
    serve(list({ vault: { ready: false, problem: 'The website has no KEYVAULT_MASTER_KEY secret.' } }));
    render(<T />);
    expect(await screen.findByText(/Tokens cannot be stored yet/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Wake token')).toBeNull();
  });

  it('puts workspace problems in the needs-attention list: behind main, unreachable, credit nearly gone', () => {
    const base = (over: any): WorkspaceRow => ({ ...ws('w', 1), probe: { state: 'up', sha: NEW, account: 'w', deployedAt: '', ms: 1, message: '' }, version: 'current', ...over });
    const e: any = { accounts: [], snapshot: { updatedAt: new Date().toISOString(), accounts: [], entries: [], routes: {} }, today: [], vault: { ready: true, canEdit: true }, capacity: { waitingScripts: 0, leftToday: 0 }, spend: {}, jobs: [], queue: {}, usage: [] };
    const out = attention(e, null, Date.now(), [base({ id: 'old', version: 'behind' }), base({ id: 'down', probe: { state: 'unreachable', message: 'refused' } }), base({ id: 'broke', creditLeftUsd: 2 }), base({ id: 'fine' })]);
    const ids = out.map(i => i.id);
    expect(ids).toEqual(expect.arrayContaining(['ws-behind-old', 'ws-down-down', 'ws-credit-broke']));
    expect(ids.some(i => i.endsWith('fine'))).toBe(false);
    expect(out.find(i => i.id === 'ws-down-down')).toMatchObject({ level: 'error', tab: 'modal' });
  });

  it('the GitHub token is entered once in a password box; then the page shows the newest deploy and can start one', async () => {
    const first = render(<T />);
    await screen.findByText('Automatic deploys');
    expect(screen.getByLabelText('GitHub token')).toHaveAttribute('type', 'password');
    expect(screen.queryByRole('button', { name: /Deploy all now/ })).toBeNull();
    fireEvent.change(screen.getByLabelText('GitHub token'), { target: { value: 'github_pat_' + 'x'.repeat(40) } });
    fireEvent.click(screen.getByRole('button', { name: /Save token and test/ }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('GitHub accepted the token'));
    expect((screen.getByLabelText('GitHub token') as HTMLInputElement).value).toBe('');
    first.unmount();
    serve(list({ deploy: { configured: true, last4: 'wxyz', by: 'satyam@x.com', at: null, repo: 'satyamraj2101/academy' } }));
    render(<T />);
    expect(await screen.findByText(/ends in wxyz/)).toBeInTheDocument();
    expect(await screen.findByText('Deploying now')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /view the log/ })).toHaveAttribute('href', 'https://github.com/x/y/actions/runs/1');
    expect(screen.queryByLabelText('GitHub token')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Deploy all now/ }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('The deploy was started.'));
  });

  it('Generate fills the wake token with a long random value that is not shown, and it is sent with the form', async () => {
    render(<T />);
    await screen.findByText('Add a workspace or replace its tokens');
    fireEvent.change(screen.getByLabelText('Workspace name'), { target: { value: 'newone' } });
    fireEvent.change(screen.getByLabelText('Wake address'), { target: { value: 'https://newone--academy-video-web.modal.run' } });
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
    const v = (screen.getByLabelText('Wake token') as HTMLInputElement).value;
    expect(v).toMatch(/^[0-9a-f]{64}$/); expect(screen.getByLabelText('Wake token')).toHaveAttribute('type', 'password'); expect(document.body.textContent).not.toContain(v);
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
    expect((screen.getByLabelText('Wake token') as HTMLInputElement).value).not.toBe(v);   // a new value each time
    admin.fetch.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /Save and test/ }));
    await waitFor(() => expect(admin.fetch.mock.calls.some(c => c[1]?.method === 'POST' && /^[0-9a-f]{64}$/.test(JSON.parse(c[1].body).jobsToken || ''))).toBe(true));
  });

  it('shows Modal\'s own spend with its split and as-of time, labels estimates as estimates, and has a Refresh spend button', async () => {
    const real = { source: 'modal', usd: 7.24, creditLeftUsd: 22.76, freeCreditUsd: 30, byApp: { video: 3.32, voice: 2.63, script: 1.29, other: 0 }, asOf: new Date(Date.now() - 600_000).toISOString(), lastInterval: '2026-12-16T09:00:00', stale: false, note: '' };
    serve(list({ workspaces: [ws('satyamraj620', 1, { hasDeployToken: true, creditUsedUsd: 7.24, creditLeftUsd: 22.76, spend: real }), ws('adiroy12266', 2, { spend: { source: 'estimate', usd: 1.24, creditLeftUsd: 28.76, freeCreditUsd: 30, byApp: null, asOf: null, lastInterval: null, stale: false, note: 'Modal does not give the billing report to this workspace\'s plan or token. Its spend stays an estimate.' } })] }));
    render(<T />);
    await screen.findByText('adiroy12266', { selector: 'span.font-medium' });
    const a = rowOf('satyamraj620'), b = rowOf('adiroy12266');
    expect(within(a).getByText('From Modal')).toBeInTheDocument();
    expect(within(a).getByText(/Video \$3\.32, Voice \$2\.63, Script model \$1\.29/)).toBeInTheDocument();
    expect(within(a).getByText(/As of 10 min ago/)).toBeInTheDocument();
    expect(within(a).getByText('$22.76')).toBeInTheDocument();
    expect(within(b).getByText('Estimate')).toBeInTheDocument();
    expect(within(b).getByText(/plan or token/)).toBeInTheDocument();
    expect(within(b).getByText(/of \$30\.00, estimate/)).toBeInTheDocument();
    const strip = document.querySelector('dl') as HTMLElement;
    expect(within(strip).getByText('Spend this month').nextElementSibling?.textContent).toBe('$8.48');
    expect(within(strip).getByText(/1 from Modal, 1 estimated/)).toBeInTheDocument();
    expect(screen.getByText(/close to live, not instant/)).toBeInTheDocument();
    admin.fetch.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /Refresh spend/ }));
    await waitFor(() => expect(admin.fetch.mock.calls.some(c => c[1]?.method === 'POST' && JSON.parse(c[1].body).action === 'billing-refresh')).toBe(true));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('The spend read was started.'));
  });
});
