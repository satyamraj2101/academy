import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const api = vi.hoisted(() => ({ syncCourse: vi.fn() }));
vi.mock('../admin/components/discovery/discoveryApi', async (orig) => ({ ...(await orig<any>()), discoveryApi: api }));
vi.mock('../lib/toast', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { PlanPanel } from '../admin/components/discovery/PlanPanel';
import { OutlineTab } from '../admin/components/discovery/OutlineTab';
import { nextStep } from '../admin/components/discovery/nextStep';
import { emptyDoc, newLesson, newModule, readiness } from '../../functions/api/admin/academy/_discovery';
import { comparePlan, type PlanFacts } from '../../functions/api/admin/academy/_plan';
import { toast } from '../lib/toast';

const lesson = (id: string, title: string, over: Record<string, unknown> = {}) => ({ ...newLesson(title), id, summary: 'Teaches how to read an indemnity clause.', objectives: ['Identify it'], keyPoints: ['a', 'b'], example: 'An example.', ...over });
const doc = () => { const d = emptyDoc(); d.brief = { topic: 'Contract redlining', audience: 'In-house counsel new to CLM', level: 'Beginner', goal: 'Negotiate the riskiest clauses well', duration: '', tone: '' };
  d.modules = [{ ...newModule('Risk'), id: 'mod_a', moduleId: 'M1', lessons: [lesson('les_1', 'Indemnity', { lessonId: 'L1' }), lesson('les_2', 'Liability', { lessonId: 'L2' }), lesson('les_3', 'Planned only')] }]; return d; };
const facts = (): PlanFacts => ({
  course: { id: 'C1', title: 'x', description: '', level: 'Beginner', duration: '' },
  modules: [{ id: 'M1', title: 'Risk clauses', description: '', sort: 1, quizzes: 0, lessons: [
    { id: 'L1', title: 'Indemnity', sort: 1, textChars: 500, review: 'reviewed', hasVideo: true, draft: null, assignments: 0 },
    { id: 'L2', title: 'Liability', sort: 2, textChars: 40, review: 'none', hasVideo: false, draft: null, assignments: 0 },
    { id: 'LX', title: 'Added in the builder', sort: 3, textChars: 0, review: 'none', hasVideo: false, draft: null, assignments: 0 },
  ] }],
});

const panel = (plan = comparePlan(doc(), facts())) => {
  const reload = vi.fn(async () => {}), refresh = vi.fn(async () => {});
  render(<MemoryRouter><PlanPanel id="d1" courseId="C1" plan={plan} loading={false} error="" flush={async () => true} version={() => 3} reload={reload} refresh={refresh} /></MemoryRouter>);
  return { reload, refresh };
};

beforeEach(() => vi.clearAllMocks());

describe('the course against its plan', () => {
  it('shows how far the course is, what is missing, what drifted and what only the course has', () => {
    panel();
    expect(screen.getByText(/1 of 3 lessons are complete \(33%\)/)).toBeTruthy();
    expect(screen.getByText('title differs')).toBeTruthy();                       // the module was renamed in the builder
    expect(screen.getByText(/needs text, review, video/)).toBeTruthy();
    expect(screen.getByText('Not created')).toBeTruthy();                         // the lesson that is only planned
    expect(screen.getByText(/Only in the course, not in the plan \(1\)/)).toBeTruthy();
    expect(screen.getByText(/Lesson "Added in the builder" in Risk clauses/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open the course' }).getAttribute('href')).toBe('/admin/academy/courses/C1');
  });

  it('shows what a sync would do first, and changes nothing until it is confirmed', async () => {
    api.syncCourse.mockResolvedValueOnce({ dryRun: true, direction: 'push', created: { modules: 0, lessons: 1 }, updated: { modules: 1, lessons: 0 }, notes: [] });
    const { reload, refresh } = panel();
    fireEvent.click(screen.getByRole('button', { name: 'Update the course from the plan' }));
    const dlg = await screen.findByRole('dialog', { name: 'Review the changes' });
    expect(dlg.textContent).toMatch(/1 new lesson is created, each with a starter text/);
    expect(dlg.textContent).toMatch(/1 title, description or order change/);
    expect(api.syncCourse).toHaveBeenCalledWith('d1', 3, 'push', true);
    expect(reload).not.toHaveBeenCalled();

    api.syncCourse.mockResolvedValueOnce({ direction: 'push', created: { modules: 0, lessons: 1 }, updated: { modules: 1, lessons: 0 }, notes: [], version: 4 });
    fireEvent.click(screen.getByRole('button', { name: 'Make these changes' }));
    await waitFor(() => expect(api.syncCourse).toHaveBeenLastCalledWith('d1', 3, 'push', false));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(reload).toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('The course now follows the plan');
  });

  it('pulling the course into the plan describes the plan changes', async () => {
    api.syncCourse.mockResolvedValueOnce({ dryRun: true, direction: 'pull', added: { modules: 0, lessons: 1 }, updated: 2, notes: ['"Planned only" no longer exists in the course; it is kept in the plan, unlinked.'] });
    panel();
    fireEvent.click(screen.getByRole('button', { name: 'Update the plan from the course' }));
    const dlg = await screen.findByRole('dialog');
    expect(dlg.textContent).toMatch(/1 lesson that exists only in the course is added to the plan/);
    expect(dlg.textContent).toMatch(/2 title or description follow the course/);
    expect(dlg.textContent).toMatch(/kept in the plan, unlinked/);
  });

  it('says nothing to do when they already match', async () => {
    api.syncCourse.mockResolvedValueOnce({ dryRun: true, direction: 'push', created: { modules: 0, lessons: 0 }, updated: { modules: 0, lessons: 0 }, notes: [] });
    panel();
    fireEvent.click(screen.getByRole('button', { name: 'Update the course from the plan' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Nothing to change: the plan and the course already match'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('the outline shows the course status', () => {
  it('puts a status on each lesson and lets the plan say what it expects', () => {
    const d = doc(), update = vi.fn();
    render(<OutlineTab doc={d} update={update} ready={readiness(d)} resources={[]} draft={null} draftBusy={false} plan={comparePlan(d, facts())} />);
    expect(screen.getAllByLabelText('Course status: complete').length).toBe(1);
    expect(screen.getAllByLabelText(/Course status: Written|Course status: Created/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByLabelText('Open lesson 1.2'));
    expect(screen.getByText(/In the course: created/)).toBeTruthy();
    expect(screen.getByText(/still needs text, review, video/)).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'An assignment' }));
    const next = update.mock.calls[0][0](d);
    expect(next.modules[0].lessons[1].wantAssignment).toBe(true);
  });
});

describe('next step once the course exists', () => {
  const rd = readiness(doc());
  it('leads with what differs, then with what is not finished', () => {
    expect(nextStep(doc(), [], rd, false, { percent: 40, drift: 2, extra: 1, planned: 0 }).title).toBe('Bring the plan and the course in line');
    expect(nextStep(doc(), [], rd, false, { percent: 40, drift: 0, extra: 0, planned: 0 }).title).toBe('40% of the lessons are complete');
    expect(nextStep(doc(), [], rd, false, { percent: 100, drift: 0, extra: 0, planned: 0 }).title).toBe('The course is complete');
    expect(nextStep(doc(), [], rd, true, { percent: 40, drift: 2, extra: 1, planned: 0 }).title).toBe('The outline is being drafted');
  });
});
