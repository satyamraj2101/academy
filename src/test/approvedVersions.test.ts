// @vitest-environment node
// X8: the version that was the approved (reviewed) text is never pruned from a lesson's history, however many saves follow.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { freshDb } from './helpers/sqliteDb';
import { replaceSections, isApproved, MAX_VERSIONS } from '../../functions/api/admin/academy/_lessonVersions';

let h: ReturnType<typeof freshDb>;
let clock = Date.parse('2026-12-01T00:00:00Z');
const tick = () => { clock += 1000; vi.setSystemTime(clock); };
const text = (t: string) => [{ section_type: 'markdown', content: t, is_mandatory: 1 }];
const versions = () => h.sqlite.prepare("SELECT sections_json, approved_by, approved_at FROM academy_lesson_versions WHERE lesson_id = 'L1' ORDER BY created_at").all() as any[];

beforeEach(() => {
  vi.useFakeTimers(); tick();
  h = freshDb();
  h.sqlite.exec(`INSERT INTO academy_courses (id, title, description, level, duration, category, created_at, updated_at) VALUES ('C1', 'Course', 'd', 'Beginner', '1w', 'CLM', 'n', 'n');
    INSERT INTO academy_modules (id, course_id, title, sort_order) VALUES ('M1', 'C1', 'Risk', 1);
    INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order) VALUES ('L1', 'M1', 'Indemnity', 'blocks', 1);`);
});
afterEach(() => vi.useRealTimers());

describe('approved lesson versions (X8)', () => {
  it('keeps the approved text for good while older unapproved saves are pruned', async () => {
    await replaceSections(h.db, 'L1', text('draft 0'), 'a@x.com', 'save'); tick();
    await replaceSections(h.db, 'L1', text('the approved text'), 'a@x.com', 'save'); tick();
    h.sqlite.prepare("INSERT INTO academy_lesson_reviews (lesson_id, reviewed_by, reviewed_at, note) VALUES ('L1', 'satyam@x.com', ?, NULL)").run(new Date(clock).toISOString()); tick();
    for (let i = 1; i <= MAX_VERSIONS + 5; i++) { await replaceSections(h.db, 'L1', text(`edit ${i}`), 'a@x.com', 'save'); tick(); }
    const all = versions();
    const approved = all.filter(v => v.approved_at);
    expect(approved).toHaveLength(1);
    expect(JSON.parse(approved[0].sections_json)[0].content).toBe('the approved text');
    expect(approved[0].approved_by).toBe('satyam@x.com');
    expect(all.filter(v => !v.approved_at)).toHaveLength(MAX_VERSIONS);
    expect(all.some(v => JSON.parse(v.sections_json)[0].content === 'draft 0')).toBe(false);
  });

  it('does not mark text that changed after its review', async () => {
    await replaceSections(h.db, 'L1', text('reviewed'), 'a@x.com', 'save'); tick();
    h.sqlite.prepare("INSERT INTO academy_lesson_reviews (lesson_id, reviewed_by, reviewed_at, note) VALUES ('L1', 'satyam@x.com', ?, NULL)").run(new Date(clock).toISOString()); tick();
    await replaceSections(h.db, 'L1', text('changed after the review'), 'a@x.com', 'save'); tick();
    await replaceSections(h.db, 'L1', text('changed again'), 'a@x.com', 'save'); tick();
    const all = versions();
    expect(all.map(v => [JSON.parse(v.sections_json)[0].content, !!v.approved_at])).toEqual([['reviewed', true], ['changed after the review', false]]);
  });

  it('a video block does not count as a text change', () => {
    expect(isApproved({ reviewed_at: '2026-12-02' }, [{ section_type: 'markdown', created_at: '2026-12-01' }, { section_type: 'interactive_video', created_at: '2026-12-05' }])).toBe(true);
    expect(isApproved({ reviewed_at: '2026-12-02' }, [{ section_type: 'markdown', created_at: '2026-12-03' }])).toBe(false);
    expect(isApproved(null, [])).toBe(false);
  });
});
