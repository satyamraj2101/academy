import { ArrowDownToLine, ExternalLink, ListChecks, MousePointerClick, Rocket } from 'lucide-react';
import { buttonsAt, type ButtonTarget, type VideoButton } from '../../../functions/api/academy/_interactiveVideo';

/** Where a section or quiz button scrolls to: the ids the lesson page gives its blocks (quiz-<id>, ex-<id>, asn-<id>) or any id a lesson part carries. */
export const anchorFor = (t: ButtonTarget) => (t.type === 'quiz' ? `quiz-${t.quizId}` : t.type === 'section' ? t.anchor : '');

const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
const ICON = { link: ExternalLink, download: ArrowDownToLine, section: MousePointerClick, quiz: ListChecks, enroll: Rocket } as const;

const scrollToAnchor = (id: string) => {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  if (el instanceof HTMLElement) { el.setAttribute('tabindex', '-1'); el.focus({ preventScroll: true }); }
};

const BASE = 'inline-flex items-center gap-2 min-h-[44px] px-4 rounded-control text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2';

/** One button. It never touches the video (B6): a link opens in a new tab, a download is a plain download, a section or quiz scrolls the page, enroll goes to the course page. */
export function ButtonAction({ b, enrollUrl, tone }: { b: VideoButton; enrollUrl?: string; tone: 'over' | 'list' }) {
  const Icon = ICON[b.target.type];
  const cls = `${BASE} ${tone === 'over' ? 'bg-white/95 text-slate-900 shadow-lg hover:bg-white focus-visible:outline-white' : 'border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 focus-visible:outline-indigo-600'}`;
  const inner = <><Icon className="w-4 h-4 shrink-0" strokeWidth={1.5} aria-hidden="true" /><span>{b.label}</span></>;
  const t = b.target;
  if (t.type === 'link') return <a className={cls} href={t.url} target="_blank" rel="noopener noreferrer">{inner}<span className="sr-only"> (opens {host(t.url)} in a new tab)</span></a>;
  if (t.type === 'download') return <a className={cls} href={t.url} download>{inner}<span className="sr-only"> (download)</span></a>;
  if (t.type === 'enroll') return <a className={cls} href={enrollUrl || '/courses'}>{inner}</a>;
  return <button type="button" className={cls} onClick={() => scrollToAnchor(anchorFor(t))}>{inner}</button>;
}

/** The buttons whose moment it is, over the picture. They sit above the control bar, wrap on a phone, and let the video play on (B2, B6). */
export function VideoButtonsOverlay({ buttons, now, enrolled = true, enrollUrl }: { buttons?: VideoButton[]; now: number; enrolled?: boolean; enrollUrl?: string }) {
  const shown = buttonsAt(buttons, now, enrolled);
  if (!shown.length) return null;
  return (
    <div className="pointer-events-none absolute inset-x-3 bottom-20 z-10 flex flex-wrap items-end gap-2" role="group" aria-label="Links for this moment of the video">
      {shown.map(b => <div key={b.id} className="pointer-events-auto"><ButtonAction b={b} enrollUrl={enrollUrl} tone="over" /></div>)}
    </div>
  );
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Every button listed under the video (B3), so a learner who missed one on screen can still use it. The enroll button is left out for someone already enrolled. */
export function VideoButtonList({ buttons, enrolled = true, enrollUrl }: { buttons?: VideoButton[]; enrolled?: boolean; enrollUrl?: string }) {
  const list = (buttons || []).filter(b => !b.late && !(b.target.type === 'enroll' && enrolled));
  if (!list.length) return null;
  return (
    <nav className="mt-4" aria-label="Links from the video">
      <h3 className="text-sm font-medium text-slate-700 dark:text-slate-300">From the video</h3>
      <ul className="mt-2 flex flex-wrap gap-2">
        {list.map(b => <li key={b.id}><ButtonAction b={b} enrollUrl={enrollUrl} tone="list" /><span className="ml-2 text-xs text-slate-500 tabular-nums">at {clock(b.at)}</span></li>)}
      </ul>
    </nav>
  );
}
