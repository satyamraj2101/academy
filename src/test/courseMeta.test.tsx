import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import {
  pluralise, formatDuration, normalizePlatform, clmPlatforms, ownership, ownershipLabel, catalogCounts, catalogSummary, courseIncludes,
  curriculumReady, stripModulePrefix, starterCourses, resumeCandidate, courseHref, canonicalCourseHref,
} from '../lib/courseMeta';

const api = vi.hoisted(() => ({ user: { id: 'u1', email: 'a@b.c', fullName: 'A B' } as any }));
vi.mock('../academy/api', () => ({ academyAPI: { courses: { start: vi.fn() } } }));
vi.mock('../academy/context', () => ({ useAcademy: () => ({ user: api.user }) }));
vi.mock('../academy/AuthDialog', () => ({ useAuthDialog: () => ({ openAuth: vi.fn() }) }));
import { CourseCard } from '../components/CourseCard';

const UUID = '3f2b8c1e-5d4a-4e2b-9c1f-0a1b2c3d4e5f';
const course = (over: Record<string, unknown> = {}) => ({ id: 'c1', title: 'Enterprise CLM Consulting Mastery', description: 'x', level: 'Advanced', duration: '12 Weeks', price_usd: 800000, category: 'Consulting', platforms: ['Leah'], prerequisites: [], ...over });
beforeEach(() => { api.user = { id: 'u1' }; });

describe('wording and numbers', () => {
  it('pluralises properly', () => {
    expect(pluralise(1, 'student')).toBe('1 student');
    expect(pluralise(4, 'student')).toBe('4 students');
    expect(pluralise(1, 'quiz', 'quizzes')).toBe('1 quiz');
    expect(pluralise(1200, 'course')).toBe('1,200 courses');
  });
  it('uses one duration format', () => {
    expect(formatDuration('4 Weeks')).toBe('4 weeks');
    expect(formatDuration('2 weeks')).toBe('2 weeks');
    expect(formatDuration('~2 hours')).toBe('2 hours');
    expect(formatDuration('1 Hour')).toBe('1 hour');
    expect(formatDuration('90 min')).toBe('90 minutes');
    expect(formatDuration('Welcome unit')).toBeNull();
    expect(formatDuration('')).toBeNull();
  });
  it('counts courses and tracks from one list, ignoring case', () => {
    const list = [{ category: 'CLM' }, { category: 'clm ' }, { category: 'Admin' }];
    expect(catalogCounts(list)).toEqual({ courses: 3, tracks: 2 });
    expect(catalogSummary(17, 11)).toBe('17 courses across 11 tracks');
    expect(catalogSummary(6, 4, 3)).toBe('6 more to explore');
  });
  it('strips a repeated module number from a title', () => {
    expect(stripModulePrefix('Module 1: Requirements Gathering')).toBe('Requirements Gathering');
    expect(stripModulePrefix('Requirements Gathering')).toBe('Requirements Gathering');
    expect(stripModulePrefix('Module 2')).toBe('Module 2');
  });
});

describe('platforms', () => {
  it('keeps CLM platforms only, as a student should see them', () => {
    expect(normalizePlatform('Anthropic')).toBeNull();
    expect(normalizePlatform('OpenAI')).toBeNull();
    expect(normalizePlatform('All Platforms')).toBeNull();
    expect(normalizePlatform('CLOUD 1.14')).toBe('ContractPodAi');
    expect(normalizePlatform('Leah')).toBe('Leah');
    expect(clmPlatforms(['Leah', 'OpenAI', 'Leah', 'Ironclad'])).toEqual(['Leah', 'Ironclad']);
    expect(clmPlatforms(null)).toEqual([]);
  });
});

describe('what a course includes', () => {
  it('lists only what exists: no quizzes line when there are none, a certificate only when issued', () => {
    const none = courseIncludes({ lesson_count: 9, quiz_count: 0, has_certification: 0, duration: '2 hours' });
    expect(none.join('|')).not.toMatch(/quiz|certificate/i);
    expect(none[0]).toBe('9 lessons with video and readings');
    const all = courseIncludes({ lesson_count: 1, quiz_count: 1, has_certification: 1, duration: '4 Weeks' });
    expect(all).toEqual(['1 lesson with video and readings', '1 quiz to check what you have learned', 'About 4 weeks of study, at your own pace', 'A certificate anyone can verify']);
  });
  it('is ready only when every module has lessons', () => {
    expect(curriculumReady([])).toBe(false);
    expect(curriculumReady([{ lessons: [1] }, { lessons: [] }])).toBe(false);
    expect(curriculumReady([{ lessons: [1] }, { lessons: [1, 2] }])).toBe(true);
  });
});

describe('ownership', () => {
  it('never offers a course that is owned for sale again', () => {
    expect(ownership(null)).toBeNull();
    expect(ownershipLabel(ownership({ progress_percent: 100 })!)).toBe('Review course');
    expect(ownershipLabel(ownership({ progress_percent: 40 })!)).toBe('Continue');
    expect(ownershipLabel(ownership({ progress_percent: 0 })!)).toBe('Start course');
  });
  it('the home page starts with free courses, leaves out the owned ones, and picks up the furthest open course', () => {
    const list = [{ id: 'a', price_usd: 800000, level: 'Advanced' }, { id: 'b', price_usd: 150000, level: 'Beginner' }, { id: 'c', price_usd: 0, level: 'Beginner' }, { id: 'd', price_usd: 0, level: 'Advanced' }];
    expect(starterCourses(list, new Set(), 4).map(c => c.id)).toEqual(['c', 'd', 'b', 'a']);
    expect(starterCourses(list, new Set(['c', 'a']), 4).map(c => c.id)).toEqual(['d', 'b']);
    expect(resumeCandidate([{ progress_percent: 100 }, { progress_percent: 20 }, { progress_percent: 60 }])).toEqual({ progress_percent: 60 });
    expect(resumeCandidate([{ progress_percent: 100 }])).toBeNull();
  });
});

describe('course addresses', () => {
  it('uses the id when it is readable and the slug of the title when the id is a UUID', () => {
    expect(courseHref({ id: 'clm-fundamentals', title: 'CLM Fundamentals' })).toBe('/courses/clm-fundamentals');
    expect(courseHref({ id: UUID, title: 'Mastering Workflow & Templates' })).toBe('/courses/mastering-workflow-and-templates');
    expect(canonicalCourseHref(UUID, { id: UUID, title: 'Mastering Workflow & Templates' })).toBe('/courses/mastering-workflow-and-templates');
    expect(canonicalCourseHref('mastering-workflow-and-templates', { id: UUID, title: 'Mastering Workflow & Templates' })).toBeNull();
    expect(canonicalCourseHref('clm-fundamentals', { id: 'clm-fundamentals', title: 'CLM Fundamentals' })).toBeNull();
  });
});

describe('the course card for a course the student owns', () => {
  const show = (enrollment: any) => render(<MemoryRouter><CourseCard course={course()} enrollment={enrollment} /></MemoryRouter>);
  it('says Review course for a finished course and never Enroll now', () => {
    show({ progress_percent: 100 });
    expect(screen.getByRole('button', { name: 'Review' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enroll now' })).toBeNull();
    expect(screen.queryByText('$8,000')).toBeNull();
    expect(screen.getByText('Completed')).toBeInTheDocument();
  });
  it('says Continue with the progress for a started course', () => {
    show({ progress_percent: 35 });
    expect(screen.getByRole('button', { name: 'Continue' })).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '35');
  });
  it('says which lesson Continue opens, from the lessons finished so far', () => {
    render(<MemoryRouter><CourseCard course={course()} enrollment={{ progress_percent: 40, lessons_done: 2, lessons_total: 5 }} /></MemoryRouter>);
    expect(screen.getByRole('button', { name: 'Continue, lesson 3' })).toBeInTheDocument();
  });
  it('shows the price and Enroll now for a course that is not owned, with one duration format', () => {
    show(null);
    expect(screen.getByRole('button', { name: 'Enroll now' })).toBeInTheDocument();
    expect(screen.getByText('12 weeks')).toBeInTheDocument();
  });
});
