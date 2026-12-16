// Q15, Q16, X6: where a lesson's material came from. Every lesson names its sources, every picture has a record of its origin and whether it may be used,
// vendor screenshots and logos are checked by a person before publish, and a screenshot of an old vendor screen version (or past its refresh date) is flagged.
// Pure functions; lesson-sources.ts and publish.ts collect the facts.

import type { Finding } from './_publishCheck';

export const KINDS = ['source', 'screenshot', 'logo', 'import'] as const;
export type SourceKind = typeof KINDS[number];
export const PERMISSIONS = ['own', 'permitted', 'public', 'unknown', 'not_allowed'] as const;
export type Permission = typeof PERMISSIONS[number];
export const PERMISSION_NAMES: Record<Permission, string> = { own: 'Ours', permitted: 'Permission given', public: 'Public, free to use', unknown: 'Not known yet', not_allowed: 'May not be used' };

export interface SourceRecord {
  id: string; lessonId: string; kind: SourceKind; ref: string; title: string; origin: string; permission: Permission;
  vendor: string; screenVersion: string; refreshBy: string | null; note: string; checkedBy: string | null; checkedAt: string | null;
}
export interface VendorVersion { vendor: string; name: string; currentVersion: string }
export interface SourceLesson { id: string; title: string; pictures: string[] }

const LIMIT = { title: 200, origin: 500, note: 1000, vendor: 60, version: 60, ref: 1000 };
const one = (s: unknown, max: number) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
export const vendorKey = (s: string) => one(s, LIMIT.vendor).toLowerCase();
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A record as sent from the screen, cleaned. Returns the problems instead when it cannot be kept. */
export function cleanRecord(x: any): { record: Omit<SourceRecord, 'id' | 'lessonId' | 'checkedBy' | 'checkedAt'> } | { problems: string[] } {
  const problems: string[] = [];
  const kind = KINDS.includes(x?.kind) ? x.kind as SourceKind : null;
  if (!kind) problems.push('Pick what it is: a source, a screenshot, a logo or an imported file.');
  const permission = PERMISSIONS.includes(x?.permission) ? x.permission as Permission : 'unknown';
  const r = {
    kind: kind || 'source', ref: one(x?.ref, LIMIT.ref), title: one(x?.title, LIMIT.title), origin: one(x?.origin, LIMIT.origin), permission,
    vendor: one(x?.vendor, LIMIT.vendor), screenVersion: one(x?.screenVersion, LIMIT.version), refreshBy: DATE.test(String(x?.refreshBy || '')) ? String(x.refreshBy) : null,
    note: String(x?.note ?? '').trim().slice(0, LIMIT.note),
  };
  if (!r.title && !r.origin) problems.push('Say what it is or where it came from.');
  if ((r.kind === 'screenshot' || r.kind === 'logo') && !r.ref) problems.push('Pick the picture in the lesson this record is about.');
  if (r.kind === 'screenshot' && r.vendor && !r.screenVersion) problems.push('Say which version of the vendor screen the screenshot shows.');
  if (x?.refreshBy && !r.refreshBy) problems.push('The refresh date must look like 2027-06-30.');
  return problems.length ? { problems } : { record: r };
}

/** The pictures a lesson shows: image blocks and pictures inside its text. */
export function picturesOf(blocks: { section_type: string; content: string }[]): string[] {
  const out = new Set<string>();
  for (const b of blocks) {
    if (b.section_type === 'image') { const u = String(b.content || '').trim(); if (u) out.add(u); }
    if (b.section_type === 'markdown' || b.section_type === 'text') for (const m of String(b.content || '').matchAll(/!\[[^\]\n]{0,300}\]\(\s*([^)\s]{1,1000})/g)) out.add(m[1]);
  }
  return [...out];
}

/** Whether a screenshot shows an older screen than the vendor's current one. A screenshot whose vendor has no current version set is not flagged. */
export function outdated(r: Pick<SourceRecord, 'kind' | 'vendor' | 'screenVersion'>, vendors: VendorVersion[]): VendorVersion | null {
  if (r.kind !== 'screenshot' || !r.vendor || !r.screenVersion) return null;
  const v = vendors.find(x => x.vendor === vendorKey(r.vendor));
  return v && v.currentVersion.trim().toLowerCase() !== r.screenVersion.trim().toLowerCase() ? v : null;
}

export interface LessonSourceState { lessonId: string; sources: number; unrecorded: string[]; unchecked: number; outdated: number; dueForRefresh: number; notAllowed: number; unknown: number }

export function lessonStates(lessons: SourceLesson[], records: SourceRecord[], vendors: VendorVersion[], today: string): LessonSourceState[] {
  return lessons.map(l => {
    const mine = records.filter(r => r.lessonId === l.id);
    const recorded = new Set(mine.filter(r => r.ref).map(r => r.ref));
    const shown = new Set(l.pictures);
    const live = mine.filter(r => !r.ref || shown.has(r.ref));          // a record about a picture the lesson no longer shows does not count against it
    return {
      lessonId: l.id,
      sources: mine.filter(r => r.kind === 'source' || r.kind === 'import').length,
      unrecorded: l.pictures.filter(p => !recorded.has(p)),
      unchecked: live.filter(r => (r.kind === 'screenshot' || r.kind === 'logo') && !r.checkedAt).length,
      outdated: live.filter(r => outdated(r, vendors)).length,
      dueForRefresh: live.filter(r => r.refreshBy && r.refreshBy < today).length,
      notAllowed: live.filter(r => r.permission === 'not_allowed').length,
      unknown: live.filter(r => r.permission === 'unknown').length,
    };
  });
}

const n = (c: number, one: string, many = one + 's') => `${c} ${c === 1 ? one : many}`;

export function sourceFindings(lessons: SourceLesson[], records: SourceRecord[], vendors: VendorVersion[], today: string): Finding[] {
  const st = lessonStates(lessons, records, vendors, today);
  const title = new Map(lessons.map(l => [l.id, l.title]));
  const names = (pick: (s: LessonSourceState) => number) => st.filter(s => pick(s) > 0).slice(0, 6).map(s => title.get(s.lessonId) || s.lessonId);
  const sum = (pick: (s: LessonSourceState) => number) => st.reduce((a, s) => a + pick(s), 0);
  const out: Finding[] = [];
  const notAllowed = sum(s => s.notAllowed);
  if (notAllowed) out.push({ id: 'sources-not-allowed', level: 'block', area: 'media', text: `${n(notAllowed, 'item')} marked "may not be used" ${notAllowed === 1 ? 'is' : 'are'} still in the course. Take ${notAllowed === 1 ? 'it' : 'them'} out or get permission first.`, lessons: names(s => s.notAllowed) });
  const unchecked = sum(s => s.unchecked);
  if (unchecked) out.push({ id: 'sources-unchecked', level: 'block', area: 'media', text: `${n(unchecked, 'vendor screenshot or logo', 'vendor screenshots and logos')} not checked by a person yet. Each one is checked before publish.`, lessons: names(s => s.unchecked) });
  const old = sum(s => s.outdated);
  if (old) out.push({ id: 'screens-outdated', level: 'warn', area: 'media', text: `${n(old, 'screenshot')} ${old === 1 ? 'shows' : 'show'} an older vendor screen than the current version.`, lessons: names(s => s.outdated) });
  const due = sum(s => s.dueForRefresh);
  if (due) out.push({ id: 'screens-refresh', level: 'warn', area: 'media', text: `${n(due, 'item')} ${due === 1 ? 'is' : 'are'} past ${due === 1 ? 'its' : 'their'} refresh date. Look at ${due === 1 ? 'it' : 'them'} again and set a new date.`, lessons: names(s => s.dueForRefresh) });
  const unknown = sum(s => s.unknown);
  if (unknown) out.push({ id: 'sources-permission', level: 'warn', area: 'media', text: `${n(unknown, 'item')} with no answer yet on whether it may be used.`, lessons: names(s => s.unknown) });
  const unrecorded = sum(s => s.unrecorded.length);
  if (unrecorded) out.push({ id: 'sources-pictures', level: 'warn', area: 'media', text: `${n(unrecorded, 'picture')} with no record of where ${unrecorded === 1 ? 'it' : 'they'} came from.`, lessons: names(s => s.unrecorded.length) });
  const none = st.filter(s => s.sources === 0);
  if (none.length) out.push({ id: 'sources-none', level: 'warn', area: 'text', text: `${n(none.length, 'lesson')} with no source named for ${none.length === 1 ? 'its' : 'their'} facts.`, lessons: none.slice(0, 6).map(s => title.get(s.lessonId) || s.lessonId) });
  return out;
}
