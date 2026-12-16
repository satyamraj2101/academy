// A real SQLite database built from every migration, shaped like D1, for tests that need the whole course schema.
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';

export function d1(sqlite: DatabaseSync) {
  const stmt = (sql: string, args: any[] = []) => ({
    bind: (...a: any[]) => stmt(sql, a),
    first: async () => (sqlite.prepare(sql).get(...args) as any) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...args) as any[] }),
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } }),
  });
  return { prepare: (sql: string) => stmt(sql), batch: async (list: any[]) => { const out = []; for (const s of list) out.push(await s.run()); return out; } } as unknown as D1Database;
}

/** An empty database with the full schema: the seeded sample courses are removed. */
export function freshDb() {
  const sqlite = new DatabaseSync(':memory:');
  for (const f of readdirSync('migrations').sort()) sqlite.exec(readFileSync(`migrations/${f}`, 'utf8'));
  for (const t of ['academy_enrollments', 'academy_quiz_questions', 'academy_quizzes', 'academy_lesson_sections', 'academy_lessons', 'academy_modules', 'academy_course_prerequisites', 'academy_courses']) { try { sqlite.exec(`DELETE FROM ${t}`); } catch { /* not there */ } }
  return { sqlite, db: d1(sqlite) };
}
