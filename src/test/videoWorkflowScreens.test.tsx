import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const fb = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn() }));
const admin = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock('../academy/api', () => ({ academyAPI: { feedback: fb } }));
vi.mock('../admin/hooks/useD1Query', () => ({ adminFetch: admin.fetch }));
vi.mock('../lib/toast', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { LessonFeedback } from '../pages/academy/LessonFeedback';
import { DraftReview } from '../admin/components/builder/DraftReview';
import { CourseBriefPanel } from '../admin/components/builder/CourseBriefPanel';
import { setVideoClock, clearVideoClock } from '../lib/videoClock';

const wrap = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const chapters = [{ index: 0, id: 's1', title: 'Offer', start: 0, end: 60 }, { index: 1, id: 's2', title: 'Acceptance', start: 60, end: 120 }];
const contents = [{ v: 1 as const, videoId: 'v1', title: 't', src: 's', duration: 120, stations: [], chapters, checkpoints: [] }];

beforeEach(() => { vi.clearAllMocks(); clearVideoClock('l1'); fb.list.mockResolvedValue({ feedback: [] }); fb.create.mockResolvedValue({ ok: true }); });

describe('learner feedback panel', () => {
  it('needs a kind and a message before it can be sent', async () => {
    wrap(<LessonFeedback lessonId="l1" contents={contents} />);
    const send = screen.getByRole('button', { name: /send feedback/i });
    expect(send).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /hard to understand/i }));
    expect(send).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/what did you notice/i), { target: { value: 'The example does not match.' } });
    expect(send).toBeEnabled();
  });

  it('attaches the moment and the chapter being watched', async () => {
    act(() => setVideoClock({ lessonId: 'l1', videoId: 'v1', time: 75, playing: true } as any));
    wrap(<LessonFeedback lessonId="l1" contents={contents} />);
    expect(await screen.findByText(/Acceptance/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /something is wrong/i }));
    fireEvent.change(screen.getByLabelText(/what did you notice/i), { target: { value: 'Wrong date.' } });
    fireEvent.click(screen.getByRole('button', { name: /send feedback/i }));
    await waitFor(() => expect(fb.create).toHaveBeenCalled());
    expect(fb.create.mock.calls[0][0]).toMatchObject({ lessonId: 'l1', category: 'wrong', message: 'Wrong date.', videoTime: 75, videoId: 'v1', chapterId: 's2' });
  });

  it('leaves the moment out when the learner unticks it', async () => {
    act(() => setVideoClock({ lessonId: 'l1', videoId: 'v1', time: 10, playing: true } as any));
    wrap(<LessonFeedback lessonId="l1" contents={contents} />);
    fireEvent.click(await screen.findByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /an idea/i }));
    fireEvent.change(screen.getByLabelText(/what did you notice/i), { target: { value: 'Add a diagram.' } });
    fireEvent.click(screen.getByRole('button', { name: /send feedback/i }));
    await waitFor(() => expect(fb.create).toHaveBeenCalled());
    expect(fb.create.mock.calls[0][0]).not.toHaveProperty('videoTime');
  });
});

const draft = (status = 'review') => ({
  id: 'd1', course_id: 'c1', lesson_id: 'l1', version: 2, status, created_at: '', updated_at: '',
  script: { title: 'T', scenes: [{ id: 's1', narration: 'First scene.' }, { id: 's2', narration: 'Second scene.' }, { id: 's3', narration: 'Third scene.', quiz: { question: 'Q?', options: ['a', 'b'], answer: 1 } }] },
  plan: { objectives: ['Define it', 'Use it'] },
  review: { minutes: 6.2, overall: 4.1, flags: [{ level: 'warn', text: 'short: about 3 minutes' }], lesson: { coverage: [{ objective: 2, taught: true, checked: false }] } },
});

describe('script review screen', () => {
  it('rewrites only the scenes that were ticked and commented on', async () => {
    admin.fetch.mockImplementation(async (path: string, opts?: any) => (opts?.method === 'POST' ? { draftId: 'd2' } : draft()));
    const onBack = vi.fn();
    wrap(<DraftReview draftId="d1" lessonTitle="Lesson" onBack={onBack} onChanged={vi.fn()} />);
    expect(await screen.findByText('Second scene.')).toBeInTheDocument();
    expect(screen.getByText(/short: about 3 minutes/)).toBeInTheDocument();
    expect(screen.getByText(/not checked by a question/)).toBeInTheDocument();
    const rewrite = screen.getByRole('button', { name: /rewrite with my note/i });
    expect(rewrite).toBeDisabled();
    fireEvent.click(screen.getByLabelText('Change scene 2'));
    fireEvent.change(screen.getByLabelText(/what should change in scene 2/i), { target: { value: 'Use a vendor example.' } });
    fireEvent.click(screen.getByRole('button', { name: /rewrite 1 scene/i }));
    await waitFor(() => expect(onBack).toHaveBeenCalled());
    const call = admin.fetch.mock.calls.find(c => c[1]?.method === 'POST')!;
    expect(JSON.parse(call[1].body)).toEqual({ action: 'write', courseId: 'c1', lessonId: 'l1', basedOn: 'd1', feedback: [{ scene: 2, sceneId: 's2', text: 'Use a vendor example.' }], note: '' });
  });

  it('approves the script as it is', async () => {
    admin.fetch.mockImplementation(async (_p: string, opts?: any) => (opts?.method === 'POST' ? { approved: 1 } : draft()));
    const onBack = vi.fn();
    wrap(<DraftReview draftId="d1" lessonTitle="Lesson" onBack={onBack} onChanged={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: /approve and make the video/i }));
    await waitFor(() => expect(onBack).toHaveBeenCalled());
    expect(JSON.parse(admin.fetch.mock.calls.find(c => c[1]?.method === 'POST')![1].body)).toEqual({ action: 'approve', draftId: 'd1' });
  });

  it('is read-only once the script is no longer in review', async () => {
    admin.fetch.mockResolvedValue(draft('rendering'));
    wrap(<DraftReview draftId="d1" lessonTitle="Lesson" onBack={vi.fn()} onChanged={vi.fn()} />);
    expect(await screen.findByText('First scene.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /approve/i })).toBeNull();
    expect(screen.queryByLabelText('Change scene 1')).toBeNull();
  });
});

describe('course questions screen', () => {
  const row = (lesson_id: string, qkey: string, question: string, required = 0, answer: string | null = null) => ({ lesson_id, qkey, question, answer, skipped: 0, required, source: 'standard' });
  const brief = (answered = 0) => ({
    course: { id: 'c1', title: 'C' }, budget: 8000, meter: { l1: { chars: 0, cut: false } },
    rows: [row('', 'audience', 'Who is this for?', 1), row('', 'tone', 'How should it sound?'), row('l1', 'takeaway', 'What must they remember?')],
    progress: { total: 3, answered, unanswered: 3 - answered, required: 1, requiredAnswered: 0, missingRequired: [{ qkey: 'audience', question: 'Who is this for?' }], courseAnswered: 0, courseTotal: 2 },
    lessons: [{ id: 'l1', title: 'Lesson one', module: 'M', chars: 900, hasVideo: false }],
  });

  it('keeps the cursor in the box while typing and saves only what changed', async () => {
    admin.fetch.mockImplementation(async (_p: string, opts?: any) => (opts?.method === 'PUT' ? { saved: 1 } : brief()));
    wrap(<CourseBriefPanel courseId="c1" />);
    const box = await screen.findByLabelText(/who is this for/i);
    box.focus();
    fireEvent.change(box, { target: { value: 'Procurement teams' } });
    expect(screen.getByLabelText(/who is this for/i)).toBe(box);                 // the same element: it was not rebuilt, so focus is kept
    expect(screen.getByText(/1 change not saved yet/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /save answers/i }));
    await waitFor(() => expect(admin.fetch.mock.calls.some(c => c[1]?.method === 'PUT')).toBe(true));
    const body = JSON.parse(admin.fetch.mock.calls.find(c => c[1]?.method === 'PUT')![1].body);
    expect(body.answers).toEqual([{ lessonId: '', qkey: 'audience', answer: 'Procurement teams', skipped: false }]);
  });

  it('says what is still required, and a required question cannot be skipped', async () => {
    admin.fetch.mockResolvedValue(brief());
    wrap(<CourseBriefPanel courseId="c1" />);
    expect(await screen.findByText(/1 required question still open/)).toBeInTheDocument();
    const required = screen.getByText('Who is this for?').closest('div')!;
    expect(required.textContent).toMatch(/Required/);
    expect(required.textContent).not.toMatch(/Not relevant/);
  });
});

describe('editing the words of a script', () => {
  const body = () => JSON.parse(admin.fetch.mock.calls.find(c => c[1]?.method === 'POST')![1].body);

  it('saves a hand edit of one scene in place while the script is in review', async () => {
    admin.fetch.mockImplementation(async (_p: string, opts?: any) => (opts?.method === 'POST' ? { ok: true, changed: 1, draftId: 'd1' } : draft()));
    const onChanged = vi.fn();
    wrap(<DraftReview draftId="d1" lessonTitle="Lesson" onBack={vi.fn()} onChanged={onChanged} />);
    fireEvent.click(await screen.findByLabelText('Edit the words of scene 2'));
    fireEvent.change(screen.getByLabelText('What Soomy says'), { target: { value: 'A better second scene.' } });
    expect(screen.getByText('Close (changed)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /save my edits/i }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(body()).toEqual({ action: 'edit', draftId: 'd1', scenes: { s2: { narration: 'A better second scene.' } } });
  });

  it('a published script is saved as a new version and opened', async () => {
    admin.fetch.mockImplementation(async (_p: string, opts?: any) => (opts?.method === 'POST' ? { ok: true, changed: 1, draftId: 'd9', newVersion: true } : draft('published')));
    const onOpen = vi.fn();
    wrap(<DraftReview draftId="d1" lessonTitle="Lesson" onBack={vi.fn()} onChanged={vi.fn()} onOpen={onOpen} />);
    expect(await screen.findByText(/script of the video students watch/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /approve/i })).toBeNull();
    fireEvent.click(screen.getByLabelText('Edit the words of scene 1'));
    fireEvent.change(screen.getByLabelText('What Soomy says'), { target: { value: 'New first scene.' } });
    fireEvent.click(screen.getByRole('button', { name: /save as a new version/i }));
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith('d9'));
  });

  it('shows what breaks a rule as you type, and what the server refuses', async () => {
    admin.fetch.mockImplementation(async (_p: string, opts?: any) => { if (opts?.method === 'POST') throw new Error(JSON.stringify({ error: 'The edit breaks a rule of the video.', problems: ['scene 2 (s2): narration is longer than 900 characters; split it into two scenes'] })); return draft(); });
    wrap(<DraftReview draftId="d1" lessonTitle="Lesson" onBack={vi.fn()} onChanged={vi.fn()} />);
    fireEvent.click(await screen.findByLabelText('Edit the words of scene 2'));
    fireEvent.change(screen.getByLabelText('What Soomy says'), { target: { value: '   ' } });
    expect(screen.getAllByRole('alert')[0].textContent).toMatch(/no narration/);
    fireEvent.change(screen.getByLabelText('What Soomy says'), { target: { value: 'ok' } });
    fireEvent.click(screen.getByRole('button', { name: /save my edits/i }));
    expect((await screen.findAllByRole('alert')).some(a => /longer than 900/.test(a.textContent || ''))).toBe(true);
  });

  it('edits a question through its options and the right answer', async () => {
    admin.fetch.mockImplementation(async (_p: string, opts?: any) => (opts?.method === 'POST' ? { ok: true, changed: 1, draftId: 'd1' } : draft()));
    wrap(<DraftReview draftId="d1" lessonTitle="Lesson" onBack={vi.fn()} onChanged={vi.fn()} />);
    fireEvent.click(await screen.findByLabelText('Edit the words of scene 3'));
    expect(screen.queryByLabelText('What Soomy says')).toBeNull();
    fireEvent.change(screen.getByLabelText('Question'), { target: { value: 'Which one?' } });
    expect(screen.getAllByRole('alert')[0].textContent).toMatch(/exactly 3 options/);   // the sample question has two options
  });
});
