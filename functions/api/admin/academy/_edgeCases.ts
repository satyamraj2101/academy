// Edge cases that must not lose or hide work: a source document that cannot be read (E7), a lesson deleted after its video exists (E4), a course copied (E10).
// Pure functions first; the two database helpers are the one place each rule is applied.

export interface SourceFile { id: string; name: string; kind: 'file' | 'link' | 'text'; size?: number; mime?: string; chars: number; extracted?: string }
export interface SourceProblem { id: string; name: string; why: string; fix: string; leftOut: boolean }

export const MAX_SOURCE_FILE = 15 * 1024 * 1024;

/** E7: which documents the planning cannot really use, said before it uses them, with the one thing to do about each. */
export function sourceProblems(files: SourceFile[]): SourceProblem[] {
  const out: SourceProblem[] = [];
  for (const f of files) {
    const add = (why: string, fix: string, leftOut = true) => out.push({ id: f.id, name: f.name, why, fix, leftOut });
    if (f.kind === 'file') {
      if ((f.size || 0) > MAX_SOURCE_FILE) add(`It is larger than ${Math.round(MAX_SOURCE_FILE / 1048576)} MB.`, 'Split it into smaller files, or paste the parts that matter as text.');
      else if (f.extracted === 'failed') add('No text could be taken out of it.', 'Open it and paste the text, or upload a Word, Markdown or text version.');
      else if (f.extracted === 'none' || (/pdf/i.test(f.mime || f.name) && f.chars < 200)) add('Almost no text came out of it. It is probably a scan or a picture.', 'Upload a version with real text, or paste the text.');
      else if (f.chars < 100) add('It has almost no text.', 'Check it is the right file, or paste the text.', false);
    } else if (f.kind === 'link' && f.chars < 100) {
      add('A link only points to a page. The AI cannot open it.', 'Paste the text of the page as the summary.');
    } else if (f.kind === 'text' && f.chars < 50) {
      add('It is almost empty.', 'Add the text, or remove it.', false);
    }
  }
  return out;
}

/**
 * E4: a lesson is deleted after its video exists. The video block goes with the lesson, so nothing is left live with no lesson (N9), but the scripts are kept
 * (so the video can be rebuilt, F8) and marked as belonging to a deleted lesson. The video file itself is never removed here.
 */
export async function archiveLessonVideos(db: D1Database, lessonId: string, by: string): Promise<number> {
  const now = new Date().toISOString();
  const r = await db.prepare("UPDATE academy_video_drafts SET status = 'superseded', note = TRIM(COALESCE(note, '') || ' [The lesson was deleted by ' || ? || ' on ' || ? || '. The script is kept.]'), updated_at = ? WHERE lesson_id = ? AND status IN ('published', 'review', 'approved', 'failed', 'rejected')")
    .bind(by, now.slice(0, 10), now, lessonId).run();
  return r.meta?.changes || 0;
}

/** E10: what a copied course starts with. The copy keeps the course rules (they describe how the course is written) and starts clean on everything about its past. */
export const COPY_POLICY = { keeps: ['content', 'course rules'], startsClean: ['plan history', 'rejections', 'asset pack approvals', 'publish versions', 'review history'] } as const;
export async function copyCourseRules(db: D1Database, fromCourseId: string, toCourseId: string, by: string): Promise<number> {
  const { results } = await db.prepare("SELECT text, tag FROM academy_course_rules WHERE course_id = ? AND status = 'active'").bind(fromCourseId).all();
  const rows = (results || []) as any[];
  const now = new Date().toISOString();
  for (const r of rows) await db.prepare("INSERT INTO academy_course_rules (id, course_id, text, tag, source, status, created_by, created_at) VALUES (?, ?, ?, ?, 'creator', 'active', ?, ?)").bind(crypto.randomUUID(), toCourseId, r.text, r.tag || '', by, now).run();
  return rows.length;
}
