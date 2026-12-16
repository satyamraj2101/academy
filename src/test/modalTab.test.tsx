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
const ws = (id: string, slot: number, over: any = {}) => ({ id, slot, address: `https://${id}--academy-video-web.modal.run`, running: [], rendering: 0, gpusInUse: 0, videosThisMonth: 3, creditUsedUsd: 1.86, freeCreditUsd: 150, creditLeftUsd: 148.14, lastJob: { type: 'lesson_video_render', status: 'done', at: new Date(Date.now() - 3600_000).toISOString(), error: '', lesson: 'Liability' }, ...over });
const list = (over: any = {}) => ({ workspaces: [ws('satyamraj620', 1, { rendering: 1, gpusInUse: 10, running: [{ jobId: 'r1', type: 'lesson_video_render', lesson: 'Indemnity', since: null }] }), ws('adiroy12266', 2), ws('zed', 3)], unassignedVideos: 2, freeCreditUsd: 150, gpuLimit: 10, gpusPerVideo: 10, perVideoUsd: 0.62, videosAtOnceEach: 1, next: { slot: 4, url: 'MODAL_JOBS_URL_4', token: 'MODAL_JOBS_TOKEN_4' }, canAdd: true, ...over });
const probes: Record<string, any> = {
  satyamraj620: { state: 'up', sha: NEW, account: 'satyamraj620', deployedAt: new Date(Date.now() - 7200_000).toISOString(), ms: 210, message: 'The worker answered.' },
  adiroy12266: { state: 'up', sha: OLD, account: 'adiroy12266', deployedAt: '', ms: 300, message: 'The worker answered.' },
  zed: { state: 'unreachable', sha: '', account: '', deployedAt: '', ms: 5, message: 'The address could not be reached (refused). Check that it is typed right and the app is deployed.' },
};
function T() { const w = useWorkspaces(); return <ModalTab w={w} />; }
const serve = (data: any = list()) => admin.fetch.mockImplementation(async (path: string, o?: any) => {
  if (o?.method === 'POST') { const b = JSON.parse(o.body); if (b.action === 'probe') return { id: b.id, probe: probes[b.id] }; if (b.action === 'wake') return { id: b.id, started: true, message: 'The worker was woken.' }; if (b.action === 'check-new') return { name: b.name, address: b.address, probe: probes.satyamraj620, next: data.next }; }
  return data;
});
const rowOf = (name: string) => screen.getByText(name, { selector: 'span.font-medium' }).closest('tr') as HTMLElement;
beforeEach(() => { vi.clearAllMocks(); serve(); });

describe('Modal workspaces tab', () => {
  it('shows one row per workspace with each fact in its own column', async () => {
    render(<T />);
    await screen.findByText('adiroy12266', { selector: 'span.font-medium' });
    await waitFor(() => expect(within(rowOf('zed')).getByText('Unreachable')).toBeInTheDocument());
    for (const h of ['Workspace', 'Worker', 'Build', 'Last deploy', 'Videos at once', 'Voice GPUs', 'Videos this month', 'Credit used', 'Credit left', 'Last job']) expect(screen.getAllByRole('columnheader').some(c => c.textContent?.includes(h))).toBe(true);
    const mine = rowOf('satyamraj620');
    expect(within(mine).getByText('Up, 210 ms')).toBeInTheDocument();
    expect(within(mine).getByText('1 of 1')).toBeInTheDocument();
    expect(within(mine).getByText(/Indemnity/)).toBeInTheDocument();          // what it is rendering now
    expect(within(mine).getByText('10 of 10')).toBeInTheDocument();            // voice GPUs
    expect(within(mine).getByText('$148.14')).toBeInTheDocument();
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
    expect(document.body.textContent).not.toMatch(/MODAL_TOKEN_SECRET|ak-|as-[a-z0-9]{6}/);
  });

  it('the add form checks the address but has no token box; it shows the exact setting names to save', async () => {
    render(<T />);
    await screen.findByText('Add a workspace');
    expect(document.querySelectorAll('input[type="password"]').length).toBe(0);
    expect(screen.queryByLabelText(/token/i)).toBeNull();
    expect(screen.getByText(/npx wrangler pages secret put MODAL_JOBS_URL_4/)).toBeInTheDocument();
    expect(screen.getByText(/npx wrangler pages secret put MODAL_JOBS_TOKEN_4/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Workspace name'), { target: { value: 'newone' } });
    fireEvent.change(screen.getByLabelText('Wake address'), { target: { value: 'https://newone--academy-video-web.modal.run' } });
    fireEvent.click(screen.getByRole('button', { name: /Check address/ }));
    expect(await screen.findByText('The worker answered')).toBeInTheDocument();
  });

  it('only a superadmin gets the form; everyone else gets the steps', async () => {
    serve(list({ canAdd: false }));
    render(<T />);
    expect(await screen.findByText(/Only a superadmin can add a workspace/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Workspace name')).toBeNull();
  });

  it('puts workspace problems in the needs-attention list: behind main, unreachable, credit nearly gone', () => {
    const base = (over: any): WorkspaceRow => ({ ...ws('w', 1), probe: { state: 'up', sha: NEW, account: 'w', deployedAt: '', ms: 1, message: '' }, version: 'current', ...over });
    const e: any = { accounts: [], snapshot: { updatedAt: new Date().toISOString(), accounts: [], entries: [], routes: {} }, today: [], vault: { ready: true, canEdit: true }, capacity: { waitingScripts: 0, leftToday: 0 }, spend: {}, jobs: [], queue: {}, usage: [] };
    const out = attention(e, null, Date.now(), [base({ id: 'old', version: 'behind' }), base({ id: 'down', probe: { state: 'unreachable', message: 'refused' } }), base({ id: 'broke', creditLeftUsd: 4 }), base({ id: 'fine' })]);
    const ids = out.map(i => i.id);
    expect(ids).toEqual(expect.arrayContaining(['ws-behind-old', 'ws-down-down', 'ws-credit-broke']));
    expect(ids.some(i => i.endsWith('fine'))).toBe(false);
    expect(out.find(i => i.id === 'ws-down-down')).toMatchObject({ level: 'error', tab: 'modal' });
  });
});
