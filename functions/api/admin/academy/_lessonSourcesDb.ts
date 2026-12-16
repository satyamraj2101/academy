// Reads lesson sources, vendor versions and the pictures each lesson shows, for lesson-sources.ts and the publish check.
import { picturesOf, type SourceLesson, type SourceRecord, type VendorVersion } from './_lessonSources';

const all = async (db: D1Database, sql: string, ...args: unknown[]) => (((await db.prepare(sql).bind(...args).all()).results) || []) as any[];

export const toRecord = (r: any): SourceRecord => ({
  id: r.id, lessonId: r.lesson_id, kind: r.kind, ref: r.ref || '', title: r.title || '', origin: r.origin || '', permission: r.permission || 'unknown',
  vendor: r.vendor || '', screenVersion: r.screen_version || '', refreshBy: r.refresh_by || null, note: r.note || '', checkedBy: r.checked_by || null, checkedAt: r.checked_at || null,
});

export async function vendorVersions(db: D1Database): Promise<VendorVersion[]> {
  return (await all(db, 'SELECT vendor, name, current_version FROM academy_vendor_versions ORDER BY name')).map(r => ({ vendor: r.vendor, name: r.name, currentVersion: r.current_version }));
}

export async function courseSourceFacts(db: D1Database, courseId: string): Promise<{ lessons: SourceLesson[]; records: SourceRecord[]; vendors: VendorVersion[] }> {
  const lessons = await all(db, 'SELECT l.id, l.title FROM academy_lessons l JOIN academy_modules m ON m.id = l.module_id WHERE m.course_id = ? ORDER BY m.sort_order, l.sort_order, l.id', courseId);
  const blocks = await all(db, "SELECT s.lesson_id, s.section_type, s.content FROM academy_lesson_sections s JOIN academy_lessons l ON l.id = s.lesson_id JOIN academy_modules m ON m.id = l.module_id WHERE m.course_id = ? AND s.section_type IN ('image', 'markdown', 'text')", courseId);
  return {
    lessons: lessons.map(l => ({ id: l.id, title: l.title || '', pictures: picturesOf(blocks.filter(b => b.lesson_id === l.id)) })),
    records: (await all(db, 'SELECT * FROM academy_lesson_sources WHERE course_id = ? ORDER BY created_at', courseId)).map(toRecord),
    vendors: await vendorVersions(db),
  };
}
