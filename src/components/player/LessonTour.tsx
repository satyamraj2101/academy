import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, X } from 'lucide-react';

/**
 * A short guided tour of the lesson player: it lights up one part of the page at a time and says what it is for.
 * It starts by itself the first time a learner opens a lesson, and "Take the tour" in the header's More menu starts it again.
 * A step whose part is not on the page (a reading lesson has no video, a phone has no outline) is skipped.
 */
export interface TourStep { target: string; title: string; body: string }

export const LESSON_TOUR_STEPS: TourStep[] = [
  { target: '[data-tour="outline"]', title: 'Your course outline', body: 'Every module and lesson of the course. A tick means done, a lock means it opens once you finish the lessons before it. Hide it with the button at the top left for more room.' },
  { target: '[data-tour="where"]', title: 'Where you are', body: 'The module you are in. The thin bar under the header fills up as you work through the whole course.' },
  { target: '[data-tour="lesson-progress-chip"]', title: 'This lesson', body: 'How much of this lesson you have done. Click it to jump to the list of what is left.' },
  { target: '[data-tour="tools"]', title: 'Help while you learn', body: 'Ask Soomy answers questions about this lesson. Notes keeps your own private notes. Q&A is where learners ask and answer each other.' },
  { target: '[data-tour="more"]', title: 'More', body: 'Send us feedback, switch to theater view or dark mode, see keyboard shortcuts, and start this tour again.' },
  { target: '#lesson-watch', title: 'Watch the video', body: 'The lesson starts here. Questions pop up inside the video: answer them to complete the lesson. Key terms and Ask in Q&A are in the corner of the player.' },
  { target: '#lesson-progress', title: 'What is left', body: 'Everything you need to do to finish this lesson, with a button beside each item that takes you to it.' },
  { target: '#lesson-read', title: 'Lesson notes', body: 'The written lesson, one chapter at a time. Change the text size here; chapters tick off as you scroll past them.' },
  { target: '#lesson-check', title: 'Check your understanding', body: 'A quick check on what you just learned. Your answers stay private.' },
  { target: '[data-tour="actions"]', title: 'Finish and move on', body: 'Mark the lesson complete once everything is done, then go to the next lesson. Previous takes you back.' },
];

export const TOUR_SEEN_KEY = 'spotclm:lesson-tour:v1';
export const START_LESSON_TOUR = 'spotclm:start-lesson-tour';

export function tourSeen(): boolean {
  try { return localStorage.getItem(TOUR_SEEN_KEY) === '1'; } catch { return true; }
}
function markSeen() {
  try { localStorage.setItem(TOUR_SEEN_KEY, '1'); } catch { /* private mode: it may show again */ }
}

/** The steps whose part is on the page and visible right now. */
export function visibleSteps(steps: TourStep[], doc: Document = document): TourStep[] {
  return steps.filter(s => {
    const el = doc.querySelector(s.target) as HTMLElement | null;
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });
}

const PAD = 8;
const CARD_W = 340;

export function LessonTour({ open, onClose, steps = LESSON_TOUR_STEPS }: { open: boolean; onClose: () => void; steps?: TourStep[] }) {
  const [list, setList] = useState<TourStep[]>([]);
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);

  // Work out which steps apply when the tour opens.
  useEffect(() => {
    if (!open) return;
    setList(visibleSteps(steps));
    setI(0);
  }, [open, steps]);

  const step = list[i];

  const measure = useCallback(() => {
    if (!step) return setRect(null);
    const el = document.querySelector(step.target) as HTMLElement | null;
    setRect(el ? el.getBoundingClientRect() : null);
  }, [step]);

  // Bring the part into view, then light it up.
  useLayoutEffect(() => {
    if (!open || !step) return;
    const el = document.querySelector(step.target) as HTMLElement | null;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const fits = r.top >= 0 && r.bottom <= window.innerHeight;
    if (!fits) el.scrollIntoView({ block: r.height > window.innerHeight * 0.6 ? 'start' : 'center', behavior: 'auto' });
    measure();
    const t = window.setTimeout(measure, 120);
    return () => window.clearTimeout(t);
  }, [open, step, measure]);

  useEffect(() => {
    if (!open) return;
    const on = () => measure();
    window.addEventListener('resize', on);
    window.addEventListener('scroll', on, true);
    return () => { window.removeEventListener('resize', on); window.removeEventListener('scroll', on, true); };
  }, [open, measure]);

  const close = useCallback(() => { markSeen(); onClose(); }, [onClose]);
  const next = useCallback(() => (i < list.length - 1 ? setI(i + 1) : close()), [i, list.length, close]);
  const back = useCallback(() => setI(v => Math.max(0, v - 1)), []);

  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      // Enter on a focused button (Back, Close) does that button's job; elsewhere it moves on
      else if (e.key === 'ArrowRight' || (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement))) { e.preventDefault(); next(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); back(); }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [open, next, back, close]);

  // Place the card beside the lit part: below it if there is room, else above, else over its top edge.
  const card = useMemo(() => {
    if (!rect) return { top: window.innerHeight / 2 - 100, left: window.innerWidth / 2 - CARD_W / 2 };
    const vw = window.innerWidth, vh = window.innerHeight, h = 220;
    const w = Math.min(CARD_W, vw - 24);
    let left = rect.left + rect.width / 2 - w / 2;
    left = Math.max(12, Math.min(left, vw - w - 12));
    let top: number;
    if (rect.bottom + PAD + 12 + h < vh) top = rect.bottom + PAD + 12;
    else if (rect.top - PAD - 12 - h > 0) top = rect.top - PAD - 12 - h;
    else top = Math.max(12, Math.min(rect.top + 16, vh - h - 12));
    // a tall part on the left (the outline): put the card to its right
    if (rect.height > vh * 0.6 && rect.right + w + 24 < vw) { left = rect.right + 16; top = Math.max(12, Math.min(rect.top + 40, vh - h - 12)); }
    return { top, left, width: w };
  }, [rect]);

  if (!open || !step || typeof document === 'undefined') return null;

  const hole = rect ? {
    top: Math.max(4, rect.top - PAD), left: Math.max(4, rect.left - PAD),
    width: Math.min(rect.width + PAD * 2, window.innerWidth - 8), height: Math.min(rect.height + PAD * 2, window.innerHeight - 8),
  } : null;

  return createPortal(
    <div className="fixed inset-0 z-[100]" data-testid="lesson-tour">
      {/* the dimmed page, with a window cut round the part being explained */}
      <button type="button" aria-label="End the tour" onClick={close} className="absolute inset-0 cursor-default" />
      {hole ? (
        <div aria-hidden="true" className="pointer-events-none absolute rounded-card ring-2 ring-sky-400 transition-all duration-300 ease-out"
          style={{ ...hole, boxShadow: '0 0 0 9999px rgb(2 6 23 / 0.62)' }} />
      ) : <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-slate-950/60" />}

      <div role="dialog" aria-modal="true" aria-labelledby="lesson-tour-title" aria-describedby="lesson-tour-body"
        className="absolute rounded-card bg-white p-5 shadow-floating ring-1 ring-slate-200 transition-[top,left] duration-300 ease-out dark:bg-slate-900 dark:ring-slate-700"
        style={card}>
        <div className="flex items-start justify-between gap-3">
          <p className="font-mono text-xs tabular-nums text-slate-500">Step {i + 1} of {list.length}</p>
          <button type="button" onClick={close} aria-label="Close the tour" className="-mr-2 -mt-2 inline-flex h-9 w-9 items-center justify-center rounded-control text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><X className="h-4 w-4" aria-hidden="true" /></button>
        </div>
        <h2 id="lesson-tour-title" className="mt-1 text-lg font-medium tracking-tight text-slate-900 dark:text-white">{step.title}</h2>
        <p id="lesson-tour-body" className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">{step.body}</p>
        <div className="mt-4 flex items-center justify-between gap-3">
          <div className="flex gap-1" aria-hidden="true">
            {list.map((_, n) => <span key={n} className={`h-1.5 rounded-full transition-all ${n === i ? 'w-5 bg-indigo-500' : 'w-1.5 bg-slate-300 dark:bg-slate-700'}`} />)}
          </div>
          <div className="flex items-center gap-2">
            {i > 0 && <button type="button" onClick={back} className="inline-flex h-10 items-center gap-1 rounded-control px-3 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"><ArrowLeft className="h-4 w-4" aria-hidden="true" />Back</button>}
            <button type="button" onClick={next} autoFocus className="inline-flex h-10 items-center gap-1 rounded-control bg-indigo-600 px-4 text-sm font-medium text-white hover:bg-indigo-700">
              {i < list.length - 1 ? <>Next<ArrowRight className="h-4 w-4" aria-hidden="true" /></> : 'Got it'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
