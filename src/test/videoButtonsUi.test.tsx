// What a learner sees (the buttons over the video and the list under it) and what a creator uses (the panel in the lesson editor).
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';

const admin = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock('../admin/hooks/useD1Query', () => ({ adminFetch: admin.fetch }));
vi.mock('../lib/toast', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
import { VideoButtonsOverlay, VideoButtonList } from '../components/video/VideoButtons';
import { VideoButtonsPanel } from '../admin/components/builder/VideoButtonsPanel';

const b = (id: string, at: number, label: string, target: any, extra: any = {}) => ({ id, at, seconds: 8, label, target, ...extra });
const buttons = [
  b('l', 10, 'Read the guide', { type: 'link', url: 'https://example.com/guide' }),
  b('d', 10, 'Get the handout', { type: 'download', url: '/api/assets/uploads/handout.pdf' }),
  b('s', 30, 'Open the exercise', { type: 'section', anchor: 'ex-E1' }),
  b('q', 30, 'Take the quiz', { type: 'quiz', quizId: 'Q1' }),
  b('e', 50, 'Enroll', { type: 'enroll' }),
  b('x', 999, 'After the end', { type: 'link', url: 'https://example.com/late' }, { late: true }),
];

describe('buttons over the video', () => {
  it('show only in their moment, as real links that open safely, and a download is a download', () => {
    const { rerender } = render(<VideoButtonsOverlay buttons={buttons} now={5} />);
    expect(screen.queryByRole('link')).toBeNull();
    rerender(<VideoButtonsOverlay buttons={buttons} now={12} />);
    const link = screen.getByRole('link', { name: /Read the guide/ });
    expect(link).toHaveAttribute('href', 'https://example.com/guide'); expect(link).toHaveAttribute('target', '_blank'); expect(link.getAttribute('rel')).toMatch(/noopener/);
    expect(screen.getByRole('link', { name: /Get the handout/ })).toHaveAttribute('download');
    rerender(<VideoButtonsOverlay buttons={buttons} now={19} />);
    expect(screen.queryByRole('link')).toBeNull();
  });
  it('a section or quiz button scrolls the page to that part and does nothing to the video', () => {
    const target = document.createElement('div'); target.id = 'quiz-Q1'; target.scrollIntoView = vi.fn(); document.body.appendChild(target);
    const video = document.createElement('video'); video.pause = vi.fn(); document.body.appendChild(video);
    render(<VideoButtonsOverlay buttons={buttons} now={31} />);
    fireEvent.click(screen.getByRole('button', { name: /Take the quiz/ }));
    expect(target.scrollIntoView).toHaveBeenCalled(); expect(video.pause).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Open the exercise/ }));              // no such part on this page: nothing breaks
    target.remove(); video.remove();
  });
  it('the enroll button is shown only to someone who has not enrolled, and goes to the course page', () => {
    const { rerender } = render(<VideoButtonsOverlay buttons={buttons} now={51} enrolled enrollUrl="/courses/C1" />);
    expect(screen.queryByRole('link', { name: /Enroll/ })).toBeNull();
    rerender(<VideoButtonsOverlay buttons={buttons} now={51} enrolled={false} enrollUrl="/courses/C1" />);
    expect(screen.getByRole('link', { name: /Enroll/ })).toHaveAttribute('href', '/courses/C1');
  });
  it('are on a phone-sized layout: they wrap and each is at least 44 pixels tall', () => {
    render(<VideoButtonsOverlay buttons={buttons} now={12} />);
    expect(screen.getByRole('group', { name: /Links for this moment/ }).className).toMatch(/flex-wrap/);
    expect(screen.getByRole('link', { name: /Read the guide/ }).className).toMatch(/min-h-\[44px\]/);
  });
});

describe('the list under the video (B3)', () => {
  it('lists every button with its time, leaves out one that sits after the end, and leaves out enroll for an enrolled learner', () => {
    const { rerender } = render(<VideoButtonList buttons={buttons} />);
    const nav = screen.getByRole('navigation', { name: /Links from the video/ });
    expect(within(nav).getAllByRole('listitem')).toHaveLength(4);
    expect(within(nav).getAllByText('at 0:30', { selector: 'span' })).toHaveLength(2);       // the exercise and the quiz both come at 0:30
    expect(within(nav).queryByText(/After the end/)).toBeNull(); expect(within(nav).queryByText(/Enroll/)).toBeNull();
    rerender(<VideoButtonList buttons={buttons} enrolled={false} enrollUrl="/courses/C1" />);
    expect(screen.getByRole('link', { name: /Enroll/ })).toHaveAttribute('href', '/courses/C1');
    rerender(<VideoButtonList buttons={[]} />);
    expect(screen.queryByRole('navigation')).toBeNull();
  });
});

describe('the panel in the lesson editor', () => {
  const view = (over: any = {}) => ({ videos: [{ videoId: 'V1', duration: 100, buttons: [b('l', 10, 'Read the guide', { type: 'link', url: 'https://example.com/guide' })], suggestions: [{ id: 'S1', button: { at: 85, seconds: 12, label: 'Take the quiz', target: { type: 'quiz', quizId: 'Q1' } }, reason: 'The lesson has a quiz: offer it near the end.', source: 'chapters', proposedBy: 'aditya@x.com' }], ...over }], facts: { isPreview: false, quizzes: [{ id: 'Q1', title: 'Lesson quiz' }], exercises: [{ id: 'E1' }], assignments: [], downloads: [] }, max: 12 });
  const onChanged = vi.fn();
  beforeEach(() => { vi.clearAllMocks(); admin.fetch.mockImplementation(async (path: string, o?: any) => (o?.method === 'POST' ? { ...view(), note: 'Done.' } : path.includes('check=links') ? { results: [{ url: 'https://example.com/guide', ok: false, note: 'The page was not found.' }] } : view())); });

  it('lists the buttons and the waiting suggestions with their reason, and approving one asks the server and updates the editor', async () => {
    render(<VideoButtonsPanel lessonId="L1" videoId="V1" courseId="C1" onChanged={onChanged} />);
    expect(await screen.findByText('Read the guide')).toBeInTheDocument();
    expect(screen.getByText(/The lesson has a quiz: offer it near the end/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(admin.fetch.mock.calls.some(c => c[1]?.method === 'POST' && JSON.parse(c[1].body).action === 'decide' && JSON.parse(c[1].body).approve === true)).toBe(true));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });
  it('adds a button with its time, label and target, and removes one', async () => {
    render(<VideoButtonsPanel lessonId="L1" videoId="V1" courseId="C1" onChanged={onChanged} />);
    await screen.findByText('Read the guide');
    fireEvent.change(screen.getByLabelText('Second'), { target: { value: '40' } });
    fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'Open the clause' } });
    fireEvent.change(screen.getByLabelText('Address'), { target: { value: 'https://example.com/clause' } });
    admin.fetch.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /Add/ }));
    await waitFor(() => expect(admin.fetch).toHaveBeenCalled());
    const sent = JSON.parse(admin.fetch.mock.calls.find(c => c[1]?.method === 'POST')![1].body);
    expect(sent).toMatchObject({ action: 'set', lessonId: 'L1', videoId: 'V1' });
    expect(sent.buttons.map((x: any) => x.label)).toEqual(['Read the guide', 'Open the clause']); expect(sent.buttons[1]).toMatchObject({ at: 40, target: { type: 'link', url: 'https://example.com/clause' } });
    admin.fetch.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Remove the button Read the guide' }));
    await waitFor(() => expect(JSON.parse(admin.fetch.mock.calls[0][1].body).buttons).toEqual([]));
  });
  it('checks the course\'s links and names the broken ones', async () => {
    render(<VideoButtonsPanel lessonId="L1" videoId="V1" courseId="C1" onChanged={onChanged} />);
    await screen.findByText('Read the guide');
    fireEvent.click(screen.getByRole('button', { name: /Check the course's links/ }));
    expect(await screen.findByText(/Broken: https:\/\/example.com\/guide/)).toBeInTheDocument();
  });
});
