import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, Check, Minus, Plus } from 'lucide-react';
import { TEXT_STEPS, updateReadingPrefs, useReadingPrefs } from '../../lib/readingPrefs';
import { ProgressRing } from '../ProgressRing';
import { ReaderProse, HTML_CONTENT } from './ReaderProse';
import { countWords, readingMinutes, splitChapters, cleanLessonText } from '../../lib/reader';

/** What the notes are made of: text to read, or something to do (an exercise, a quiz) that the page draws itself. */
export type ReaderItem =
  | { key: string; kind: 'text'; content: string }
  | { key: string; kind: 'block'; node: ReactNode; /** Element id so other parts of the page can scroll to it. */ anchorId?: string };

interface Card { id: string; title: string | null; body: string; number: number | null }

export const readKey = (lessonId: string) => `spotclm:read:${lessonId}`;
const loadRead = (lessonId: string): Set<string> => { try { return new Set(JSON.parse(localStorage.getItem(readKey(lessonId)) || '[]')); } catch { return new Set(); } };

/**
 * The lesson notes as a place to read, not a document: a navy header with the chapters drawn as a route you travel along, one card per
 * chapter with a comfortable line length, callouts and key-term cards, a chapter rail that keeps your place, and a record of what you have
 * read. Activities (exercises, quizzes) sit between the chapters where the author put them.
 */
export function LessonReader({ lessonId, items, footer, onProgress }: { lessonId: string; items: ReaderItem[]; footer?: ReactNode; onProgress?: (fraction: number) => void }) {
  const rootRef = useRef<HTMLElement>(null);
  const prefs = useReadingPrefs();
  const textPx = TEXT_STEPS[prefs.textStep] ?? 18;
  const [read, setRead] = useState<Set<string>>(() => loadRead(lessonId));
  const [current, setCurrent] = useState<string | null>(null);

  // Cut the text into chapters; number the ones that have a heading.
  const layout = useMemo(() => {
    let n = 0;
    const out: ({ type: 'card'; card: Card } | { type: 'block'; key: string; node: ReactNode; anchorId?: string })[] = [];
    for (const it of items) {
      if (it.kind === 'block') { out.push({ type: 'block', key: it.key, node: it.node, anchorId: it.anchorId }); continue; }
      const text = cleanLessonText(it.content);
      const parts = HTML_CONTENT.test(text) ? [{ title: null, body: text }] : splitChapters(text);
      parts.forEach((c, i) => out.push({ type: 'card', card: { id: `${it.key}-${i}`, title: c.title, body: c.body, number: c.title ? ++n : null } }));
    }
    return out;
  }, [items]);
  const cards = useMemo(() => layout.flatMap(l => (l.type === 'card' ? [l.card] : [])), [layout]);
  const stops = cards.filter(c => c.title);
  const words = useMemo(() => cards.reduce((n, c) => n + countWords(c.body) + countWords(c.title || ''), 0), [cards]);
  const minutes = readingMinutes(words);

  // A new lesson starts with its own record.
  useEffect(() => { setRead(loadRead(lessonId)); setCurrent(null); }, [lessonId]);

  const readCount = cards.filter(c => read.has(c.id)).length;
  const fraction = cards.length ? readCount / cards.length : 0;
  useEffect(() => { onProgress?.(fraction); }, [fraction, onProgress]);
  useEffect(() => { try { localStorage.setItem(readKey(lessonId), JSON.stringify([...read])); } catch { /* private mode: the record is just not kept */ } }, [read, lessonId]);

  // A chapter counts as read when its end has been scrolled into view; the current chapter is the one crossing the upper part of the page.
  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof IntersectionObserver === 'undefined') return;
    const scroller = root.closest('.lesson-scroll') as HTMLElement | null;
    const ends = new IntersectionObserver(entries => {
      const seen = entries.filter(e => e.isIntersecting).map(e => (e.target as HTMLElement).dataset.end!);
      if (seen.length) setRead(prev => { const next = new Set(prev); seen.forEach(id => next.add(id)); return next.size === prev.size ? prev : next; });
    }, { root: scroller, threshold: 0 });
    const here = new IntersectionObserver(entries => {
      const hit = entries.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (hit) setCurrent((hit.target as HTMLElement).id);
    }, { root: scroller, rootMargin: '-15% 0px -65% 0px', threshold: 0 });
    root.querySelectorAll<HTMLElement>('[data-end]').forEach(el => ends.observe(el));
    root.querySelectorAll<HTMLElement>('[data-card]').forEach(el => here.observe(el));
    return () => { ends.disconnect(); here.disconnect(); };
  }, [cards]);

  const jump = useCallback((id: string) => {
    const el = document.getElementById(id);
    const box = el?.closest('.lesson-scroll') as HTMLElement | null;
    if (!el || !box) return;
    box.scrollTo({ top: box.scrollTop + el.getBoundingClientRect().top - box.getBoundingClientRect().top - 72, behavior: 'smooth' });
  }, []);

  if (!layout.length) return null;
  const currentCard = cards.find(c => c.id === current) || cards[0];
  const currentStop = currentCard?.number ?? 0;
  const pct = Math.round(fraction * 100);
  const allRead = cards.length > 0 && readCount === cards.length;
  // The route is lit as far as the furthest chapter that has been read.
  const lastReadStop = stops.reduce((at, st, i) => (read.has(st.id) ? i : at), -1);
  const routeFill = stops.length > 1 && lastReadStop > 0 ? lastReadStop / (stops.length - 1) : 0;

  return (
    <section ref={rootRef} id="lesson-read" aria-label="Lesson notes" className="@container scroll-mt-16" style={{ ['--reader-size' as string]: `${textPx}px` }}>
      {/* The header: where the notes start, how long they are, and the chapters as a route. */}
      <header className="relative overflow-hidden rounded-feature bg-[#0a255c] px-5 py-6 text-white dark:bg-slate-900 dark:ring-1 dark:ring-white/10 sm:px-8 sm:py-8">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm text-white/60">Lesson notes</p>
            <h2 className="mt-1 text-2xl font-medium leading-tight tracking-tight text-balance sm:text-[1.75rem]">Read it at your own pace</h2>
            <p className="mt-2 text-sm text-white/70">
              {stops.length > 0 ? `${stops.length} chapter${stops.length === 1 ? '' : 's'}` : 'One short read'}{minutes > 0 ? ` · about ${minutes} min` : ''}
            </p>
            <div role="group" aria-label="Text size" className="mt-4 inline-flex items-center gap-1 rounded-control bg-white/10 p-1">
              <button onClick={() => updateReadingPrefs({ textStep: prefs.textStep - 1 })} disabled={prefs.textStep <= 0} aria-label="Smaller text"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-white transition-colors hover:bg-white/15 focus-visible:outline-sky-300 disabled:opacity-35"><Minus className="h-4 w-4" aria-hidden="true" /></button>
              <span className="w-14 text-center font-mono text-xs tabular-nums text-white/80" aria-live="polite">{textPx} px</span>
              <button onClick={() => updateReadingPrefs({ textStep: prefs.textStep + 1 })} disabled={prefs.textStep >= TEXT_STEPS.length - 1} aria-label="Larger text"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-white transition-colors hover:bg-white/15 focus-visible:outline-sky-300 disabled:opacity-35"><Plus className="h-4 w-4" aria-hidden="true" /></button>
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-center gap-1">
            <ProgressRing percent={pct} size={56} stroke={4} showValue tone="onDark" label="Notes read" />
            <p className="text-xs text-white/60">{allRead ? 'All read' : 'read'}</p>
          </div>
        </div>

        {stops.length > 1 && (
          <nav aria-label="Chapters" className="mt-7">
            <ol className="relative flex items-start">
              <span aria-hidden="true" className="absolute top-[17px] h-px bg-white/25" style={{ left: `${50 / stops.length}%`, right: `${50 / stops.length}%` }} />
              <span aria-hidden="true" className="absolute top-[17px] h-px bg-sky-300 transition-[width] duration-500" style={{ left: `${50 / stops.length}%`, width: `${(100 - 100 / stops.length) * routeFill}%` }} />
              {stops.map(s => {
                const done = read.has(s.id), on = currentCard?.id === s.id;
                return (
                  <li key={s.id} className="relative flex min-w-0 flex-1 justify-center">
                    <button onClick={() => jump(s.id)} aria-current={on ? 'step' : undefined} aria-label={`Chapter ${s.number}: ${s.title}${done ? ', read' : ''}`} title={s.title || undefined}
                      className="group flex max-w-full flex-col items-center gap-2 rounded-control px-1 pb-1 focus-visible:outline-sky-300">
                      <span className={`relative z-10 flex h-[34px] w-[34px] items-center justify-center rounded-full border text-xs font-medium tabular-nums transition-colors ${done ? 'border-sky-300 bg-sky-300 text-slate-950' : on ? 'border-white bg-[#0a255c] text-white dark:bg-slate-900' : 'border-white/35 bg-[#0a255c] text-white/70 group-hover:border-white/70 dark:bg-slate-900'}`}>
                        {done ? <Check className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" /> : s.number}
                      </span>
                      {stops.length <= 6 && <span className={`hidden w-full truncate text-center text-xs md:block ${on ? 'text-white' : 'text-white/60'}`}>{s.title}</span>}
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>
        )}
      </header>

      <div className="mt-6 grid gap-8 @5xl:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="min-w-0 space-y-6">
          {/* On a phone the rail is gone, so a slim strip keeps the chapter and the progress in view. */}
          {stops.length > 0 && (
            <div className="sticky top-0 z-20 -mx-4 border-b border-slate-200 bg-white/90 px-4 py-2 backdrop-blur dark:border-slate-800 dark:bg-slate-950/90 sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10 @5xl:hidden">
              <div className="flex items-center justify-between gap-3 text-xs">
                <p className="min-w-0 truncate text-slate-700 dark:text-slate-300">{currentStop ? <><span className="font-mono tabular-nums text-slate-500">Chapter {currentStop} of {stops.length}</span> · {currentCard?.title}</> : 'Lesson notes'}</p>
                <p className="shrink-0 font-mono tabular-nums text-slate-500">{pct}%</p>
              </div>
              <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800" role="progressbar" aria-label="Notes read" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
                <div className="h-full rounded-full bg-indigo-500 transition-[width] duration-500 dark:bg-indigo-400" style={{ width: `${pct}%` }} />
              </div>
            </div>
          )}

          {layout.map(l => {
            if (l.type === 'block') return <div key={l.key} id={l.anchorId} className="scroll-mt-20">{l.node}</div>;
            const done = read.has(l.card.id);
            const at = l.card.number ? stops.findIndex(st => st.id === l.card.id) : -1;
            const nextStop = at >= 0 ? stops[at + 1] : undefined;
            return (
            <article key={l.card.id} id={l.card.id} data-card aria-labelledby={l.card.title ? `${l.card.id}-t` : undefined}
              className={`reader-card relative scroll-mt-20 overflow-hidden rounded-card border bg-white shadow-rest transition-colors dark:bg-slate-900 ${done ? 'border-emerald-200 dark:border-emerald-400/25' : 'border-slate-200 dark:border-slate-800'}`}>
              <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-1 ${done ? 'bg-emerald-400' : 'bg-indigo-500 dark:bg-indigo-400'}`} />
              <div className="px-5 py-6 sm:px-10 sm:py-9">
              {l.card.title && (
                <header className="mb-6 flex items-start gap-4">
                  <span aria-hidden="true" className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full font-mono text-base font-medium tabular-nums ${done ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300' : 'bg-indigo-50 text-indigo-600 dark:bg-indigo-400/15 dark:text-indigo-300'}`}>
                    {done ? <Check className="h-5 w-5" strokeWidth={2.5} /> : l.card.number}
                  </span>
                  <div className="min-w-0">
                    <p className="font-mono text-xs uppercase tracking-wider text-slate-500">Chapter {l.card.number} of {stops.length}{done ? ' · read' : ''}</p>
                    <h3 id={`${l.card.id}-t`} className="mt-1 text-balance text-xl font-semibold leading-snug tracking-tight text-slate-900 dark:text-white sm:text-[1.625rem]">{l.card.title}</h3>
                  </div>
                </header>
              )}
              {l.card.body && <ReaderProse content={l.card.body} />}
              <span data-end={l.card.id} aria-hidden="true" className="block h-px" />
              {nextStop && (
                <div className="mt-8 flex justify-end border-t border-slate-100 pt-5 dark:border-slate-800">
                  <button type="button" onClick={() => jump(nextStop.id)} className="group inline-flex max-w-full items-center gap-2 rounded-control px-3 py-2 text-sm text-slate-600 transition-colors hover:bg-indigo-50 hover:text-indigo-700 dark:text-slate-400 dark:hover:bg-indigo-400/10 dark:hover:text-indigo-300">
                    <span className="shrink-0 text-slate-400">Next</span><span className="truncate font-medium">{nextStop.title}</span><ArrowDown className="h-4 w-4 shrink-0 transition-transform group-hover:translate-y-0.5" aria-hidden="true" />
                  </button>
                </div>
              )}
              </div>
            </article>
            );
          })}

          {footer}
        </div>

        {/* On a wide screen: the chapters stay beside the text, with what has been read. */}
        {stops.length > 0 && (
          <aside className="hidden @5xl:block">
            <nav aria-label="In these notes" className="sticky top-4 rounded-card border border-slate-200 bg-white p-5 shadow-rest dark:border-slate-800 dark:bg-slate-900">
              <p className="mb-3 flex items-center justify-between text-sm font-medium text-slate-900 dark:text-white">
                In these notes <span className="font-mono text-xs font-normal tabular-nums text-slate-500">{readCount}/{cards.length} read</span>
              </p>
              <ol className="space-y-0.5">
                {stops.map(s => {
                  const done = read.has(s.id), on = currentCard?.id === s.id;
                  return (
                    <li key={s.id}>
                      <button onClick={() => jump(s.id)} aria-current={on ? 'step' : undefined}
                        className={`flex w-full items-start gap-3 rounded-control px-3 py-2 text-left text-sm leading-snug transition-colors ${on ? 'bg-indigo-50 font-medium text-slate-900 dark:bg-indigo-400/10 dark:text-white' : 'text-slate-600 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-800/60'}`}>
                        <span aria-hidden="true" className={`mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-xs tabular-nums ${done ? 'bg-emerald-500 text-white dark:bg-emerald-400 dark:text-slate-950' : on ? 'bg-indigo-500 text-white dark:bg-indigo-400 dark:text-slate-950' : 'bg-slate-100 text-slate-500 dark:bg-slate-800'}`}>
                          {done ? <Check className="h-3 w-3" strokeWidth={3} /> : s.number}
                        </span>
                        <span className="min-w-0 flex-1">{s.title}<span className="sr-only">{done ? ', read' : ''}</span></span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </nav>
          </aside>
        )}
      </div>
    </section>
  );
}
