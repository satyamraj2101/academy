import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, waitFor, renderHook, fireEvent } from '@testing-library/react';

const me = vi.fn();
const courseGet = vi.fn();
vi.mock('../academy/api', () => ({
  academyAPI: {
    auth: { me: (...a: any[]) => me(...a), logout: vi.fn() },
    courses: { get: (...a: any[]) => courseGet(...a), list: vi.fn() },
    lessons: { get: vi.fn() },
  },
}));
// The prefetcher imports the real page; a stub keeps this test about routing, not about the page.
vi.mock('../pages/academy/CourseDetail', () => ({ CourseDetailComponent: () => null }));

import { AcademyProvider, useAcademy, readUserHint } from '../academy/context';
import { skeletonKindForPath, titleForPath } from '../components/skeletons';
import { prefetchRoute } from '../lib/routeLoaders';
import { useSpokeTour, SPOKE_STEP_MS, CommunityHub } from '../components/CommunityHub';

const USER = { id: 'u1', email: 'a@b.c', fullName: 'Ada L', role: 'student', partnerStatus: 'none', creditBalance: 0, referralCode: 'X' };

function Probe() {
  const { user, loading } = useAcademy();
  return <p data-testid="p">{loading ? 'unknown' : user ? `in:${user.fullName}` : 'out'}</p>;
}

beforeEach(() => { localStorage.clear(); me.mockReset(); courseGet.mockReset(); });
afterEach(() => vi.useRealTimers());

describe('session known before first paint', () => {
  it('a cached user means signed-in at once, with no "unknown" state, while /auth/me is still pending', () => {
    localStorage.setItem('spotclm_user_hint', JSON.stringify(USER));
    me.mockReturnValue(new Promise(() => {}));
    render(<AcademyProvider><Probe /></AcademyProvider>);
    expect(screen.getByTestId('p').textContent).toBe('in:Ada L');
  });

  it('with no cache the state is "unknown" (not signed out) until /auth/me answers', async () => {
    let resolve!: (v: any) => void;
    me.mockReturnValue(new Promise(r => { resolve = r; }));
    render(<AcademyProvider><Probe /></AcademyProvider>);
    expect(screen.getByTestId('p').textContent).toBe('unknown');
    await act(async () => { resolve({ success: true, user: USER }); });
    expect(screen.getByTestId('p').textContent).toBe('in:Ada L');
    expect(readUserHint()?.id).toBe('u1');
  });

  it('a "not signed in" answer clears a stale cached user', async () => {
    localStorage.setItem('spotclm_user_hint', JSON.stringify(USER));
    me.mockResolvedValue({ success: false });
    render(<AcademyProvider><Probe /></AcademyProvider>);
    await waitFor(() => expect(screen.getByTestId('p').textContent).toBe('out'));
    expect(readUserHint()).toBeNull();
  });

  it('ignores a corrupt cache', () => {
    localStorage.setItem('spotclm_user_hint', '{nope');
    expect(readUserHint()).toBeNull();
  });
});

describe('route skeletons and titles', () => {
  it('picks the skeleton that matches the page', () => {
    expect(skeletonKindForPath('/courses')).toBe('catalog');
    expect(skeletonKindForPath('/courses/abc')).toBe('course');
    expect(skeletonKindForPath('/dashboard')).toBe('dashboard');
    expect(skeletonKindForPath('/course-player/c1/lesson/l1')).toBe('player');
    expect(skeletonKindForPath('/settings')).toBe('generic');
  });
  it('gives a title straight away', () => {
    expect(titleForPath('/courses')).toBe('Courses | SpotCLM Academy');
    expect(titleForPath('/course-player/c/lesson/l')).toBe('Lesson | SpotCLM Academy');
    expect(titleForPath('/nope')).toBeNull();
  });
});

describe('prefetch on intent', () => {
  it('hovering a course link starts the course query under the shared key', async () => {
    courseGet.mockResolvedValue({ success: true, course: { id: 'abc' }, modules: [] });
    prefetchRoute('/courses/abc');
    await waitFor(() => expect(courseGet).toHaveBeenCalledWith('abc'));
  });
});

describe('home diagram motion', () => {
  it('plays once through and stops on the last spoke', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useSpokeTour(3, true));
    expect(result.current.current).toBe(0);
    act(() => { vi.advanceTimersByTime(SPOKE_STEP_MS); });
    act(() => { vi.advanceTimersByTime(SPOKE_STEP_MS); });
    expect(result.current.current).toBe(2);
    act(() => { vi.advanceTimersByTime(SPOKE_STEP_MS); });
    expect(result.current.done).toBe(true);
    act(() => { vi.advanceTimersByTime(SPOKE_STEP_MS * 5); });
    expect(result.current.current).toBe(2); // no loop
  });
  it('does not move while paused', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useSpokeTour(3, false));
    act(() => { vi.advanceTimersByTime(SPOKE_STEP_MS * 5); });
    expect(result.current.current).toBe(0);
  });
  it('has a pause control that toggles', () => {
    render(<CommunityHub />);
    fireEvent.click(screen.getByRole('button', { name: /pause highlights/i }));
    expect(screen.getByRole('button', { name: /resume highlights/i })).toBeInTheDocument();
  });
});
