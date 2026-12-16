// The ready check on dev (P5): before a course is sent, every lesson's video, text and quiz must be approved, and the asset pack too. These are the facts only dev has
// (reviews, video drafts, the plan); the package checker (_publishCheck.ts) adds what is visible in the package itself. Pure functions; publish.ts collects the facts.

import type { Finding } from './_publishCheck';

export interface ReadyFacts {
  lessons: { id: string; title: string; wantVideo: boolean; textChars: number; review: 'none' | 'reviewed' | 'stale'; hasVideo: boolean; draft: string | null; starter: boolean; stale: { text: boolean; script: boolean; video: boolean } }[];
  modules: { id: string; title: string; wantQuiz: boolean; quizzes: number }[];
  assetsMissing: string[];
  assetsStale: string[];
  pendingChanges: number;                         // plan changes still waiting for approval
  pendingExtras?: number;                         // extra template sections waiting in the pending tray (D13)
}

const names = (ls: { title: string }[]) => ls.slice(0, 6).map(l => l.title);
const n = (c: number, one: string, many = one + 's') => `${c} ${c === 1 ? one : many}`;

export function devFindings(f: ReadyFacts): Finding[] {
  const out: Finding[] = [];
  const add = (x: Finding) => out.push(x);
  const unreviewed = f.lessons.filter(l => l.review !== 'reviewed' || l.starter || l.textChars < 120);
  if (unreviewed.length) add({ id: 'dev-text', level: 'block', area: 'text', text: `${n(unreviewed.length, 'lesson')} without reviewed text. Nothing reaches learners that a person has not approved.`, lessons: names(unreviewed) });
  const noVideo = f.lessons.filter(l => l.wantVideo && !(l.hasVideo || l.draft === 'published'));
  if (noVideo.length) add({ id: 'dev-video', level: 'block', area: 'video', text: `${n(noVideo.length, 'lesson')} without an approved video.`, lessons: names(noVideo) });
  const noQuiz = f.modules.filter(m => m.wantQuiz && m.quizzes === 0);
  if (noQuiz.length) add({ id: 'dev-quiz', level: 'block', area: 'quiz', text: `${n(noQuiz.length, 'module')} where the plan places a quiz but none exists.`, lessons: names(noQuiz) });
  const stale = f.lessons.filter(l => l.stale.text || l.stale.script || l.stale.video);
  if (stale.length) add({ id: 'dev-stale', level: 'block', area: 'text', text: `${n(stale.length, 'lesson')} built on something that changed since (marked out of date). Check each one first.`, lessons: names(stale) });
  if (f.assetsMissing.length) add({ id: 'dev-assets', level: 'block', area: 'assets', text: `The asset pack is not ready: ${f.assetsMissing.join(', ')} ${f.assetsMissing.length === 1 ? 'is' : 'are'} not approved${f.assetsStale.length ? ` (${f.assetsStale.join(', ')} out of date)` : ''}.`, lessons: [] });
  if (f.pendingChanges) add({ id: 'dev-plan', level: 'warn', area: 'course', text: `${n(f.pendingChanges, 'plan change')} still waiting for approval.`, lessons: [] });
  if (f.pendingExtras) add({ id: 'dev-extras', level: 'warn', area: 'course', text: `${n(f.pendingExtras, 'extra template section')} still waiting in the plan's pending tray. The course site and the engine ignore ${f.pendingExtras === 1 ? 'it' : 'them'} until an admin decides.`, lessons: [] });
  return out;
}
