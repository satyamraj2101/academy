import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const admin = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock('../admin/hooks/useD1Query', () => ({ adminFetch: admin.fetch }));
vi.mock('../lib/toast', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { DraftReview } from '../admin/components/builder/DraftReview';
import { describeIssue, sceneNumbers, shotFor } from '../admin/components/builder/reviewIssues';

const WEAK = 'the reviewer still rates 2 scenes low: #2, #3';
const REPEAT = 'repeats: Scene 3 repeats the notes introduced in Scene 1.';
const scenes = [{ id: 's1', narration: 'First scene.' }, { id: 's2', narration: 'Second scene.' }, { id: 's3', narration: 'Third scene.' }];
const review = {
  flags: [{ level: 'warn' as const, text: WEAK }, { level: 'info' as const, text: REPEAT }],
  scenes: [{ n: 2, scores: { flow: 3, clarity: 5 }, min: 3, fix: 'Add a linking phrase.' }, { n: 3, scores: { concreteness: 2 }, min: 2, fix: 'Add an example.' }],
};
const video = { src: '/api/assets/v.mp4', chapters: [{ id: 's1', start: 0, end: 20 }, { id: 's2', start: 20, end: 70 }, { id: 's3', start: 70, end: 90 }], isThisVersion: true };
const draft = (extra: object = {}) => ({ id: 'd1', course_id: 'c1', lesson_id: 'l1', version: 8, status: 'published', created_at: '', updated_at: '', script: { title: 'T', scenes }, parts: [{}, {}, {}], review, video, ...extra });

const open = () => render(<QueryClientProvider client={new QueryClient()}><DraftReview draftId="d1" lessonTitle="Lesson" onBack={vi.fn()} onChanged={vi.fn()} /></QueryClientProvider>);
const posted = () => JSON.parse(admin.fetch.mock.calls.find(c => c[1]?.method === 'POST')![1].body);
const serve = (d: object, answer: object = { draftId: 'd2' }) => admin.fetch.mockImplementation(async (p: string, o?: any) => (o?.method === 'POST' ? answer : p.includes('video-drafts?id=') ? d : {}));

beforeEach(() => vi.clearAllMocks());

describe('a script waiting for its review', () => {
  it('says so, says when, and cannot be approved until the review is done', async () => {
    serve(draft({ status: 'review', review: { ...review, pending: true, retryAt: '2026-12-16T08:00:00.000Z' } }));
    open();
    expect(await screen.findByText(/waiting for its review: the free AI reviewers were used up when it was written and start again about 2026-12-16 08:00 UTC/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /approve and make the video/i })).toBeDisabled();
  });
  it('can be approved as before once nothing is pending', async () => {
    serve(draft({ status: 'review', review: { ...review, pending: false } }));
    open();
    await screen.findByText(/Approve and make the video/);
    expect(screen.queryByText(/waiting for its review/)).toBeNull();
    expect(screen.getByRole('button', { name: /approve and make the video/i })).toBeEnabled();
  });
});

describe('problems the writer could not put right', () => {
  const BLOCK = 'scene 2 (s2-steps): Soomy counts up to "sixth" but the card shows only 4 items; show every item he names (or count fewer)';
  it('says why the script cannot be approved yet, and points at the scene', () => {
    const i = describeIssue({ level: 'block', text: BLOCK }, review, scenes);
    expect(i.why).toMatch(/cannot be approved until you rewrite this scene or dismiss/);
    expect(i.targets.map(t => t.n)).toEqual([2]);
  });
  it('shows a Must fix label and the approval rule, and the label goes once it is dismissed', async () => {
    serve(draft({ status: 'review', review: { ...review, flags: [{ level: 'block', text: BLOCK }] } }));
    open();
    expect(await screen.findByText('Must fix')).toBeTruthy();
    expect(screen.getByText(/cannot be approved until the Must fix items are rewritten or dismissed/)).toBeTruthy();
  });
  it('shows what the script took when the engine recorded it', async () => {
    serve(draft({ status: 'review', review: { ...review, stats: { seconds: 150, calls: 24, failedCalls: 3, aiSeconds: 90, listUsd: 0, byModel: { 'gemini:a': { calls: 20 }, 'groq:b': { calls: 4 } }, stages: [] } } }));
    open();
    expect(await screen.findByText(/Made with 24 AI calls \(3 refused or failed and retried\) in 2.5 min · 2 models · free tier/)).toBeTruthy();
  });
});

describe('what a warning means', () => {
  it('reads scene numbers from "#2" and "Scene 3", ignoring ones that do not exist', () => {
    expect(sceneNumbers(WEAK, 3)).toEqual([2, 3]);
    expect(sceneNumbers('Scene 3 repeats scene 1 and scene 9', 3)).toEqual([3, 1]);
  });
  it('gives each weak scene its own reason and the reviewer fix as the prompt', () => {
    const i = describeIssue(review.flags[0], review, scenes);
    expect(i.targets.map(t => [t.n, t.prompt])).toEqual([[2, 'Add a linking phrase.'], [3, 'Add an example.']]);
    expect(i.targets[0].problem).toMatch(/flow 3 of 5/);
  });
  it('changes the scene that repeats, and shows the one it repeats', () => {
    const [t] = describeIssue(review.flags[1], review, scenes).targets;
    expect([t.n, t.alsoSee]).toEqual([3, [1]]);
  });
  it('puts a lesson-wide warning in the note', () => {
    const i = describeIssue({ level: 'warn', text: 'objective 2 not fully taught or checked' }, { lesson: { coverage: [{ objective: 2, taught: true, checked: false }] } }, scenes);
    expect(i.targets).toEqual([]);
    expect(i.notePrompt).toMatch(/Objective 2 is not checked by a question/);
  });
  it('explains a review by the writer\'s own model family, apart from a review that did not happen', () => {
    const same = describeIssue({ level: 'info', text: 'reviewed by the same model family as the writer (less independent), because the other reviewers were used up for now: cloudflare daily limit' }, {}, scenes);
    expect(same.why).toMatch(/same kind of model as the writer/);
    const none = describeIssue({ level: 'warn', text: 'not reviewed by a second model: capacity used up' }, {}, scenes);
    expect(none.why).toMatch(/No second model checked/);
  });
  it('takes the frame late in the scene', () => {
    expect(shotFor(video.chapters, 's2')).toEqual({ start: 20, end: 70, time: 60 });
    expect(shotFor(video.chapters, 'gone')).toBeNull();
  });
});

describe('warnings on the review screen', () => {
  it('shows the screenshot and time, and sends the prompts for a published script', async () => {
    serve(draft());
    open();
    fireEvent.click(await screen.findByLabelText(`Details: ${WEAK}`));
    expect(screen.getByLabelText('Screenshot of scene 2 at 1:00')).toHaveAttribute('src', '/api/assets/v.mp4#t=60');
    fireEvent.click(screen.getByRole('button', { name: /send now \(2 scenes\)/i }));
    await waitFor(() => expect(admin.fetch.mock.calls.some(c => c[1]?.method === 'POST')).toBe(true));
    expect(posted()).toMatchObject({ action: 'write', basedOn: 'd1', feedback: [{ scene: 2, sceneId: 's2', text: 'Add a linking phrase.' }, { scene: 3, sceneId: 's3', text: 'Add an example.' }] });
  });
  it('places the prompts on the scenes and sends nothing until asked', async () => {
    serve(draft());
    open();
    fireEvent.click(await screen.findByLabelText(`Details: ${WEAK}`));
    fireEvent.click(screen.getByRole('button', { name: /put on the scenes/i }));
    expect(screen.getByLabelText(/what should change in scene 2/i)).toHaveValue('Add a linking phrase.');
    expect(admin.fetch.mock.calls.some(c => c[1]?.method === 'POST')).toBe(false);
    expect(screen.getByRole('button', { name: /send now/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /rewrite 2 scenes/i })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /approve/i })).toBeNull();
  });
  it('only offers a whole-script rewrite when the script has no parts, and says when there is no video', async () => {
    serve(draft({ parts: null, video: null }));
    open();
    fireEvent.click(await screen.findByLabelText(`Details: ${WEAK}`));
    expect(screen.getAllByText(/no screenshot/i).length).toBe(2);
    expect(screen.queryByLabelText('Change scene 1')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /rewrites the whole script/i }));
    await waitFor(() => expect(admin.fetch.mock.calls.some(c => c[1]?.method === 'POST')).toBe(true));
    expect(posted()).toMatchObject({ feedback: [], note: 'Scene 2: Add a linking phrase. Scene 3: Add an example.' });
  });
  it('dismisses a warning that is expected', async () => {
    serve(draft(), { ok: true, dismissed: [REPEAT] });
    vi.spyOn(window, 'prompt').mockReturnValue('The recap repeats on purpose');
    open();
    fireEvent.click(await screen.findByLabelText(`Details: ${REPEAT}`));
    fireEvent.click(screen.getByRole('button', { name: /this is expected/i }));
    expect(await screen.findByRole('button', { name: /show 1 dismissed/i })).toBeInTheDocument();
    expect(posted()).toEqual({ action: 'dismiss', draftId: 'd1', text: REPEAT, dismissed: true, reason: 'The recap repeats on purpose' });
  });
});
