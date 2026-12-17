// /lesson-record sends the engine the parts of the plan it turns into the course's own rules (oracle-runner/src/stage/course-rules.mjs).
import { describe, it, expect, vi } from 'vitest';

const state = vi.hoisted(() => ({ db: null as any }));
vi.mock('../../functions/api/admin/middleware', () => ({
  verifyAdminRequest: async () => ({ context: { admin: { email: 'w@x.y', role: 'service' }, db: state.db } }),
  hasPermission: () => true, logAdminAction: async () => {}, corsOptionsResponse: () => new Response(),
  corsResponse: (b: unknown, status = 200) => new Response(JSON.stringify(b), { status }),
  errorResponse: (error: string, status: number) => new Response(JSON.stringify({ error }), { status }),
}));
vi.mock('../../functions/api/admin/academy/_memoryDb', () => ({ memoryForLesson: async () => ({ text: '' }) }));
import { onRequestGet, planForRules } from '../../functions/api/admin/academy/lesson-record';
import { cleanDoc, emptyDoc, newLesson, newModule } from '../../functions/api/admin/academy/_discovery';

const doc = () => {
  const d = emptyDoc();
  d.brief = { ...d.brief, topic: 'CLM', duration: 'Lessons run 8 to 12 minutes.', tone: 'No exclamation marks.' };
  d.requirements.avoid = ['Exclamation marks.']; d.requirements.facts = ['A contract is a promise.'];
  d.glossary = [{ term: 'Party', definition: 'A side of a contract.' }];
  d.modules = [0, 1].map(mi => ({ ...newModule(`M${mi + 1}`), id: `m${mi}`, lessons: [0, 1].map(li => ({ ...newLesson(`L${mi + 1}.${li + 1}`), id: `x${mi}${li}`, lessonId: `real-${mi}${li}`, notes: `New terms: term ${mi}${li}.` })) }));
  return cleanDoc(JSON.parse(JSON.stringify(d))).doc;
};

describe('the plan the engine reads its rules from', () => {
  it('has the brief, the requirements, the glossary and every lesson in order, with its notes', () => {
    const p = planForRules(doc());
    expect(p.brief.duration).toBe('Lessons run 8 to 12 minutes.');
    expect(p.requirements.avoid).toEqual(['Exclamation marks.']); expect(p.requirements.facts).toEqual(['A contract is a promise.']);
    expect(p.glossary).toEqual([{ term: 'Party', definition: 'A side of a contract.' }]);
    expect(p.lessons.map(l => [l.id, l.moduleNo, l.no, l.n])).toEqual([['real-00', 1, 1, 1], ['real-01', 1, 2, 2], ['real-10', 2, 1, 3], ['real-11', 2, 2, 4]]);
    expect(p.lessons[2].notes).toBe('New terms: term 10.');
  });
  it('is sent with the lesson record, and also when the lesson is not in the plan', async () => {
    const row = { id: 'd1', version: 3, doc: JSON.stringify(doc()) };
    state.db = { prepare: () => ({ bind: () => ({ first: async () => row }) }) };
    const get = async (lessonId: string) => (await onRequestGet({ request: new Request(`http://x/lesson-record?courseId=c1&lessonId=${lessonId}`), env: {} } as any)).json() as Promise<any>;
    const a = await get('real-10');
    expect(a.record.title).toBe('L2.1'); expect(a.plan.lessons).toHaveLength(4); expect(a.plan.requirements.avoid).toEqual(['Exclamation marks.']);
    const b = await get('some-other-lesson');
    expect(b.record).toBeNull(); expect(b.plan.lessons).toHaveLength(4);
  });
  it('keeps the course world an admin edits as fields, cleaned, and sends it to the engine', () => {
    const d = cleanDoc({ world: { companies: [{ name: ' Orchard Mills ', about: 'flour maker' }, { name: '' }], people: [{ name: 'Tess Hall', role: 'planner' }], asker: { name: 'Priya', role: 'buyer', how: 'asks', look: 'nope' }, running: [{ fromModule: 5, toModule: 7, text: 'Orchard sells to a bakery.' }, { fromModule: 7, toModule: 5, text: 'bad range' }], blocklist: ['Contoso', ''] } }).doc;
    expect(d.world).toEqual({ companies: [{ name: 'Orchard Mills', about: 'flour maker' }], people: [{ name: 'Tess Hall', role: 'planner', appears: '' }], asker: { name: 'Priya', role: 'buyer', how: 'asks', look: 'lily' }, running: [{ fromModule: 5, toModule: 7, text: 'Orchard sells to a bakery.' }], blocklist: ['Contoso'] });
    expect(planForRules(d).world).toEqual(d.world);
    expect(planForRules(doc()).world).toBeUndefined();
  });
});
