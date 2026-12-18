import { describe, it, expect } from 'vitest';
import { emptyDoc, newLesson, newModule } from '../../functions/api/admin/academy/_discovery';
import { orderCheck } from '../../functions/api/admin/academy/_orderCheck';

const lesson = (id: string, title: string, over: Record<string, unknown> = {}) => ({ ...newLesson(title), id, summary: '', ...over });
const doc = (lessons: ReturnType<typeof lesson>[], glossary: { term: string; definition: string }[] = []) => { const d = emptyDoc(); d.modules = [{ ...newModule('M'), id: 'm1', lessons }]; d.glossary = glossary; return d; };

describe('order check (Q14)', () => {
  it('flags a lesson that uses an idea before the lesson that teaches it', () => {
    const issues = orderCheck(doc([
      lesson('a', 'Why contracts matter', { summary: 'We look at renewal and indemnity risk across the lifecycle.' }),
      lesson('b', 'Indemnity', { objectives: ['Explain indemnity'] }),
    ]));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ kind: 'ahead', lessonIds: ['a', 'b'], text: expect.stringContaining('"Why contracts matter" uses "Indemnity"') });
  });
  it('is fine when the idea is taught first, or in the same lesson', () => {
    expect(orderCheck(doc([lesson('b', 'Indemnity', { objectives: ['Explain indemnity'] }), lesson('a', 'Liability caps', { summary: 'Builds on indemnity.' })]))).toEqual([]);
    expect(orderCheck(doc([lesson('a', 'Indemnity', { summary: 'What indemnity means.' })]))).toEqual([]);
  });
  it('uses glossary terms too, taught where a lesson\'s title, goals or key points carry them', () => {
    const issues = orderCheck(doc([
      lesson('a', 'Request and authoring', { example: 'The clause library holds the standard fallback wording.' }),
      lesson('b', 'Negotiation', { keyPoints: ['Use fallback wording when the other side pushes back'] }),
    ], [{ term: 'fallback wording', definition: 'Pre-approved alternative text.' }]));
    expect(issues.map(i => i.kind)).toEqual(['ahead']);
    expect(issues[0].text).toContain('"fallback wording"');
  });
  it('flags lessons that cover almost the same ground', () => {
    const issues = orderCheck(doc([
      lesson('a', 'Redlining a contract', { objectives: ['Mark up changes in a contract draft'] }),
      lesson('b', 'Redlining a contract draft', { objectives: ['Mark up changes in a draft contract'] }),
      lesson('c', 'Renewals', { objectives: ['Track renewal dates'] }),
    ]));
    expect(issues).toHaveLength(1); expect(issues[0]).toMatchObject({ kind: 'overlap', lessonIds: ['a', 'b'] });
  });
  it('a plan with nothing to compare gives no issues', () => { expect(orderCheck(emptyDoc())).toEqual([]); });
});
