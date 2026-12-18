import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import { ProgressRing } from '../components/ProgressRing';
import { LessonChecklist, type ChecklistRow } from '../components/LessonChecklist';
import { LessonReader, readKey, type ReaderItem } from '../components/reader/LessonReader';

afterEach(cleanup);
beforeEach(() => localStorage.clear());

describe('ProgressRing', () => {
  it('names what it measures and reports the value', () => {
    render(<ProgressRing percent={42} label="Lesson progress" />);
    const bar = screen.getByRole('progressbar', { name: 'Lesson progress' });
    expect(bar.getAttribute('aria-valuenow')).toBe('42');
    expect(bar.getAttribute('aria-valuetext')).toBe('42%');
  });
  it('keeps the value between 0 and 100 and ignores junk', () => {
    render(<><ProgressRing percent={250} label="a" /><ProgressRing percent={-5} label="b" /><ProgressRing percent={NaN} label="c" /></>);
    expect(screen.getByRole('progressbar', { name: 'a' }).getAttribute('aria-valuenow')).toBe('100');
    expect(screen.getByRole('progressbar', { name: 'b' }).getAttribute('aria-valuenow')).toBe('0');
    expect(screen.getByRole('progressbar', { name: 'c' }).getAttribute('aria-valuenow')).toBe('0');
  });
  it('draws the arc in proportion, and no arc when empty or locked', () => {
    const arc = (c: HTMLElement) => c.querySelectorAll('circle').length;
    const empty = render(<ProgressRing percent={0} label="x" />);
    expect(arc(empty.container)).toBe(1);
    cleanup();
    const half = render(<ProgressRing percent={50} size={28} stroke={3} label="x" />);
    const arcEl = half.container.querySelectorAll('circle')[1];
    const r = (28 - 3) / 2, c = 2 * Math.PI * r;
    expect(Number(arcEl.getAttribute('stroke-dashoffset'))).toBeCloseTo(c / 2, 3);
    cleanup();
    const locked = render(<ProgressRing percent={60} locked label="x" />);
    expect(arc(locked.container)).toBe(1);
    expect(screen.getByRole('progressbar').getAttribute('aria-valuetext')).toBe('Locked');
  });
  it('can be decoration only, without a role', () => {
    render(<ProgressRing percent={30} decorative />);
    expect(screen.queryByRole('progressbar')).toBeNull();
  });
});

describe('LessonChecklist', () => {
  const rows: ChecklistRow[] = [
    { key: 'questions', label: 'Answer the video questions', detail: '1 of 2 answered', fraction: 0.5, done: false, actionLabel: 'Answer', onAction: vi.fn() },
    { key: 'exercises', label: 'Finish the exercises', detail: '1 of 1 finished', fraction: 1, done: true },
    { key: 'notes', label: 'Read the notes', detail: '0% read', fraction: 0, done: false, recommended: true, actionLabel: 'Read', onAction: vi.fn() },
  ];
  const base = { percent: 40, rows, completed: false, ready: false, canClick: false, checking: false, onComplete: vi.fn(), completing: false };

  it('says how many required things are left, and lets the student go to each', () => {
    render(<LessonChecklist {...base} />);
    expect(screen.getByRole('heading', { name: 'One thing left' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Answer.*Answer the video questions/ }));
    expect(rows[0].onAction).toHaveBeenCalledTimes(1);
    expect(screen.getByText('(recommended)')).toBeTruthy(); // the notes are advice, not a blocker
    expect(screen.queryByRole('button', { name: /Mark lesson complete/ })).toBeNull();
  });
  it('has no second Mark complete button: the bottom bar owns the one action', () => {
    const done = rows.map(r => ({ ...r, done: true }));
    render(<LessonChecklist {...base} rows={done} ready canClick />);
    expect(screen.queryByRole('button', { name: /Mark (lesson )?complete/ })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Ready to mark complete' })).toBeTruthy();
  });
  it('never says everything is done while the time gate is still counting down', () => {
    const done = rows.map(r => ({ ...r, done: true }));
    render(<LessonChecklist {...base} rows={done} ready={false} canClick={false} waitSeconds={45} />);
    expect(screen.getByRole('heading', { name: 'Mark complete opens in 0:45' })).toBeTruthy();
    expect(screen.queryByText(/Everything is done/)).toBeNull();
  });
  it('shows the next lesson once the lesson is complete', () => {
    const go = vi.fn();
    render(<LessonChecklist {...base} percent={100} completed ready next={{ title: 'Obligations', onGo: go }} />);
    expect(screen.getByRole('heading', { name: 'Lesson complete' })).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: /Next lesson/ })[0]);
    expect(go).toHaveBeenCalled();
    expect(screen.queryByText('Answer the video questions')).toBeNull(); // the list is gone when there is nothing left
  });
  it('does not claim anything while it is still checking', () => {
    render(<LessonChecklist {...base} checking />);
    expect(screen.getByRole('heading', { name: 'Checking your progress' })).toBeTruthy();
  });
});

describe('LessonReader', () => {
  const md = 'A short lead-in before any heading.\n\n## First stop\n\nText one.\n\n> **Tip:** Keep dates in one calendar.\n\n## Second stop\n\n**Term:** its meaning.\n\n1. Do this\n2. Then this';
  const items: ReaderItem[] = [{ key: 's1', kind: 'text', content: md }, { key: 'a1', kind: 'block', anchorId: 'ex-1', node: <p>An exercise goes here</p> }];

  it('lays the notes out as numbered chapters with a route to each', () => {
    render(<LessonReader lessonId="L1" items={items} />);
    const nav = screen.getByRole('navigation', { name: 'Chapters' });
    expect(within(nav).getAllByRole('button')).toHaveLength(2);
    expect(screen.getByRole('heading', { level: 3, name: 'First stop' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: 'Second stop' })).toBeTruthy();
    expect(screen.getByText('2 chapters')).toBeTruthy(); // too short to promise a reading time
  });
  it('draws a quote as a labelled callout and a bold term as a key-term card', () => {
    const { container } = render(<LessonReader lessonId="L1" items={items} />);
    const callout = screen.getByRole('complementary', { name: 'Tip' });
    expect(callout.textContent).toContain('Keep dates in one calendar.');
    expect(container.querySelector('dl.reader-defs dt')?.textContent).toBe('Term');
  });
  it('keeps activities in place between the chapters and gives them an anchor', () => {
    const { container } = render(<LessonReader lessonId="L1" items={items} />);
    expect(screen.getByText('An exercise goes here')).toBeTruthy();
    expect(container.querySelector('#ex-1')).toBeTruthy();
  });
  it('reports how much has been read, starting from what was saved for this lesson', () => {
    localStorage.setItem(readKey('L1'), JSON.stringify(['s1-0']));
    const seen = vi.fn();
    render(<LessonReader lessonId="L1" items={items} onProgress={seen} />);
    // three text cards (lead-in and two chapters); one is saved as read
    expect(seen).toHaveBeenLastCalledWith(1 / 3);
  });
  it('opens links to other sites in a new tab so the lesson is never replaced', () => {
    render(<LessonReader lessonId="L4" items={[{ key: 'l', kind: 'text', content: 'See [the guide](https://example.com/guide) and [a section](#two).\n\n## Two\n\nText' }, { key: 'h', kind: 'text', content: '<p>Old <a href="https://example.org/x">page</a></p>' }]} />);
    const guide = screen.getByRole('link', { name: 'the guide' });
    expect(guide.getAttribute('target')).toBe('_blank');
    expect(guide.getAttribute('rel')).toContain('noopener');
    expect(screen.getByRole('link', { name: 'a section' }).getAttribute('target')).toBeNull();
    expect(screen.getByRole('link', { name: 'page' }).getAttribute('target')).toBe('_blank');
  });
  it('renders nothing for a lesson with no notes', () => {
    const { container } = render(<LessonReader lessonId="L2" items={[]} />);
    expect(container.firstChild).toBeNull();
  });
  it('reads older HTML lessons as a single card', () => {
    render(<LessonReader lessonId="L3" items={[{ key: 'h', kind: 'text', content: '<h2>Old</h2><p>Body text</p>' }]} />);
    expect(screen.getByText('Body text')).toBeTruthy();
  });
});
