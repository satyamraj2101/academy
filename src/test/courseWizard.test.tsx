import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const admin = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock('../admin/hooks/useD1Query', () => ({ adminFetch: admin.fetch }));
vi.mock('../admin/hooks/useGeminiModels', () => ({ useGeminiModels: () => ({ models: [{ name: 'm1', displayName: 'Model one' }], selectedModel: 'm1', setSelectedModel: vi.fn() }) }));
vi.mock('../lib/toast', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('../admin/components/PromptImprover', () => ({ PromptImprover: () => null }));
vi.mock('../admin/components/builder/ModalAccountSelect', () => ({ ModalAccountSelect: () => null }));   // it has its own test; here it would use up the mocked answers
vi.mock('../admin/components/builder/CloudCourseBuild', () => ({ CloudCourseBuild: () => <div>build progress</div>, RecentBuilds: () => null }));

import CourseWizardPage from '../admin/pages/academy/CourseWizardPage';
import { briefStrength, estimateCourse, FIELD_INFO, GUIDE, PATHS, saveDraft, loadDraft, clearDraft, DRAFT_KEY } from '../admin/components/builder/courseWizardInfo';
import type { FieldKey } from '../admin/components/builder/courseWizardInfo';

const page = () => render(<MemoryRouter><CourseWizardPage /></MemoryRouter>);

beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); });

describe('wizard information', () => {
  it('explains every option and says what it changes', () => {
    for (const [key, info] of Object.entries(FIELD_INFO)) {
      expect(info.what.length, key).toBeGreaterThan(15);
      expect(info.title, key).toBeTruthy();
    }
    // the options an admin has to choose carry a plain statement of their effect
    for (const k of ['topic', 'audience', 'goal', 'level', 'modules', 'tone', 'source', 'videos'] as FieldKey[]) expect(FIELD_INFO[k].effect, k).toBeTruthy();
  });

  it('keeps the interface wording plain: no exclamation marks, no hype', () => {
    const all = [...Object.values(FIELD_INFO).flatMap(i => [i.what, i.effect, i.tip, i.example]), ...GUIDE.flatMap(g => [g.body, g.title]),
      ...Object.values(PATHS).flatMap(p => [p.summary, p.youDo, p.bestFor, ...p.youGet])].filter(Boolean).join(' ');
    expect(all).not.toMatch(/!/);
    expect(all).not.toMatch(/supercharge|seamless|unlock|magic|revolutioni/i);
  });

  it('estimates what the writer produces: 1 to 3 lessons, one quiz and one assignment per module', () => {
    expect(estimateCourse(4)).toEqual({ modules: 4, lessonsMin: 4, lessonsMax: 12, quizzes: 4, assignments: 4 });
    expect(estimateCourse(1).modules).toBe(2);
    expect(estimateCourse(99).modules).toBe(10);
    expect(estimateCourse(NaN).modules).toBe(4);
  });

  it('scores a brief and says what is missing', () => {
    expect(briefStrength({ topic: '', audience: '', goal: '' })).toMatchObject({ score: 0, label: 'Needs more detail' });
    const weak = briefStrength({ topic: 'Contracts', audience: 'lawyers', goal: 'learn' });
    expect(weak.score).toBe(0);
    expect(weak.tips).toHaveLength(4);
    const strong = briefStrength({ topic: 'Contract redlining', audience: 'In-house counsel new to CLM', goal: 'Identify and negotiate the ten riskiest clauses in a vendor contract' });
    expect(strong).toMatchObject({ score: 100, label: 'Strong', tips: [] });
    expect(briefStrength({ topic: 'Contract redlining', audience: 'In-house counsel new to CLM', goal: 'short goal' }).label).toBe('Good');
  });

  it('keeps and restores a draft, and drops it when the brief is empty', () => {
    const d = { topic: 'T', audience: 'A', goal: 'G', level: 'Beginner', numModules: 5, duration: '2 weeks', tone: 'x', path: 'outline' as const, source: 'topic' as const, withVideos: false };
    saveDraft(d);
    expect(loadDraft()).toMatchObject({ topic: 'T', numModules: 5, path: 'outline' });
    saveDraft({ ...d, topic: '', audience: '', goal: '' });
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
    localStorage.setItem(DRAFT_KEY, '{not json');
    expect(loadDraft()).toBeNull();
    clearDraft();
  });
});

describe('course wizard screen', () => {
  it('opens an explanation under a field on click and closes it again', () => {
    page();
    const btn = screen.getByRole('button', { name: /about topic/i });
    expect(btn).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(btn);
    expect(btn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('note')).toHaveTextContent(/subject of the course/i);
    fireEvent.click(btn);
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('lists every feature in the guide beside the form, and can hide it', () => {
    page();
    for (const g of GUIDE) expect(screen.getByText(g.title)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /everything this wizard can do/i }));
    expect(screen.queryByText(GUIDE[0].title)).toBeNull();
  });

  it('shows each path with what you get, and swaps the action button when the path changes', () => {
    page();
    expect(screen.getByRole('button', { name: /build the full course/i })).toBeInTheDocument();
    expect(screen.getByText(/what you get with full course in the cloud/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: /outline first/i }));
    expect(screen.getByRole('button', { name: /generate the outline/i })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /build the full course/i })).toBeNull();
    expect(screen.getByText(/what you get with outline first/i)).toBeInTheDocument();
  });

  it('tells the admin what is missing and enables the button once the brief is complete', () => {
    page();
    fireEvent.click(screen.getByRole('radio', { name: /outline first/i }));
    expect(screen.getByText(/to continue, add a topic and a target audience and a goal/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/^topic/i), { target: { value: 'Contract redlining' } });
    fireEvent.change(screen.getByLabelText(/^target audience/i), { target: { value: 'In-house counsel new to CLM' } });
    fireEvent.change(screen.getByLabelText(/^primary goal/i), { target: { value: 'Identify and negotiate the ten riskiest clauses in a vendor contract' } });
    expect(screen.getByRole('button', { name: /generate the outline/i })).toBeEnabled();
    expect(screen.getByRole('progressbar', { name: /brief strength/i })).toHaveAttribute('aria-valuenow', '100');
  });

  it('restores a saved brief and can start fresh', () => {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ topic: 'Saved topic', audience: 'Saved audience', goal: 'Saved goal here', numModules: 6, path: 'outline' }));
    page();
    expect(screen.getByLabelText(/^topic/i)).toHaveValue('Saved topic');
    expect(screen.getByLabelText(/^modules/i)).toHaveValue(6);
    fireEvent.click(screen.getByRole('button', { name: /start fresh/i }));
    expect(screen.getByLabelText(/^topic/i)).toHaveValue('');
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
  });

  it('starts the cloud build and moves to its progress screen', async () => {
    admin.fetch.mockResolvedValue({ id: 'job1' });
    page();
    fireEvent.change(screen.getByLabelText(/^topic/i), { target: { value: 'Contract redlining' } });
    fireEvent.click(screen.getByRole('button', { name: /build the full course/i }));
    await waitFor(() => expect(screen.getByText('build progress')).toBeInTheDocument());
    const [, init] = admin.fetch.mock.calls[0];
    expect(JSON.parse(init.body)).toMatchObject({ type: 'course_from_prompt', payload: { topic: 'Contract redlining', numModules: 4 } });
  });

  const outline = {
    success: true, title: 'Redlining', description: 'd', level: 'Beginner', category: 'Legal',
    modules: [
      { title: 'M1', description: 'd1', lessons: [{ title: 'L1', summary: 's1' }, { title: 'L2', summary: 's2' }],
        quiz: { title: 'Q1', passing_score: 70, questions: [{ question_text: 'q', options: ['a', 'b'], correct_answer: 'a' }] },
        assignment: { prompt_text: 'do it', submission_type: 'text', max_score: 100 } },
      { title: 'M2', description: 'd2', lessons: [{ title: 'L3', summary: 's3' }] },
    ],
  };

  const toOutline = async () => {
    admin.fetch.mockResolvedValueOnce(outline);
    page();
    fireEvent.click(screen.getByRole('radio', { name: /outline first/i }));
    fireEvent.change(screen.getByLabelText(/^topic/i), { target: { value: 'Contract redlining' } });
    fireEvent.change(screen.getByLabelText(/^target audience/i), { target: { value: 'In-house counsel' } });
    fireEvent.change(screen.getByLabelText(/^primary goal/i), { target: { value: 'Identify the riskiest clauses' } });
    fireEvent.click(screen.getByRole('button', { name: /generate the outline/i }));
    await screen.findByLabelText('Course title');
  };

  it('shows totals for the outline and lets modules and lessons be removed and added', async () => {
    await toOutline();
    const total = (k: string) => screen.getByText(k).nextElementSibling!.textContent;
    expect(total('Modules')).toBe('2'); expect(total('Lessons')).toBe('3'); expect(total('Quizzes')).toBe('1'); expect(total('Assignments')).toBe('1');
    fireEvent.click(screen.getByRole('button', { name: /remove lesson 2 of module 1/i }));
    expect(total('Lessons')).toBe('2');
    expect(screen.queryByRole('button', { name: /remove lesson 1 of module 1/i })).toBeNull(); // the last lesson stays
    fireEvent.click(screen.getAllByRole('button', { name: /add a lesson/i })[1]);
    expect(total('Lessons')).toBe('3');
    fireEvent.click(screen.getByRole('button', { name: /remove module 2/i }));
    expect(total('Modules')).toBe('1');
    expect(screen.queryByRole('button', { name: /remove module 1/i })).toBeNull(); // the last module stays
  });

  it('leaves out the quiz and assignment of a module when they are switched off', async () => {
    await toOutline();
    fireEvent.click(screen.getByRole('checkbox', { name: /quiz: q1/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /assignment \(text/i }));
    const total = (k: string) => screen.getByText(k).nextElementSibling!.textContent;
    expect(total('Quizzes')).toBe('0'); expect(total('Assignments')).toBe('0');

    admin.fetch.mockImplementation(async (path: string) => ({ id: `id:${path}` }));
    fireEvent.click(screen.getByRole('button', { name: /create this course/i }));
    await waitFor(() => expect(admin.fetch.mock.calls.some(c => c[0] === '/academy/courses')).toBe(true));
    await waitFor(() => expect(admin.fetch.mock.calls.filter(c => c[0] === '/academy/modules')).toHaveLength(2));
    const paths = admin.fetch.mock.calls.map(c => c[0]);
    expect(paths).not.toContain('/academy/quizzes');
    expect(paths).not.toContain('/academy/assignments');
  });
});
