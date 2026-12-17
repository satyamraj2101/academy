import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  ratingShown, lastUpdatedLabel, lessonKind, lessonLength, lessonAccess, nextLessonNumber, previewLesson, totalMinutes, continueLabel, ownership,
  promiseLine, learnPoints, enrollCtaLabel, courseFaq,
} from '../lib/courseMeta';
import { CurriculumAccordion } from '../components/course/CurriculumAccordion';
import { EnrollCard, MobileEnrollBar } from '../components/course/EnrollCard';
import { CourseCast } from '../components/course/CourseCast';

vi.mock('../components/CourseThumbnail', () => ({ CourseThumbnail: () => <div data-testid="thumb" /> }));

const mods = (done: string[] = []) => [
  { id: 'm1', title: 'Module 1: Basics', lessons: [
    { id: 'a', title: 'Welcome', content_type: 'video', video_duration_minutes: 8, is_preview: 1, completed: done.includes('a') },
    { id: 'b', title: 'Terms', content_type: 'text', completed: done.includes('b') },
  ] },
  { id: 'm2', title: 'Module 2: Practice', lessons: [{ id: 'c', title: 'Build one', content_type: 'blocks', video_duration_minutes: 70, completed: done.includes('c') }] },
];

describe('what the landing page claims', () => {
  it('shows a rating only once enough people have reviewed', () => {
    expect(ratingShown({ review_count: 2, avg_rating: 5 })).toBe(false);
    expect(ratingShown({ review_count: 3, avg_rating: 4.6 })).toBe(true);
    expect(ratingShown({ review_count: 0, avg_rating: 0 })).toBe(false);
  });
  it('formats the update date and ignores a bad one', () => {
    expect(lastUpdatedLabel('2026-03-14T10:00:00Z')).toBe('Updated March 2026');
    expect(lastUpdatedLabel('nope')).toBeNull();
    expect(lastUpdatedLabel(null)).toBeNull();
  });
  it('types and lengths lessons', () => {
    expect(lessonKind({ content_type: 'video' }).label).toBe('Video');
    expect(lessonKind({ content_type: 'blocks' }).kind).toBe('interactive');
    expect(lessonKind({ content_type: 'text' }).kind).toBe('reading');
    expect(lessonLength(8)).toBe('8 min');
    expect(lessonLength(65)).toBe('1 h 5 min');
    expect(lessonLength(120)).toBe('2 h');
    expect(lessonLength(null)).toBeNull();
    expect(totalMinutes(mods()[0].lessons)).toBe(8);
  });
  it('writes a one-sentence promise and 4 to 6 learning points', () => {
    expect(promiseLine({ description: 'Learn to run a CLM rollout. Then some more text.' })).toBe('Learn to run a CLM rollout.');
    expect(promiseLine({ subtitle: 'x '.repeat(200) }).length).toBeLessThanOrEqual(172);
    expect(learnPoints(['a', 'b', 'c', 'd', 'e', 'f', 'g'], [])).toHaveLength(6);
    expect(learnPoints(undefined, mods())).toEqual(['Basics', 'Practice']);
  });
  it('picks the main button label for each visitor', () => {
    expect(enrollCtaLabel({ signedIn: false, enrollment: null, priceCents: 5000 })).toBe('Sign up to enroll');
    expect(enrollCtaLabel({ signedIn: true, enrollment: null, priceCents: 5000 })).toBe('Enroll now');
    expect(enrollCtaLabel({ signedIn: true, enrollment: null, priceCents: 0 })).toBe('Enroll for free');
    expect(enrollCtaLabel({ signedIn: true, enrollment: { progress_percent: 40 }, nextLesson: 3, priceCents: 5000 })).toBe('Continue, lesson 3');
    expect(enrollCtaLabel({ signedIn: true, enrollment: { progress_percent: 100 }, priceCents: 5000 })).toBe('Review');
    expect(enrollCtaLabel({ signedIn: true, enrollment: null, hardBlocked: true, priceCents: 5000 })).toBe('Finish the required course first');
    expect(continueLabel(ownership({ progress_percent: 0 })!)).toBe('Start course');
  });
  it('builds a FAQ from what the course really has', () => {
    const q = (c: any, o?: any) => Object.fromEntries(courseFaq(c, o).map(f => [f.q, f.a]));
    expect(q({ has_certification: 1, certification_name: 'CLM Pro' })['Do I get a certificate?']).toContain('CLM Pro');
    expect(q({ has_certification: 0 })['Do I get a certificate?']).toContain('does not issue');
    expect(q({ duration: '2 hours' }, { lessons: 5 })['How long does it take?']).toContain('2 hours across 5 lessons');
  });
});

describe('which lessons are open, and why not', () => {
  it('lets a visitor open the free preview and says enrolling unlocks the rest', () => {
    const a = lessonAccess(mods(), false);
    expect(a.get('a')).toMatchObject({ state: 'preview' });
    expect(a.get('b')).toEqual({ state: 'locked', reason: 'Enroll to unlock' });
  });
  it('names the lesson an enrolled student must finish first', () => {
    const a = lessonAccess(mods(['a']), true);
    expect(a.get('a')).toEqual({ state: 'done' });
    expect(a.get('b')).toMatchObject({ state: 'open' });
    expect(a.get('c')).toEqual({ state: 'locked', reason: 'Finish lesson 2 to unlock' });
    expect(nextLessonNumber(mods(['a']))).toBe(2);
    expect(nextLessonNumber(mods(['a', 'b', 'c']))).toBeNull();
  });
  it('finds the free preview and its number', () => {
    expect(previewLesson(mods())).toMatchObject({ number: 1, lesson: { id: 'a' } });
    expect(previewLesson([{ id: 'x', lessons: [{ id: 'y', title: 'y' }] }])).toBeNull();
  });
});

describe('the curriculum accordion', () => {
  it('shows type, length and a visible reason on each lock, and opens a preview for a visitor', () => {
    const open = vi.fn();
    render(<CurriculumAccordion modules={mods()} enrolled={false} onOpenLesson={open} />);
    expect(screen.getByText(/Video · 8 min/)).toBeInTheDocument();
    expect(screen.getAllByText('Enroll to unlock').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /Welcome/ }));
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }), 'preview');
    // a locked lesson is not a button
    expect(screen.queryByRole('button', { name: /Terms/ })).toBeNull();
  });
  it('collapses and expands modules', () => {
    render(<CurriculumAccordion modules={mods()} enrolled={false} onOpenLesson={vi.fn()} />);
    const second = screen.getByRole('button', { name: /Module 2/ });
    expect(second).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(second);
    expect(second).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
    expect(second).toHaveAttribute('aria-expanded', 'false');
  });
  it('tells an enrolled student which lesson to finish', () => {
    render(<CurriculumAccordion modules={mods(['a'])} enrolled onOpenLesson={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Module 2/ }));
    expect(screen.getByText('Finish lesson 2 to unlock')).toBeInTheDocument();
  });
});

describe('the enrol card and bar', () => {
  const base = { label: 'Enroll now', onAction: vi.fn(), priceCents: 5000 };
  it('shows the price and the button for a buyer', () => {
    render(<EnrollCard course={{ title: 'T' }} state={base} includes={['5 lessons']} previewLabel="Preview lesson 1 free" onPreview={vi.fn()} />);
    expect(screen.getByText('$50')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enroll now' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Preview lesson 1 free/ })).toBeInTheDocument();
    expect(screen.getByText('5 lessons')).toBeInTheDocument();
  });
  it('shows progress in place of the price for an owner, on the card and on the bar', () => {
    const owned = { ...base, label: 'Continue, lesson 3', owned: { percent: 40, lessonsDone: 2, lessonsTotal: 5 } };
    const { container } = render(<><EnrollCard course={{ title: 'T' }} state={owned} includes={[]} /><MobileEnrollBar state={owned} /></>);
    expect(screen.getByText('40% complete')).toBeInTheDocument();
    expect(screen.getByText('2 of 5 lessons done')).toBeInTheDocument();
    expect(screen.queryByText('$50')).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Continue, lesson 3' })).toHaveLength(2);
    expect(container.querySelector('[role=progressbar]')).toHaveAttribute('aria-valuenow', '40');
  });
  it('offers no button while the curriculum is unfinished', () => {
    render(<><EnrollCard course={{ title: 'T' }} state={{ ...base, notReady: true }} includes={[]} /><MobileEnrollBar state={{ ...base, notReady: true }} /></>);
    expect(screen.queryByRole('button', { name: 'Enroll now' })).toBeNull();
    expect(screen.getByText('Coming soon')).toBeInTheDocument();
  });
  it('names the cast', () => {
    render(<CourseCast />);
    expect(screen.getByText('Soomy, Indoo and Lily')).toBeInTheDocument();
  });
});
