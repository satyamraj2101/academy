import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import { gradeExercise, validateExercise, type Exercise, type Grade } from '../../functions/api/academy/_exercises';
import { OrderExercise } from '../components/exercises/OrderExercise';
import { RedFlagExercise } from '../components/exercises/RedFlagExercise';
import { MatchExercise } from '../components/exercises/MatchExercise';
import { LeakCalculator } from '../components/exercises/LeakCalculator';

afterEach(cleanup);

const base = { v: 1, exerciseId: 'ex-1', title: 'T', prompt: 'P', explanation: 'Because it matters.', required: false };
const make = (raw: Record<string, unknown>): any => { const v = validateExercise({ ...base, ...raw }); if (!v.ok) throw new Error(v.errors.join(';')); return v.exercise; };
// The component formats numbers for the reader's own locale (1,26,000 in en-IN), so the test does the same.
const n = (x: number) => x.toLocaleString(undefined, { maximumFractionDigits: 0 });
const checker = (ex: Exercise) => vi.fn((answer: unknown): Grade | null => { const g = gradeExercise(ex, answer); return g.ok ? g.grade : null; });

describe('RedFlagExercise', () => {
  const ex = make({ kind: 'redflag', source: 'Fees change {{!at any time|no notice}} for a {{fixed year|clear term}}.' });
  it('needs the risky phrase flagged and nothing else, then explains', () => {
    const check = checker(ex);
    render(<RedFlagExercise ex={ex} saved={null} check={check} />);
    fireEvent.click(screen.getByRole('button', { name: 'fixed year' }));
    fireEvent.click(screen.getByRole('button', { name: 'Check my flags' }));
    expect(screen.getByRole('status').textContent).toMatch(/0 problems found.*1 still hidden.*1 flag on fair wording/);
    expect(screen.queryByText(/no notice/)).toBeNull(); // answers stay hidden until the learner gets it

    fireEvent.click(screen.getByRole('button', { name: 'fixed year' })); // take the wrong flag off
    fireEvent.click(screen.getByRole('button', { name: 'at any time' }));
    fireEvent.click(screen.getByRole('button', { name: 'Check my flags' }));
    expect(screen.getByRole('status').textContent).toMatch(/found every problem/);
    expect(screen.getByText(/no notice/)).toBeTruthy();
    expect(screen.getByText('Because it matters.')).toBeTruthy();
    expect(check).toHaveBeenCalledTimes(2);
  });
  it('toggles aria-pressed and restores a saved answer', () => {
    render(<RedFlagExercise ex={ex} saved={['c1']} check={checker(ex)} />);
    expect(screen.getByRole('button', { name: 'at any time' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'fixed year' }).getAttribute('aria-pressed')).toBe('false');
  });
});

describe('MatchExercise', () => {
  const ex = make({ kind: 'match', pairs: [{ id: 'p1', situation: 'Share secrets first', answer: 'NDA', why: 'It protects what you share.' }, { id: 'p2', situation: 'Umbrella terms', answer: 'MSA' }], distractors: ['SOW'] });
  it('marks right and wrong matches and shows the reason only for right ones', () => {
    render(<MatchExercise ex={ex} saved={null} check={checker(ex)} />);
    const check = screen.getByRole('button', { name: 'Check matches' });
    expect((check as HTMLButtonElement).disabled).toBe(true);
    const groups = screen.getAllByRole('radiogroup');
    const pick = (g: HTMLElement, name: string) => fireEvent.click(Array.from(g.querySelectorAll('input')).find(i => i.value === name)!);
    pick(groups[0], 'NDA'); pick(groups[1], 'SOW');
    fireEvent.click(check);
    expect(screen.getByText('It protects what you share.')).toBeTruthy();
    expect(screen.getByText(/Not quite/)).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/1 of 2 are right/);
    pick(groups[1], 'MSA');
    fireEvent.click(screen.getByRole('button', { name: 'Check matches' }));
    expect(screen.getByRole('status').textContent).toMatch(/Every match is right/);
  });
});

describe('OrderExercise', () => {
  const ex = make({ kind: 'order', items: [{ id: 'a', text: 'Request', why: 'Everything starts here.' }, { id: 'b', text: 'Draft' }, { id: 'c', text: 'Approve' }] });
  const texts = () => screen.getAllByRole('listitem').map(li => li.textContent!.replace(/\d+|Reorder.*?arrow keys\./g, '').trim());

  it('starts shuffled, moves a step with the buttons, and passes once the order is right', () => {
    const check = checker(ex);
    render(<OrderExercise ex={ex} saved={null} check={check} />);
    expect(texts()).not.toEqual(['Request', 'Draft', 'Approve']);
    // bubble each step into place using the visible buttons
    for (const [n, want] of ['Request', 'Draft', 'Approve'].entries()) {
      for (let guard = 0; guard < 4; guard++) {
        const at = screen.getAllByRole('listitem').findIndex(li => li.textContent!.includes(want));
        if (at <= n) break;
        fireEvent.click(screen.getByRole('button', { name: `Move up: ${want}` }));
      }
    }
    fireEvent.click(screen.getByRole('button', { name: 'Check order' }));
    expect(screen.getByRole('status').textContent).toMatch(/right order/);
    expect(screen.getByText(/Everything starts here/)).toBeTruthy();
    expect(check).toHaveBeenCalledWith(['a', 'b', 'c']);
  });
  it('reorders with the arrow keys on the grip and reports a partly right order', () => {
    render(<OrderExercise ex={ex} saved={['b', 'a', 'c']} check={checker(ex)} />);
    fireEvent.keyDown(screen.getByRole('button', { name: /Reorder: Request/ }), { key: 'ArrowUp' });
    expect(texts()[0]).toMatch(/^Request/);
    fireEvent.click(screen.getByRole('button', { name: 'Check order' }));
    expect(screen.getByRole('status').textContent).toMatch(/right order/);
  });
  it('offers to show the order only after a wrong check', () => {
    render(<OrderExercise ex={ex} saved={['c', 'b', 'a']} check={checker(ex)} />);
    expect(screen.queryByRole('button', { name: 'Show me the order' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Check order' }));
    expect(screen.getByRole('status').textContent).toMatch(/1 of 3 steps/);
    fireEvent.click(screen.getByRole('button', { name: 'Show me the order' }));
    expect(texts()).toEqual(['Request', 'Draft', 'Approve']);
  });
  it('ignores a saved answer that no longer fits the steps', () => {
    render(<OrderExercise ex={ex} saved={['a', 'zzz']} check={checker(ex)} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });
});

describe('LeakCalculator', () => {
  it('renewal: reacts to the numbers and records only when asked', () => {
    const ex = make({ kind: 'leak', setup: { mode: 'renewal', annualValue: 120000, termMonths: 12, noticeDays: 90, upliftPct: 5, daysToRenewal: 120 } });
    const check = checker(ex);
    render(<LeakCalculator ex={ex} saved={null} check={check} />);
    expect(screen.getByText(/days away/).textContent).toMatch(/30 days away/);
    expect(screen.getByText(n(126000))).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Days until the renewal date'), { target: { value: '60' } });
    expect(screen.getByText(/30 days ago/)).toBeTruthy();
    expect(check).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'I have tried it' }));
    expect(check).toHaveBeenCalledWith({ calculated: true });
    expect(screen.getByText('Because it matters.')).toBeTruthy();
  });
  it('discount: shows the gap, then the value once the threshold is reached', () => {
    const ex = make({ kind: 'leak', setup: { mode: 'discount', threshold: 100000, discountPct: 5, spend: 80000 } });
    render(<LeakCalculator ex={ex} saved={null} check={checker(ex)} />);
    expect(screen.getByText(new RegExp(`${n(20000)} more spend`))).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Spend so far'), { target: { value: '120000' } });
    expect(screen.getByText(n(6000))).toBeTruthy();
  });
});
