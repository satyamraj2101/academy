// Ctrl+K / Cmd+K: find a course, a lesson you can open, or a settings page; or ask a question in plain words and get the lessons that answer it.
// Opened by the shortcut, by the Search button in the top bar and by the phone Search tab (window event OPEN_PALETTE).
// What is listed is decided by the server (never a locked or unpublished lesson); this file ranks it with the catalogue's typo-forgiving search.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Dialog, DialogBackdrop, DialogPanel } from '@headlessui/react';
import { Search, BookOpen, PlayCircle, Settings, Sparkles, X } from 'lucide-react';
import { academyAPI } from '../academy/api';
import { useAcademy } from '../academy/context';
import { buildItems, rank, flatten, looksLikeQuestion, parseRecent, pushRecent, stepIndex, RECENT_KEY, type PaletteItem, type SearchIndex } from '../lib/palette';
import { AskPanel, useAskCourse } from './AskCourse';

export const OPEN_PALETTE = 'academy:open-palette';
export const openPalette = () => window.dispatchEvent(new Event(OPEN_PALETTE));

const ICON = { course: BookOpen, lesson: PlayCircle, page: Settings } as const;
const ASK_ID = 'ask:question';

export function CommandPalette() {
  const { user } = useAcademy();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [recent, setRecent] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const ask = useAskCourse();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(o => !o); } };
    const onOpen = () => setOpen(true);
    window.addEventListener('keydown', onKey); window.addEventListener(OPEN_PALETTE, onOpen);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener(OPEN_PALETTE, onOpen); };
  }, []);

  useEffect(() => {
    if (open) { try { setRecent(parseRecent(localStorage.getItem(RECENT_KEY))); } catch { setRecent([]); } }
    else { setQuery(''); setActive(0); ask.reset(); }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const index = useQuery<SearchIndex>({ queryKey: ['academy-search-index', user?.id || 'visitor'], queryFn: () => academyAPI.search.index(), enabled: open, staleTime: 5 * 60_000 });
  const items = useMemo(() => buildItems(index.data, !!user), [index.data, user]);
  const groups = useMemo(() => rank(items, query, recent), [items, query, recent]);
  const flat = useMemo(() => flatten(groups), [groups]);
  const q = query.trim();
  // Offer the question row for sentence-like queries, and as the way out when nothing matches.
  const offerAsk = q.length >= 3 && (looksLikeQuestion(q) || flat.length === 0);
  const rows: (PaletteItem | 'ask')[] = offerAsk ? [...flat, 'ask'] : flat;
  const idOf = (r: PaletteItem | 'ask') => r === 'ask' ? ASK_ID : r.id;

  useEffect(() => { setActive(0); }, [query, index.data]);

  const choose = (r: PaletteItem | 'ask') => {
    if (r === 'ask') { ask.ask(q); return; }
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(pushRecent(recent, r.id))); } catch { /* private mode: recents just don't persist */ }
    setOpen(false); navigate(r.to);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => stepIndex(a, 1, rows.length)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => stepIndex(a, -1, rows.length)); }
    else if (e.key === 'Enter') { e.preventDefault(); const r = rows[active]; if (r) choose(r); else if (q.length >= 3) ask.ask(q); }
  };

  const asking = ask.status !== 'idle';
  let n = -1;
  return (
    <Dialog open={open} onClose={setOpen} initialFocus={inputRef} className="relative z-[100]">
      <DialogBackdrop className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm" />
      <div className="fixed inset-0 flex items-start justify-center p-3 pt-[8vh] sm:pt-[14vh]">
        <DialogPanel className="flex max-h-[80vh] w-full max-w-xl flex-col overflow-hidden rounded-card border border-line bg-raised shadow-floating">
          <div className="flex items-center gap-3 border-b border-line px-4">
            <Search className="h-5 w-5 shrink-0 text-muted" aria-hidden="true" />
            <input
              ref={inputRef} role="combobox" aria-expanded="true" aria-controls="palette-list" aria-autocomplete="list" aria-label="Search courses, lessons and settings"
              aria-activedescendant={rows[active] ? `palette-opt-${idOf(rows[active])}` : undefined}
              value={query} onChange={e => { setQuery(e.target.value); if (asking) ask.reset(); }} onKeyDown={onKeyDown}
              placeholder="Search courses, lessons and settings, or ask a question"
              className="min-h-[52px] flex-1 border-0 bg-transparent text-base text-ink outline-none placeholder:text-muted"
            />
            <button type="button" onClick={() => setOpen(false)} aria-label="Close search" className="grid h-11 w-11 place-items-center rounded-control text-muted hover:bg-surface-2"><X className="h-5 w-5" aria-hidden="true" /></button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {asking ? (
              <>
                <p className="px-4 pt-3 text-xs font-medium text-muted">Your question: “{ask.question}”</p>
                <AskPanel state={ask} onRetry={() => ask.ask(ask.question)} onNavigate={() => setOpen(false)} />
                <div className="px-4 pb-4"><button type="button" onClick={ask.reset} className="min-h-[44px] rounded-control border border-strong bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-2">Back to search</button></div>
              </>
            ) : (
              <div id="palette-list" role="listbox" aria-label="Results" className="p-2">
                {index.isError && (
                  <div role="alert" className="mb-2 rounded-control border border-line bg-surface-2 p-3 text-sm text-ink">
                    Courses and lessons didn't load, so only pages are listed. <button type="button" onClick={() => index.refetch()} className="font-medium text-link underline">Try again</button>
                  </div>
                )}
                {groups.map(g => (
                  <div key={g.key} role="group" aria-label={g.label} className="mb-1">
                    <p className="px-3 pb-1 pt-2 text-xs font-medium text-muted">{g.label}</p>
                    {g.items.map(item => {
                      n++; const i = n; const Icon = ICON[item.kind];
                      return (
                        <button key={`${g.key}:${item.id}`} id={`palette-opt-${item.id}`} role="option" aria-selected={i === active} type="button" onMouseMove={() => setActive(i)} onClick={() => choose(item)}
                          className={`flex min-h-[48px] w-full items-center gap-3 rounded-control px-3 py-2 text-left ${i === active ? 'bg-surface-2' : ''}`}>
                          <Icon className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                          <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-ink">{item.title}</span>{item.subtitle && <span className="block truncate text-xs text-muted">{item.subtitle}</span>}</span>
                        </button>
                      );
                    })}
                  </div>
                ))}
                {offerAsk && (() => { n++; const i = n; return (
                  <button id={`palette-opt-${ASK_ID}`} role="option" aria-selected={i === active} type="button" onMouseMove={() => setActive(i)} onClick={() => ask.ask(q)}
                    className={`mt-1 flex min-h-[48px] w-full items-center gap-3 rounded-control px-3 py-2 text-left ${i === active ? 'bg-surface-2' : ''}`}>
                    <Sparkles className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">Ask the course: “{q}”</span>
                  </button>
                ); })()}
                {q && flat.length === 0 && !index.isLoading && (
                  <div className="px-3 py-8 text-center">
                    <p className="text-sm font-medium text-ink">Nothing called “{q}”</p>
                    <p className="mt-1 text-sm text-muted">Try fewer words, or ask it as a question and we'll look inside the lessons.</p>
                    <div className="mt-4 flex flex-wrap justify-center gap-2">
                      <button type="button" onClick={() => setQuery('')} className="min-h-[44px] rounded-control border border-strong bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-2">Clear search</button>
                      <button type="button" onClick={() => { setOpen(false); navigate('/courses'); }} className="min-h-[44px] rounded-control bg-primary px-4 text-sm font-medium text-on-primary hover:bg-primary-hover">Browse courses</button>
                    </div>
                  </div>
                )}
                {!q && index.isLoading && <p role="status" className="px-3 py-4 text-sm text-muted">Loading your courses…</p>}
              </div>
            )}
          </div>

          <div className="hidden items-center justify-between border-t border-line bg-surface-2 px-4 py-2 text-xs text-muted sm:flex">
            <span><kbd className="rounded border border-line px-1">↑</kbd> <kbd className="rounded border border-line px-1">↓</kbd> move, <kbd className="rounded border border-line px-1">Enter</kbd> open</span>
            <span><kbd className="rounded border border-line px-1">Esc</kbd> close</span>
          </div>
        </DialogPanel>
      </div>
    </Dialog>
  );
}
