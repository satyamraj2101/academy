import { describe, it, expect } from 'vitest';
import { cleanOptions, targetShape, LIMITS } from '../../functions/api/admin/academy/_discoveryDraft';
// @ts-ignore the worker's copy is plain JavaScript
import * as worker from '../../oracle-runner/src/discovery/shape.mjs';

const cases: any[] = [
  {}, null, { modules: 5, lessonsPerModule: 4, lessonMinutes: 10 }, { totalHours: 4, lessonMinutes: 8 }, { totalHours: 4, lessonMinutes: 8, modules: 4 },
  { totalHours: 4, lessonMinutes: 8, lessonsPerModule: 4 }, { depth: 'deep' }, { depth: 'overview' }, { modules: 12, lessonsPerModule: 15 }, { modules: 3 }, { lessonsPerModule: 6 },
  { totalHours: 100, lessonMinutes: 3 }, { modules: 99, lessonsPerModule: -2, depth: 'x', approach: 'cases', mode: 'append', guidance: '  a   b ', resourceIds: ['a', 'b c'] },
];

describe('the size of a drafted outline is worked out the same way on the screen and in the worker', () => {
  it('cleans options identically', () => { for (const c of cases) expect(cleanOptions(c), JSON.stringify(c)).toEqual(worker.cleanOptions(c)); });
  it('works out the same shape, with and without analysed material', () => {
    for (const c of cases) for (const topics of [0, 7, 25, 90]) expect(targetShape(c, topics), `${JSON.stringify(c)} / ${topics}`).toEqual(worker.targetShape(c, topics));
  });
  it('never exceeds the limits', () => {
    for (const c of cases) { const s = targetShape(c, 90); expect(s.modules).toBeLessThanOrEqual(LIMITS.modules); expect(s.lessons).toBeLessThanOrEqual(LIMITS.lessons); expect(s.lessonsPerModule).toBeLessThanOrEqual(LIMITS.lessonsPerModule); }
  });
});
