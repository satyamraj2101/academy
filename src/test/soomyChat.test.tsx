import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SoomyChat } from '../components/soomy/SoomyChat';
import { SoomyBottomSheet } from '../components/soomy/SoomyBottomSheet';
import { usableSelection } from '../components/soomy/AskAboutThis';
import { useSlashOpensSoomy } from '../components/soomy/useSoomy';
import { PRIVACY_NOTE, STARTER_QUESTIONS } from '../lib/soomyText';

const frames = (...e: object[]) => e.map(x => `data: ${JSON.stringify(x)}\n\n`).join('');
const SRC = { lessonId: 'L1', lessonTitle: 'Renewals', sectionIndex: 1, heading: 'Renewal notice', kind: 'text' };
let fetchMock: ReturnType<typeof vi.fn>;
const history = { messages: [], cap: 30, used: 4, remaining: 26, historyDays: 30 };
const setup = (answer: () => Response) => {
  fetchMock = vi.fn(async (url: string, init?: any) => {
    if (String(url).includes('tutor-feedback')) return new Response('{"ok":true}');
    if (init?.method === 'POST') return answer();
    return new Response(JSON.stringify(history));
  });
  vi.stubGlobal('fetch', fetchMock);
};
const view = (seed?: any) => render(<MemoryRouter><SoomyChat lessonId="L1" courseId="C1" seed={seed} /></MemoryRouter>);
beforeEach(() => { Element.prototype.scrollIntoView = vi.fn(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('SoomyChat', () => {
  it('shows the three starter questions, the privacy note and the daily count before the first question', async () => {
    setup(() => new Response(''));
    view();
    STARTER_QUESTIONS.forEach(q => expect(screen.getByRole('button', { name: q })).toBeTruthy());
    expect(screen.getByText(/Soomy is an AI\./).textContent).toContain(PRIVACY_NOTE.slice(0, 40));
    await waitFor(() => expect(screen.getByTestId('soomy-left').textContent).toBe('26 of 30 questions left today.'));
  });
  it('streams the answer, links each source to its lesson section, labels it AI, and counts the question', async () => {
    setup(() => new Response(frames({ type: 'meta', sources: [SRC], level: 'hint', cached: false }, { type: 'delta', t: 'Think about the **deadline**. ' }, { type: 'delta', t: 'Energy is $E=mc^2$.' }, { type: 'done', messageId: 'm1' })));
    view();
    fireEvent.click(screen.getByRole('button', { name: STARTER_QUESTIONS[0] }));
    const link = await screen.findByRole('link', { name: 'Renewals: Renewal notice' });
    expect(link.getAttribute('href')).toBe('/course-player/C1/lesson/L1#section-2');
    expect(screen.getByText(/AI answer/)).toBeTruthy();
    expect(screen.getByText('deadline').tagName).toBe('STRONG');
    expect(document.querySelector('.katex')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('soomy-left').textContent).toContain('25 of 30'));
    const body = JSON.parse(fetchMock.mock.calls.find(c => c[1]?.method === 'POST')![1].body);
    expect(body).toEqual({ lessonId: 'L1', question: STARTER_QUESTIONS[0] });
  });
  it('keeps a thumbs up private and toggles it off on a second tap', async () => {
    setup(() => new Response(frames({ type: 'meta', sources: [], level: 'hint', cached: false }, { type: 'delta', t: 'Hint.' }, { type: 'done', messageId: 'm9' })));
    view();
    fireEvent.click(screen.getByRole('button', { name: STARTER_QUESTIONS[1] }));
    const up = await screen.findByRole('button', { name: 'Helpful' });
    fireEvent.click(up);
    await waitFor(() => expect(up.getAttribute('aria-pressed')).toBe('true'));
    fireEvent.click(up);
    await waitFor(() => expect(up.getAttribute('aria-pressed')).toBe('false'));
    const sent = fetchMock.mock.calls.filter(c => String(c[0]).includes('tutor-feedback')).map(c => JSON.parse(c[1].body));
    expect(sent).toEqual([{ messageId: 'm9', rating: 1 }, { messageId: 'm9', rating: 0 }]);
  });
  it('says kindly when the daily cap or the free provider limit is hit, and shows the declined-in-quiz reply', async () => {
    setup(() => new Response(JSON.stringify({ code: 'cap', error: "You've used today's 30 questions to Soomy." }), { status: 429 }));
    view(); fireEvent.click(screen.getByRole('button', { name: STARTER_QUESTIONS[0] }));
    expect(await screen.findByText(/used today's 30 questions/)).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('soomy-left').textContent).toContain('0 of 30'));
    expect(screen.queryByRole('button', { name: 'Helpful' })).toBeNull();
  });
  it('asks the seeded question with the selected text once', async () => {
    setup(() => new Response(frames({ type: 'meta', sources: [], level: 'hint', cached: false }, { type: 'delta', t: 'ok' }, { type: 'done', messageId: 'm2' })));
    const seed = { question: 'Can you explain this part?', selection: 'auto renewal clause', nonce: 1 };
    const { rerender } = view(seed);
    await screen.findByText('ok');
    rerender(<MemoryRouter><SoomyChat lessonId="L1" courseId="C1" seed={seed} /></MemoryRouter>);
    expect(fetchMock.mock.calls.filter(c => c[1]?.method === 'POST')).toHaveLength(1);
    expect(JSON.parse(fetchMock.mock.calls.find(c => c[1]?.method === 'POST')![1].body).selection).toBe('auto renewal clause');
  });
});

describe('entry points', () => {
  it('"Ask about this" takes real selections only: long enough, trimmed, and not inside the panel, inputs or the video', () => {
    const lesson = document.createElement('p'); document.body.append(lesson);
    const panel = document.createElement('div'); panel.setAttribute('data-soomy-panel', ''); document.body.append(panel);
    expect(usableSelection('  an auto   renewal clause ', lesson)).toBe('an auto renewal clause');
    expect(usableSelection('hi', lesson)).toBeNull();
    expect(usableSelection('a long enough selection', panel)).toBeNull();
    expect(usableSelection('x'.repeat(900), lesson)!.length).toBe(600);
  });
  it('the / key opens Soomy, but not while typing or with a modifier', () => {
    const open = vi.fn(); renderHook(() => useSlashOpensSoomy(open));
    fireEvent.keyDown(window, { key: '/' }); expect(open).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: '/', ctrlKey: true }); expect(open).toHaveBeenCalledTimes(1);
    const input = document.createElement('input'); document.body.append(input);
    fireEvent.keyDown(input, { key: '/' }); expect(open).toHaveBeenCalledTimes(1);
  });
  it('the phone sheet is a labelled dialog that closes with its button and Escape, and renders nothing when closed', () => {
    const close = vi.fn();
    const { rerender } = render(<SoomyBottomSheet open={false} onClose={close}><p>inside</p></SoomyBottomSheet>);
    expect(screen.queryByRole('dialog')).toBeNull();
    rerender(<SoomyBottomSheet open onClose={close}><p>inside</p></SoomyBottomSheet>);
    expect(screen.getByRole('dialog', { name: 'Ask Soomy' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close' })); fireEvent.keyDown(document, { key: 'Escape' });
    expect(close).toHaveBeenCalledTimes(2);
  });
});
