import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const admin = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock('../admin/hooks/useD1Query', () => ({ adminFetch: admin.fetch }));
vi.mock('../lib/toast', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { LanguagesPanel, LocaleReview } from '../admin/components/builder/LanguagesPanel';
import { toast } from '../lib/toast';

const row = (over: Record<string, unknown> = {}) => ({ id: 'L1', locale: 'hi', label: 'Hindi', status: 'review', stale: false, updated_at: '2026-12-06T10:00:00Z', lang: { name: 'Hindi', voice: true }, ...over });
const detail = (over: Record<string, unknown> = {}) => ({
  ...row(), lang: { name: 'Hindi', voice: true, cps: 13, rtl: false }, check: { problems: [], missing: [], over: [] }, review: null,
  scenes: [{ id: 's1', seconds: 12, source: 'A contract is a promise.', quiz: false, budget: 150, text: 'अनुबंध एक वादा है।' }, { id: 's2', seconds: 8, source: 'Look at the parts.', quiz: false, budget: 90, text: 'भागों को देखें।' }], ...over,
});
const post = () => admin.fetch.mock.calls.filter(c => c[1]?.method === 'POST').map(c => JSON.parse(c[1].body));

beforeEach(() => { vi.clearAllMocks(); });

describe('languages of a video', () => {
  it('lists each language with its state, and says when a language has no voice', async () => {
    admin.fetch.mockResolvedValue({ locales: [row(), row({ id: 'L2', locale: 'mr', label: 'Marathi', status: 'published', lang: { name: 'Marathi', voice: false }, stale: true }), row({ id: 'L3', locale: 'es', label: 'Spanish', status: 'failed', error: 'These lines are too long for their scenes: s2.' })] });
    render(<LanguagesPanel lessonId="l1" />);
    expect(await screen.findByText('Ready for your review')).toBeInTheDocument();
    expect(screen.getByText(/Captions only: there is no voice for this language yet/)).toBeInTheDocument();
    expect(screen.getByText('Live')).toBeInTheDocument();
    expect(screen.getByText('The English script changed')).toBeInTheDocument();
    expect(screen.getByRole('alert').textContent).toMatch(/too long for their scenes/);
    expect(screen.getByLabelText('Open the Hindi text')).toHaveTextContent('Review');
  });

  it('adds a voice language from the list and refuses nothing until a language is chosen', async () => {
    admin.fetch.mockImplementation(async (_p: string, o?: any) => (o?.method === 'POST' ? { id: 'n1' } : { locales: [row()] }));
    render(<LanguagesPanel lessonId="l1" />);
    const btn = await screen.findByRole('button', { name: /^translate$/i });
    expect(btn).toBeDisabled();
    const opts = Array.from((screen.getByLabelText('Add a language') as unknown as HTMLSelectElement).options).map(o => o.textContent);
    expect(opts.some(t => /Hindi/.test(t || ''))).toBe(false);                     // already added
    expect(opts.some(t => /Spanish/.test(t || ''))).toBe(true);
    fireEvent.change(screen.getByLabelText('Add a language'), { target: { value: 'es' } });
    expect(screen.getByText('Spanish gets a voice and captions.')).toBeInTheDocument();
    fireEvent.click(btn);
    await waitFor(() => expect(post()).toEqual([{ action: 'translate', lessonId: 'l1', locale: 'es' }]));
    expect(toast.success).toHaveBeenCalled();
  });

  it('another language needs a clean code and a name, and gets captions only', async () => {
    admin.fetch.mockImplementation(async (_p: string, o?: any) => (o?.method === 'POST' ? { id: 'n1' } : { locales: [] }));
    render(<LanguagesPanel lessonId="l1" />);
    await screen.findByText('No other language yet.');
    fireEvent.change(screen.getByLabelText('Add a language'), { target: { value: '__other' } });
    const btn = screen.getByRole('button', { name: /^translate$/i });
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: 'MR' } });
    fireEvent.change(screen.getByLabelText('Name shown to learners'), { target: { value: 'Marathi' } });
    expect(btn).toBeDisabled();                                                     // "MR" is not a clean code
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: 'mr' } });
    expect(screen.getByText(/no voice model for Marathi yet/)).toBeInTheDocument();
    fireEvent.click(btn);
    await waitFor(() => expect(post()).toEqual([{ action: 'translate', lessonId: 'l1', locale: 'mr', label: 'Marathi' }]));
  });

  it('shows why a language cannot be started', async () => {
    admin.fetch.mockImplementation(async (_p: string, o?: any) => { if (o?.method === 'POST') throw new Error(JSON.stringify({ error: 'This lesson has no video yet.' })); return { locales: [] }; });
    render(<LanguagesPanel lessonId="l1" />);
    await screen.findByText('No other language yet.');
    fireEvent.change(screen.getByLabelText('Add a language'), { target: { value: 'fr' } });
    fireEvent.click(screen.getByRole('button', { name: /^translate$/i }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Could not start', 'This lesson has no video yet.'));
  });
});

describe('reviewing a translation', () => {
  it('shows the English next to each scene with its room, and saves only what changed', async () => {
    admin.fetch.mockImplementation(async (_p: string, o?: any) => (o?.method === 'POST' ? { ok: true } : detail()));
    render(<LocaleReview id="L1" onBack={vi.fn()} />);
    expect(await screen.findByText('A contract is a promise.')).toBeInTheDocument();
    expect(screen.getByText(/12 seconds/)).toBeInTheDocument();
    const box = screen.getByLabelText('Hindi', { selector: '#lt-s2' });
    fireEvent.change(box, { target: { value: 'अब भागों को देखिए।' } });
    expect(screen.getByText('1 scene changed')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    await waitFor(() => expect(post()).toEqual([{ action: 'edit', id: 'L1', lines: { s2: 'अब भागों को देखिए।' } }]));
  });

  it('warns about a line that is too long for its scene', async () => {
    admin.fetch.mockResolvedValue(detail());
    render(<LocaleReview id="L1" onBack={vi.fn()} />);
    fireEvent.change(await screen.findByLabelText('Hindi', { selector: '#lt-s2' }), { target: { value: 'क'.repeat(200) } });
    expect(screen.getByText(/longer than the scene allows/)).toBeInTheDocument();
  });

  it('approving makes the voice; lines that are too long ask first and can be made anyway', async () => {
    const onBack = vi.fn();
    let first = true;
    admin.fetch.mockImplementation(async (_p: string, o?: any) => {
      if (o?.method !== 'POST') return detail();
      const b = JSON.parse(o.body);
      if (b.action === 'approve' && first) { first = false; throw new Error(JSON.stringify({ error: 'Some lines are too long.', over: [{ id: 's2', chars: 200, budget: 90 }], canOverride: true })); }
      return { ok: true };
    });
    render(<LocaleReview id="L1" onBack={onBack} />);
    fireEvent.click(await screen.findByRole('button', { name: /approve and make the voice/i }));
    expect(await screen.findByText(/s2 \(200 of about 90\)/)).toBeInTheDocument();
    expect(onBack).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /make the voice anyway/i }));
    await waitFor(() => expect(onBack).toHaveBeenCalled());
    expect(post().map(b => b.action)).toEqual(['approve', 'approve']);
    expect(post()[1].allowLong).toBe(true);
  });

  it('a language without a voice says approving adds captions only; a right-to-left language is written right to left', async () => {
    admin.fetch.mockResolvedValue(detail({ lang: { name: 'Arabic', voice: false, cps: 12.5, rtl: true }, label: 'Arabic' }));
    render(<LocaleReview id="L1" onBack={vi.fn()} />);
    expect(await screen.findByRole('button', { name: /approve and add the captions/i })).toBeInTheDocument();
    expect(screen.getByText(/no voice for this language yet/)).toBeInTheDocument();
    expect(screen.getByLabelText('Arabic', { selector: '#lt-s1' })).toHaveAttribute('dir', 'rtl');
  });

  it('points at the lines a failed voice could not fit', async () => {
    admin.fetch.mockResolvedValue(detail({ status: 'failed', error: 'These lines are too long: s2.', review: { flagged: [{ id: 's2', why: 'its voice needs 48% more time than the scene has' }] } }));
    render(<LocaleReview id="L1" onBack={vi.fn()} />);
    expect(await screen.findByText(/needs 48% more time/)).toBeInTheDocument();
    expect(screen.getByText('These lines are too long: s2.')).toBeInTheDocument();
  });
});
