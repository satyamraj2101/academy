// The lesson board (ST-A, V1-V6): every lesson of a course on one list, with where its text and its video stand, what it waits on, and what is out of date.
// A view is a filter over these rows, never a copy (V5): every row is built from the plan record and the real lesson, nothing is stored here.
// Pure functions only; lesson-board.ts collects the facts.

import { MIN_LESSON_TEXT } from './_courseChecklist';
import type { DiscoveryDoc } from './_discovery';
import type { PlanFacts, LessonFact } from './_plan';

export type TextState = 'none' | 'short' | 'written' | 'reviewed' | 'stale';
export type VideoState = 'none' | 'writing' | 'review' | 'approved' | 'rendering' | 'failed' | 'rejected' | 'live';
export type Owner = 'person' | 'engine' | 'none';   // who the next step is waiting on

export interface StaleMark { lessonId: string; kind: string; reason: string }
export interface BoardRow {
  itemId: string; lessonId: string | null; title: string;
  moduleItemId: string; moduleTitle: string; moduleNo: number; no: number;
  plan: { summary: string; objectives: string[]; keyPoints: string[] };
  wantVideo: boolean;
  text: { state: TextState; chars: number; snippet: string };
  video: { state: VideoState; draft: string | null; scriptId: string | null };   // scriptId: the approved script the text can be drafted from
  outOfDate: { text: boolean; script: boolean; video: boolean; reasons: string[] };
  feedback: number;                                // learner reports (wrong, unclear, typo, audio/picture) nobody has handled: a rework item (M7)
  next: { label: string; owner: Owner };
  done: boolean;                                   // text reviewed (if any text is expected) and video live (if wanted)
}
export interface BoardCounts {
  lessons: number; textReviewed: number; scriptsApproved: number; videosLive: number; videosWanted: number;
  waitingOnPerson: number; rework: number; failed: number; outOfDate: number; notCreated: number;
}
export interface Board { rows: BoardRow[]; counts: BoardCounts }

export function textState(f: LessonFact | undefined): TextState {
  if (!f || f.textChars === 0) return 'none';
  if (f.textChars < MIN_LESSON_TEXT) return 'short';
  if (f.review === 'reviewed') return 'reviewed';
  if (f.review === 'stale') return 'stale';
  return 'written';
}

export function videoState(f: LessonFact | undefined): VideoState {
  if (!f) return 'none';
  if (f.hasVideo) return 'live';
  switch (f.draft) {
    case 'writing': return 'writing';
    case 'review': return 'review';
    case 'approved': return 'approved';
    case 'rendering': return 'rendering';
    case 'published': return 'live';
    case 'failed': return 'failed';
    case 'rejected': return 'rejected';
    default: return 'none';                      // no draft yet, or a superseded one
  }
}

/** The next step for the lesson, who it waits on, in plain words. The video path is listed first because the course is video-first (ST-F): either path can go first. */
export function nextStep(created: boolean, wantVideo: boolean, text: TextState, video: VideoState, stale: boolean, feedback = 0): { label: string; owner: Owner } {
  if (created && feedback > 0) return { label: `${feedback} learner report${feedback === 1 ? '' : 's'} to look at: rework the lesson or dismiss`, owner: 'person' };
  if (!created) return { label: 'Create the lesson: bring the course in line with the plan', owner: 'person' };
  if (wantVideo) {
    if (video === 'failed') return { label: 'The video failed: open it and retry', owner: 'person' };
    if (video === 'rejected') return { label: 'The script was rejected: rewrite it with the reason', owner: 'person' };
    if (video === 'none') return { label: 'Write the script', owner: 'person' };
    if (video === 'writing') return { label: 'The script is being written', owner: 'engine' };
    if (video === 'review') return { label: 'Review the script', owner: 'person' };
    if (video === 'approved') return { label: 'The video is waiting to render', owner: 'engine' };
    if (video === 'rendering') return { label: 'The video is rendering', owner: 'engine' };
  }
  if (text === 'none') return { label: ['approved', 'rendering', 'live'].includes(video) ? 'Draft the lesson text from the script' : 'Write the lesson text', owner: 'person' };
  if (text === 'short') return { label: 'The lesson text is too short: write more', owner: 'person' };
  if (text === 'written') return { label: 'Review the lesson text', owner: 'person' };
  if (text === 'stale') return { label: 'The text changed since it was reviewed: review again', owner: 'person' };
  if (stale) return { label: 'Check what is out of date', owner: 'person' };
  return { label: 'Done', owner: 'none' };
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

/** Builds the board from the plan, the real course and the open out-of-date marks. `snippets` maps a real lesson id to the start of its text; `scripts` maps it to its newest approved script (the one the text is drafted from). */
export function buildBoard(doc: DiscoveryDoc, facts: PlanFacts | null, stale: StaleMark[], snippets: Record<string, string> = {}, scripts: Record<string, string> = {}, feedback: Record<string, number> = {}): Board {
  const fact = new Map<string, LessonFact>();
  for (const m of facts?.modules || []) for (const l of m.lessons) fact.set(l.id, l);
  const marks = new Map<string, StaleMark[]>();
  for (const s of stale) { const a = marks.get(s.lessonId) || []; a.push(s); marks.set(s.lessonId, a); }

  const rows: BoardRow[] = [];
  doc.modules.forEach((m, mi) => m.lessons.forEach((l, li) => {
    const f = l.lessonId ? fact.get(l.lessonId) : undefined;
    const created = !!f;
    const wantVideo = l.wantVideo !== false;
    const t = textState(f), v = videoState(f);
    const ms = (l.lessonId && marks.get(l.lessonId)) || [];
    const od = { text: ms.some(x => x.kind === 'text'), script: ms.some(x => x.kind === 'script'), video: ms.some(x => x.kind === 'video'), reasons: [...new Set(ms.map(x => x.reason))].slice(0, 3) };
    const anyStale = od.text || od.script || od.video;
    rows.push({
      itemId: l.id, lessonId: f ? l.lessonId! : null, title: l.title,
      moduleItemId: m.id, moduleTitle: m.title, moduleNo: mi + 1, no: li + 1,
      plan: { summary: l.summary, objectives: l.objectives, keyPoints: l.keyPoints },
      wantVideo,
      text: { state: t, chars: f?.textChars || 0, snippet: clip((l.lessonId && snippets[l.lessonId]) || '', 600) },
      video: { state: v, draft: f?.draft || null, scriptId: (l.lessonId && scripts[l.lessonId]) || null },
      outOfDate: od,
      feedback: (l.lessonId && feedback[l.lessonId]) || 0,
      next: nextStep(created, wantVideo, t, v, anyStale, (l.lessonId && feedback[l.lessonId]) || 0),
      done: created && t === 'reviewed' && (!wantVideo || v === 'live') && !anyStale,
    });
  }));

  const counts: BoardCounts = {
    lessons: rows.length,
    textReviewed: rows.filter(r => r.text.state === 'reviewed').length,
    scriptsApproved: rows.filter(r => ['approved', 'rendering', 'live'].includes(r.video.state)).length,
    videosLive: rows.filter(r => r.video.state === 'live').length,
    videosWanted: rows.filter(r => r.wantVideo).length,
    waitingOnPerson: rows.filter(r => r.next.owner === 'person').length,
    rework: rows.filter(r => r.feedback > 0).length,
    failed: rows.filter(r => r.video.state === 'failed').length,
    outOfDate: rows.filter(r => r.outOfDate.text || r.outOfDate.script || r.outOfDate.video).length,
    notCreated: rows.filter(r => !r.lessonId).length,
  };
  return { rows, counts };
}

/** The three views are filters (V5). `videos` hides lessons that want no video; `text` and `plan` keep every lesson. */
export type ViewKey = 'everything' | 'videos' | 'text' | 'plan';
export type FilterKey = 'all' | 'mine' | 'engine' | 'stale' | 'failed' | 'done';

export function filterRows(rows: BoardRow[], opts: { view: ViewKey; filter: FilterKey; module?: string; q?: string }): BoardRow[] {
  const q = (opts.q || '').trim().toLowerCase();
  return rows.filter(r => {
    if (opts.view === 'videos' && !r.wantVideo) return false;
    if (opts.module && r.moduleItemId !== opts.module) return false;
    if (q && !`${r.title} ${r.moduleTitle}`.toLowerCase().includes(q)) return false;
    switch (opts.filter) {
      case 'mine': return r.next.owner === 'person';
      case 'engine': return r.next.owner === 'engine';
      case 'stale': return r.outOfDate.text || r.outOfDate.script || r.outOfDate.video;
      case 'failed': return r.video.state === 'failed' || r.video.state === 'rejected' || r.feedback > 0;
      case 'done': return r.done;
      default: return true;
    }
  });
}
