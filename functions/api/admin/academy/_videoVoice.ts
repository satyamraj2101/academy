// X1, X2: a course's voice. One narrator voice and one visual style for every video of a course, locked when the first script is approved
// for a video, so videos made weeks apart still match; and the course's pronunciation list, which tells the voice how to say vendor names
// and CLM terms. The list changes only what the voice says: captions and the screen keep the written word. Studio only (the video engine).

export const VOICES = [{ id: 'soomy', label: 'Soomy (the studio narrator)' }] as const;
export const STYLES = [{ id: 'classroom', label: 'Starship classroom' }] as const;
export const DEFAULT_VOICE = 'soomy';
export const DEFAULT_STYLE = 'classroom';
export const MAX_ENTRIES = 150;
export const MAX_WRITTEN = 60;
export const MAX_SAY = 120;

export interface Pronunciation { written: string; say: string }
export interface CourseVoice { pronunciations: Pronunciation[]; voice: string | null; style: string | null; lockedAt: string | null; lockedBy: string | null; lockedDraft: string | null; updatedAt: string | null }

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim() : '').slice(0, max + 1);

/** The list as a person sent it, checked. Each entry needs a written form and a spoken form; a written form appears once. */
export function cleanPronunciations(v: unknown): { ok: true; list: Pronunciation[] } | { ok: false; error: string } {
  if (!Array.isArray(v)) return { ok: false, error: 'pronunciations must be a list' };
  if (v.length > MAX_ENTRIES) return { ok: false, error: `A course can have up to ${MAX_ENTRIES} pronunciations` };
  const list: Pronunciation[] = [], seen = new Set<string>();
  for (const [i, e] of v.entries()) {
    const written = clean((e as any)?.written, MAX_WRITTEN), say = clean((e as any)?.say, MAX_SAY);
    if (!written && !say) continue;                                   // an empty row left in the editor
    if (!written || !say) return { ok: false, error: `Row ${i + 1} needs both the written word and how to say it` };
    if (written.length > MAX_WRITTEN) return { ok: false, error: `Row ${i + 1}: the written word can be up to ${MAX_WRITTEN} characters` };
    if (say.length > MAX_SAY) return { ok: false, error: `Row ${i + 1}: how to say it can be up to ${MAX_SAY} characters` };
    if (!/[\p{L}\p{N}]/u.test(written) || !/\p{L}/u.test(say)) return { ok: false, error: `Row ${i + 1} needs letters in both columns` };
    if (/[<>{}]/.test(say)) return { ok: false, error: `Row ${i + 1}: how to say it can't contain < > { or }` };
    if (seen.has(written)) return { ok: false, error: `"${written}" is in the list twice` };
    seen.add(written);
    list.push({ written, say });
  }
  return { ok: true, list };
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** What the voice says for a line: each written form, as a whole word and in the same case, swapped for its spoken form. Longest first,
 *  so "Icertis Contract Intelligence" wins over "Icertis". The runner does the same (oracle-runner/src/stage/pronounce.mjs). */
export function applyPronunciations(text: string, list: Pronunciation[]): string {
  let t = String(text ?? '');
  if (!list?.length) return t;
  const sorted = [...list].sort((a, b) => b.written.length - a.written.length);
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${sorted.map(e => esc(e.written)).join('|')})(?![\\p{L}\\p{N}])`, 'gu');
  const say = new Map(sorted.map(e => [e.written, e.say]));
  return t.replace(re, m => say.get(m) ?? m);
}

const J = (s: unknown) => { try { return typeof s === 'string' ? JSON.parse(s) : null; } catch { return null; } };

/** The course's voice record, or the defaults when none is saved. */
export async function getCourseVoice(db: D1Database, courseId: string): Promise<CourseVoice> {
  // Until migration 0060 is applied the table is missing: the defaults are used, so a deploy that runs ahead of its migration still renders videos
  const r = await db.prepare('SELECT pronunciations, voice, style, locked_at, locked_by, locked_draft, updated_at FROM academy_course_voice WHERE course_id = ?').bind(courseId).first()
    .catch((e: any) => { if (/no such table/i.test(String(e?.message))) return null; throw e; }) as any;
  const list = J(r?.pronunciations);
  return {
    pronunciations: Array.isArray(list) ? list.filter((e: any) => typeof e?.written === 'string' && typeof e?.say === 'string') : [],
    voice: r?.voice ?? null, style: r?.style ?? null,
    lockedAt: r?.locked_at ?? null, lockedBy: r?.locked_by ?? null, lockedDraft: r?.locked_draft ?? null, updatedAt: r?.updated_at ?? null,
  };
}

/** What the video engine is given with a script: the voice and style to use and the words to say differently. */
export const forRunner = (v: CourseVoice) => ({ voice: v.voice || DEFAULT_VOICE, style: v.style || DEFAULT_STYLE, pronunciations: v.pronunciations });

/** X2: the first approved script of a course fixes its voice and style. Later calls change nothing. */
export async function lockIfFirst(db: D1Database, courseId: string, draftId: string, by: string): Promise<boolean> {
  const now = new Date().toISOString();
  try {
    await db.prepare('INSERT OR IGNORE INTO academy_course_voice (course_id, updated_at) VALUES (?, ?)').bind(courseId, now).run();
    const r = await db.prepare('UPDATE academy_course_voice SET voice = COALESCE(voice, ?), style = COALESCE(style, ?), locked_at = ?, locked_by = ?, locked_draft = ?, updated_at = ? WHERE course_id = ? AND locked_at IS NULL')
      .bind(DEFAULT_VOICE, DEFAULT_STYLE, now, by, draftId, now, courseId).run();
    return (r.meta?.changes ?? 0) > 0;
  } catch (e: any) {
    if (/no such table/i.test(String(e?.message))) return false;     // migration 0060 not applied yet: approving still works
    throw e;
  }
}

export const isVoice = (v: unknown) => VOICES.some(x => x.id === v);
export const isStyle = (v: unknown) => STYLES.some(x => x.id === v);
