// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { freshDb } from './helpers/sqliteDb';

const ctx = vi.hoisted(() => ({ admin: null as any, db: null as any }));
vi.mock('../../functions/api/admin/middleware', async (orig) => ({ ...(await orig<any>()), verifyAdminRequest: async () => ({ context: { admin: ctx.admin, db: ctx.db } }), hasPermission: () => true, logAdminAction: async () => {} }));
import { onRequestGet, onRequestPost } from '../../functions/api/admin/academy/lesson-sources';

let h: ReturnType<typeof freshDb>;
beforeEach(() => {
  h = freshDb(); ctx.db = h.db; ctx.admin = { role: 'admin', email: 'aditya@x.com', permissions: ['academy'] };
  h.sqlite.exec(`INSERT INTO academy_courses (id, title, description, level, duration, category, created_at, updated_at) VALUES ('C1', 'Risk', 'd', 'Beginner', '1w', 'CLM', 'n', 'n');
    INSERT INTO academy_modules (id, course_id, title, sort_order) VALUES ('M1', 'C1', 'Risk', 1);
    INSERT INTO academy_lessons (id, module_id, title, content_type, sort_order) VALUES ('L1', 'M1', 'Envelopes', 'blocks', 1);
    INSERT INTO academy_lesson_sections (id, lesson_id, section_type, content, sort_order, is_mandatory, created_at) VALUES ('s1', 'L1', 'image', '/api/assets/send.png', 1, 1, 'n');`);
});
const get = async (qs: string) => { const r = await onRequestGet({ request: new Request(`https://x.test/api?${qs}`), env: {}, params: {}, waitUntil: () => {} } as any); return { status: r.status, body: await r.json() as any }; };
const post = async (body: any) => { const r = await onRequestPost({ request: new Request('https://x.test/api', { method: 'POST', body: JSON.stringify(body) }), env: {}, params: {}, waitUntil: () => {} } as any); return { status: r.status, body: await r.json() as any }; };

describe('lesson sources endpoint', () => {
  it('records a screenshot, flags its old version, and needs a new check after a change', async () => {
    expect((await get('lessonId=L1')).body.state.unrecorded).toEqual(['/api/assets/send.png']);
    expect((await post({ action: 'vendor', name: 'DocuSign', currentVersion: '2026 R2' })).body.vendors).toEqual([{ vendor: 'docusign', name: 'DocuSign', currentVersion: '2026 R2' }]);
    expect((await post({ action: 'save', lessonId: 'L1', record: { kind: 'screenshot', ref: '/api/assets/send.png', title: 'Send screen', vendor: 'DocuSign', screenVersion: '2026 R1', permission: 'permitted' } })).status).toBe(200);
    let l = (await get('lessonId=L1')).body;
    expect(l.state).toMatchObject({ unrecorded: [], unchecked: 1, outdated: 1 });
    const id = l.records[0].id;
    expect((await post({ action: 'check', id })).body.record.checkedBy).toBe('aditya@x.com');
    await post({ action: 'save', lessonId: 'L1', id, record: { ...l.records[0], note: 'fine' } });
    expect((await get('lessonId=L1')).body.records[0].checkedBy).toBe('aditya@x.com');
    await post({ action: 'save', lessonId: 'L1', id, record: { ...l.records[0], screenVersion: '2026 R2' } });
    l = (await get('lessonId=L1')).body;
    expect(l.records[0].checkedAt).toBeNull();
    expect(l.state).toMatchObject({ unchecked: 1, outdated: 0 });
    const c = (await get('courseId=C1')).body;
    expect(c.findings.map((f: any) => f.id)).toEqual(['sources-unchecked', 'sources-none']);
  });
  it('explains a bad record, and refuses checks on plain sources', async () => {
    const r = await post({ action: 'save', lessonId: 'L1', record: { kind: 'logo', title: 'Logo' } });
    expect(r.status).toBe(400);
    expect(r.body.error).toBe('Pick the picture in the lesson this record is about.');
    await post({ action: 'save', lessonId: 'L1', record: { kind: 'source', title: 'Admin guide', origin: 'https://example.com/guide' } });
    const id = (await get('lessonId=L1')).body.records[0].id;
    expect((await post({ action: 'check', id })).status).toBe(400);
    expect((await post({ action: 'delete', id })).status).toBe(200);
    expect((await get('lessonId=L1')).body.records).toEqual([]);
  });
});
