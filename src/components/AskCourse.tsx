// "Ask the course": a question in plain words returns the lesson sections that answer it, with a two-line written answer.
// Used in the Ctrl+K palette and in the box on a course page. Every outcome has a next step: Retry, Sign in, Browse courses, or rephrase.
// The student never sees a video script: results are lesson names and text sections only.
import { useCallback, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, Search, Sparkles, ArrowRight } from 'lucide-react';
import { academyAPI, APIError } from '../academy/api';
import { useAuthDialog } from '../academy/AuthDialog';

export interface AskResult { lessonId: string; courseId: string; courseTitle: string; lessonTitle: string; heading: string; kind: 'text' | 'script'; snippet: string | null }
export interface AskReply { results: AskResult[]; answer: string | null; note: string | null; covered: boolean; cached: boolean }
export type AskFailure = { kind: 'signin' | 'slow' | 'failed'; text: string };

/** Plain words for every way a question can fail. Never a status code, never the server's raw text. */
export function askFailure(e: unknown): AskFailure {
  const status = e instanceof APIError ? e.status : 0;
  if (status === 401) return { kind: 'signin', text: 'Sign in to ask a question about your courses.' };
  if (status === 429) return { kind: 'slow', text: 'That was a lot of searches in a short time. Wait a minute, then try again.' };
  if (status === 404) return { kind: 'failed', text: "That course isn't available any more. Search the catalogue instead." };
  return { kind: 'failed', text: "We couldn't search just now. Check your connection and try again." };
}

export function useAskCourse(courseId?: string) {
  const [state, setState] = useState<{ status: 'idle' | 'loading' | 'done' | 'error'; question: string; reply?: AskReply; failure?: AskFailure }>({ status: 'idle', question: '' });
  const latest = useRef(0);
  const ask = useCallback(async (question: string) => {
    const q = question.trim(); if (!q) return;
    const run = ++latest.current;
    setState({ status: 'loading', question: q });
    try {
      const reply = await academyAPI.search.ask(q, courseId) as AskReply;
      if (run === latest.current) setState({ status: 'done', question: q, reply: { results: [], answer: null, note: null, covered: false, cached: false, ...reply } });
    } catch (e) { if (run === latest.current) setState({ status: 'error', question: q, failure: askFailure(e) }); }
  }, [courseId]);
  const reset = useCallback(() => { latest.current++; setState({ status: 'idle', question: '' }); }, []);
  return { ...state, ask, reset };
}

export function AskPanel({ state, onRetry, onNavigate, scopedToCourse }: { state: ReturnType<typeof useAskCourse>; onRetry: () => void; onNavigate?: () => void; scopedToCourse?: boolean }) {
  const { openAuth } = useAuthDialog();
  if (state.status === 'idle') return null;
  if (state.status === 'loading') return <p role="status" className="flex items-center gap-2 px-4 py-6 text-sm text-muted"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Looking through the lessons…</p>;
  const btn = 'min-h-[44px] rounded-control px-4 text-sm font-medium transition-colors';
  if (state.status === 'error' && state.failure) return (
    <div role="alert" className="px-4 py-6">
      <p className="text-sm text-ink">{state.failure.text}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {state.failure.kind === 'signin'
          ? <button type="button" onClick={() => openAuth('signin')} className={`${btn} bg-primary text-on-primary hover:bg-primary-hover`}>Sign in</button>
          : <button type="button" onClick={onRetry} className={`${btn} bg-primary text-on-primary hover:bg-primary-hover`}>Try again</button>}
        <Link to="/courses" onClick={onNavigate} className={`${btn} inline-flex items-center border border-strong bg-surface text-ink hover:bg-surface-2`}>Browse courses</Link>
      </div>
    </div>
  );
  const r = state.reply!;
  return (
    <div className="px-4 py-4" aria-live="polite">
      {r.answer && (
        <div className="rounded-card border border-line bg-surface-2 p-4">
          <p className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted"><Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> From the course</p>
          <p className="text-sm leading-relaxed text-ink">{r.answer}</p>
        </div>
      )}
      {r.note && <p className="mt-3 text-sm text-muted">{r.note}</p>}
      {r.results.length > 0 && (
        <ul className="mt-3 space-y-1">
          {r.results.map((x, i) => (
            <li key={`${x.lessonId}-${i}`}>
              <Link to={`/course-player/${x.courseId}/lesson/${x.lessonId}`} onClick={onNavigate} className="flex min-h-[44px] items-start gap-3 rounded-control px-3 py-2 hover:bg-surface-2">
                <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-ink">{x.lessonTitle}{x.heading ? <span className="font-normal text-muted"> · {x.heading}</span> : x.kind === 'script' ? <span className="font-normal text-muted"> · video</span> : null}</span>
                  {x.snippet && <span className="mt-0.5 line-clamp-2 block text-xs text-muted">{x.snippet}</span>}
                  {!scopedToCourse && <span className="mt-0.5 block text-xs text-muted">{x.courseTitle}</span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {!r.covered && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Link to="/courses" onClick={onNavigate} className={`${btn} inline-flex items-center bg-primary text-on-primary hover:bg-primary-hover`}>Browse courses</Link>
          <Link to="/help" onClick={onNavigate} className={`${btn} inline-flex items-center border border-strong bg-surface text-ink hover:bg-surface-2`}>Ask for help</Link>
        </div>
      )}
    </div>
  );
}

/** The question box on a course page: searches that course only. */
export function AskCourseBox({ courseId, courseTitle }: { courseId: string; courseTitle: string }) {
  const state = useAskCourse(courseId);
  const [q, setQ] = useState('');
  const submit = (e: React.FormEvent) => { e.preventDefault(); state.ask(q); };
  return (
    <section aria-labelledby="ask-course-heading" className="rounded-card border border-line bg-surface p-4 md:p-5">
      <h2 id="ask-course-heading" className="text-xl font-semibold text-ink">Ask this course</h2>
      <p className="mt-1 text-sm text-muted">Type a question in your own words. We point you to the lessons in {courseTitle} that answer it.</p>
      <form onSubmit={submit} className="mt-3 flex gap-2" role="search">
        <label className="sr-only" htmlFor="ask-course-input">Your question about {courseTitle}</label>
        <input id="ask-course-input" value={q} onChange={e => setQ(e.target.value)} maxLength={400} placeholder="For example: when do I need a renewal notice?" className="min-h-[44px] min-w-0 flex-1 rounded-control border border-strong bg-surface px-3 text-sm text-ink placeholder:text-muted" />
        <button type="submit" disabled={!q.trim() || state.status === 'loading'} className="inline-flex min-h-[44px] items-center gap-2 rounded-control bg-primary px-4 text-sm font-medium text-on-primary hover:bg-primary-hover disabled:opacity-50"><Search className="h-4 w-4" aria-hidden="true" /> Ask</button>
      </form>
      <AskPanel state={state} onRetry={() => state.ask(state.question)} scopedToCourse />
    </section>
  );
}
