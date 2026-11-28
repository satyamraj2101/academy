import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanVideoTime, cleanVideoId, postTiming, orderThreads, nearMoment, MAX_VIDEO_SECONDS } from '../../functions/api/academy/_discussions';

const api = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), upvote: vi.fn(), markBestAnswer: vi.fn() }));
vi.mock('../academy/api', () => ({ academyAPI: { discussions: api } }));
vi.mock('../academy/context', () => ({ useAcademy: () => ({ user: { id: 'u1', role: 'student' } }) }));
vi.mock('../lib/toast', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { DiscussionPanel } from '../pages/academy/DiscussionPanel';
import { setVideoClock, clearVideoClock, SEEK_VIDEO } from '../lib/videoClock';

describe('moment rules', () => {
  it('accepts a believable time and rounds it to a tenth', () => {
    expect(cleanVideoTime(83.456)).toBe(83.5);
    expect(cleanVideoTime('12')).toBe(12);
    expect(cleanVideoTime(0)).toBe(0);
  });
  it('refuses nonsense times', () => {
    for (const bad of [-1, NaN, Infinity, MAX_VIDEO_SECONDS + 1, 'abc', null, undefined, '']) expect(cleanVideoTime(bad)).toBeNull();
  });
  it('keeps only a plain video id', () => {
    expect(cleanVideoId('qa-video-1')).toBe('qa-video-1');
    expect(cleanVideoId('<script>')).toBeNull();
    expect(cleanVideoId('x'.repeat(200))).toBeNull();
    expect(cleanVideoId(5)).toBeNull();
  });
  it('ties a moment only to a post of its own, never to a reply', () => {
    expect(postTiming({ videoTime: 30, videoId: 'v1' })).toEqual({ videoTime: 30, videoId: 'v1' });
    expect(postTiming({ videoTime: 30, parentId: 'p1' })).toEqual({ videoTime: null, videoId: null });
    expect(postTiming({ videoTime: 'later' })).toEqual({ videoTime: null, videoId: null });
    expect(postTiming({})).toEqual({ videoTime: null, videoId: null });
  });
  const posts = [
    { id: 'a', created_at: '2026-01-01T10:00:00Z', video_time: 90 },
    { id: 'b', created_at: '2026-01-01T11:00:00Z', video_time: null },
    { id: 'c', created_at: '2026-01-01T12:00:00Z', video_time: 15 },
    { id: 'd', created_at: '2026-01-01T09:00:00Z', video_time: 15 },
  ];
  it('orders newest first, or by video time with untimed posts last', () => {
    expect(orderThreads(posts, 'newest').map(p => p.id)).toEqual(['c', 'b', 'a', 'd']);
    expect(orderThreads(posts, 'time').map(p => p.id)).toEqual(['d', 'c', 'a', 'b']);
  });
  it('finds the posts near the current moment', () => {
    expect(nearMoment(posts, 20).map(p => p.id).sort()).toEqual(['c', 'd']);
    expect(nearMoment(posts, 20, 2)).toEqual([]);
    expect(nearMoment(posts, 85).map(p => p.id)).toEqual(['a']);
  });
});

const wrap = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const post = (over: Record<string, unknown>) => ({ id: 'x', parent_id: null, message: 'm', created_at: '2026-01-01T10:00:00Z', user_id: 'u2', user_name: 'Ann', user_role: 'student', upvote_count: 0, upvoted_by_me: 0, is_best_answer: 0, video_time: null, video_id: null, ...over });

describe('Q&A tied to the video', () => {
  beforeEach(() => {
    Object.values(api).forEach(f => f.mockReset());
    api.list.mockResolvedValue({ discussions: [post({ id: 't1', message: 'What is a stage?', video_time: 83 }), post({ id: 't2', message: 'General question' })] });
    api.create.mockResolvedValue({ success: true });
  });
  afterEach(() => { cleanup(); clearVideoClock('L1'); });

  it('shows a timestamp on a timed question that plays the video from there', async () => {
    const seek = vi.fn(); window.addEventListener(SEEK_VIDEO, seek);
    wrap(<DiscussionPanel lessonId="L1" hasVideo />);
    const chip = await screen.findByRole('button', { name: 'Play the video from 1:23' });
    fireEvent.click(chip);
    expect(seek).toHaveBeenCalledTimes(1);
    expect((seek.mock.calls[0][0] as CustomEvent).detail).toMatchObject({ lessonId: 'L1', time: 83 });
    window.removeEventListener(SEEK_VIDEO, seek);
    expect(screen.queryByRole('button', { name: /Play the video from/ })?.textContent).not.toContain('General');
  });

  it('attaches where the video is now and sends it with the question', async () => {
    wrap(<DiscussionPanel lessonId="L1" hasVideo />);
    await screen.findByText('What is a stage?');
    act(() => setVideoClock({ lessonId: 'L1', videoId: 'qa-video-1', time: 47.2, playing: false }));
    fireEvent.click(await screen.findByRole('button', { name: /Ask about 0:47 in the video/ }));
    expect(screen.getByText(/About 0:47/)).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText(/Ask a question/), { target: { value: 'Why does it pause here?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send question' }));
    await waitFor(() => expect(api.create).toHaveBeenCalledWith('L1', 'Why does it pause here?', undefined, { videoTime: 47.2, videoId: 'qa-video-1' }));
  });

  it('sends an ordinary question with no moment when none is attached', async () => {
    wrap(<DiscussionPanel lessonId="L1" hasVideo />);
    await screen.findByText('General question');
    fireEvent.change(screen.getByPlaceholderText(/Ask a question/), { target: { value: 'Hello?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send question' }));
    await waitFor(() => expect(api.create).toHaveBeenCalledWith('L1', 'Hello?', undefined, undefined));
  });

  it('opens with the moment attached when asked from the player, and lets the learner remove it', async () => {
    wrap(<DiscussionPanel lessonId="L1" hasVideo ask={{ time: 130, videoId: 'qa-video-1', nonce: 1 }} />);
    expect(await screen.findByText(/About 2:10/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove the video time' }));
    expect(screen.queryByText(/About 2:10/)).toBeNull();
  });

  it('can order by video time, and marks what is near the current moment', async () => {
    wrap(<DiscussionPanel lessonId="L1" hasVideo />);
    await screen.findByText('What is a stage?');
    act(() => setVideoClock({ lessonId: 'L1', videoId: 'v', time: 80, playing: true }));
    expect(await screen.findByText('near now')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'By video time' }));
    const messages = screen.getAllByText(/stage|General/).map(e => e.textContent);
    expect(messages[0]).toContain('What is a stage?');
  });

  it('offers no moment on a lesson without a video', async () => {
    wrap(<DiscussionPanel lessonId="L1" />);
    await screen.findByText('General question');
    expect(screen.queryByRole('button', { name: /Play the video from/ })).toBeNull(); // no chip to a video that is not there
    expect(screen.queryByRole('button', { name: /in the video/ })).toBeNull();
    expect(screen.queryByText(/tie a question to a moment/)).toBeNull();
  });
});
