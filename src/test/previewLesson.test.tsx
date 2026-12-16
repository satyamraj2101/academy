// The open preview page: anyone can read and watch a free preview lesson, sees what the course costs, and is sent to the course page to enroll. Nothing is saved for the visitor.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';

const player = vi.hoisted(() => ({ props: null as any }));
vi.mock('../components/video/InteractiveVideoPlayer', () => ({ InteractiveVideoPlayer: (p: any) => { player.props = p; return <div data-testid="player">player for {p.content.videoId}</div>; } }));
vi.mock('../pages/academy/LessonSectionBlocks', () => ({ MarkdownSection: ({ content }: { content: string }) => <div>{content}</div>, VideoSection: () => <div>plain video</div> }));
vi.mock('../lib/interactiveVideo', () => ({ parseContent: (c: string) => JSON.parse(c) }));
import { PreviewLessonComponent } from '../pages/academy/PreviewLesson';

const IV = JSON.stringify({ videoId: 'v1', src: '/api/academy/media/videos/v1/final.mp4?e=1&u=p&s=x', duration: 60, stations: [], chapters: [], checkpoints: [] });
const data = (over: any = {}) => ({ success: true, lesson: { id: 'LP', title: 'What a clause is', sections: [{ id: 'a', section_type: 'markdown', content: 'Clauses are the building blocks.' }, { id: 'b', section_type: 'interactive_video', content: IV }] }, course: { id: 'C1', title: 'Foundation', price_usd: 30, price_inr: 2500, enroll_url: '/courses/C1' }, ...over });
const Where = () => <p data-testid="where">{useLocation().pathname}</p>;
const show = () => render(<HelmetProvider><MemoryRouter initialEntries={['/preview/LP']}><Routes><Route path="/preview/:lessonId" element={<PreviewLessonComponent />} /><Route path="/courses/:id" element={<Where />} /></Routes></MemoryRouter></HelmetProvider>);
const fetchMock = vi.fn();
beforeEach(() => { vi.stubGlobal('fetch', fetchMock); fetchMock.mockReset(); });
afterEach(() => vi.unstubAllGlobals());

describe('the free preview page', () => {
  it('shows the text, the video and the price, asks for no sign-in, and sends nothing about the visitor', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(data()), { status: 200 }));
    show();
    expect(await screen.findByText('What a clause is')).toBeInTheDocument();
    expect(screen.getByText('Free preview')).toBeInTheDocument();
    expect(screen.getByText('Clauses are the building blocks.')).toBeInTheDocument();
    expect(screen.getByTestId('player')).toHaveTextContent('player for v1');
    expect(player.props).toMatchObject({ tracking: false, initial: null }); await expect(player.props.onSave({})).resolves.toBeUndefined();   // watching saves nothing
    expect(screen.getAllByText('₹2,500').length).toBeGreaterThan(0);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/academy/preview/lessons/LP'); expect(fetchMock.mock.calls[0][1]).toMatchObject({ credentials: 'omit' });
    expect(screen.queryByText(/sign in/i)).toBeNull();
  });
  it('the enroll button goes to the course page', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(data()), { status: 200 }));
    show();
    fireEvent.click((await screen.findAllByRole('button', { name: /Enroll in the full course/ }))[0]);
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/courses/C1'));
  });
  it('a free course says so, and a lesson that is not a preview says so plainly', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(data({ course: { id: 'C1', title: 'Free', price_usd: 0, price_inr: 0, enroll_url: '/courses/C1' } })), { status: 200 }));
    const first = show();
    expect((await screen.findAllByRole('button', { name: /Enroll for free/ })).length).toBeGreaterThan(0);
    first.unmount();
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: 'Lesson not found' }), { status: 404 }));
    show();
    expect(await screen.findByText('This lesson is not a free preview.')).toBeInTheDocument();
  });
  it('shows a lesson whose video is its own address, with no video block', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(data({ lesson: { id: 'LP', title: 'Old style lesson', video_url: '/api/academy/media/videos/v1.mp4?e=1&u=p&s=x', sections: [{ id: 'a', section_type: 'markdown', content: 'Text.' }] } })), { status: 200 }));
    show();
    expect(await screen.findByText('Old style lesson')).toBeInTheDocument();
    expect(screen.getByText('plain video')).toBeInTheDocument();
  });

  it('tells a visitor who opened too many previews to wait', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: 'Too many previews opened from this connection. Try again in an hour, or sign up to see more.' }), { status: 429 }));
    show();
    expect(await screen.findByText(/Too many previews/)).toBeInTheDocument();
  });
});
