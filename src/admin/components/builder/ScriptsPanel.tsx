import { COLAB_WAIT, onColab } from '../../modalAccount';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Loader2, PenLine, Play, TriangleAlert } from 'lucide-react';
import { adminFetch } from '../../hooks/useD1Query';
import { toast } from '../../../lib/toast';
import { DraftReview } from './DraftReview';
import { ScriptPackPanel } from './ScriptPackPanel';
import { MIN_TEXT, lessonTextLevel } from './lessonText';
import { STATUS_LABEL, TONE_CLASS, errorText, post, stamp, type BriefProgress, type DraftRow } from './videoWorkflowApi';

export interface LessonLite { id: string; title: string; sections?: { section_type: string; content: string }[] }
export interface ModuleLite { id?: string; title?: string; lessons?: LessonLite[] }
interface JobRow { id: string; status: string; draft_id?: string | null; progress?: { step?: string } | null }

const textLength = (l: LessonLite) => (l.sections || []).filter(s => s.section_type === 'markdown').reduce((n, s) => n + (s.content || '').replace(/\s+/g, ' ').trim().length, 0);
const hasVideo = (l: LessonLite) => (l.sections || []).some(s => s.section_type === 'interactive_video');

/** The pipeline for a whole course: every lesson, where its script is, and what to do next. Scripts first, a person approves, then the videos are made. */
export function ScriptsPanel({ courseId, modules, brief, onNeedBrief, onChanged, openLessonId }: {
  courseId: string; modules: ModuleLite[]; brief: BriefProgress | null; onNeedBrief: () => void; onChanged: () => void; openLessonId?: string;
}) {
  const lessons = useMemo(() => modules.flatMap(m => (m.lessons || []).map(l => ({ ...l, module: m.title || '' }))), [modules]);
  const [drafts, setDrafts] = useState<DraftRow[] | null>(null);
  const [jobs, setJobs] = useState<Map<string, JobRow>>(new Map());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string>('');
  const [review, setReview] = useState<string | null>(null);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [gate, setGate] = useState<string[] | null>(null);

  const load = useCallback(async () => {
    try {
      const rows = await adminFetch(`/academy/video-drafts?courseId=${encodeURIComponent(courseId)}`) as DraftRow[];
      setDrafts(rows); setError('');
      if (rows.some(r => r.status === 'writing' || r.status === 'rendering')) {
        const js = await adminFetch(`/academy/ai-jobs?courseId=${encodeURIComponent(courseId)}`).catch(() => []) as JobRow[];
        setJobs(new Map((js || []).filter(j => j.draft_id).map(j => [j.draft_id as string, j])));
      }
    } catch (e) { setError(errorText(e, 'The scripts could not be loaded.')); }
  }, [courseId]);
  useEffect(() => { void load(); }, [load]);

  const active = !!drafts?.some(d => d.status === 'writing' || d.status === 'rendering');
  useEffect(() => {
    if (!active) return;
    const t = window.setInterval(() => { void load(); }, 6000);
    return () => clearInterval(t);
  }, [active, load]);
  // when a video goes live the lesson now has a video: let the builder reload
  const published = drafts?.filter(d => d.status === 'published').length || 0;
  const [seenPublished, setSeenPublished] = useState<number | null>(null);
  useEffect(() => { if (drafts === null) return; if (seenPublished !== null && published > seenPublished) onChanged(); setSeenPublished(published); }, [published]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (openLessonId && drafts) { const d = drafts.find(x => x.lesson_id === openLessonId && x.status === 'review') || drafts.find(x => x.lesson_id === openLessonId && x.status === 'published'); if (d) setReview(d.id); } }, [openLessonId, drafts]);

  const latest = useMemo(() => new Map((drafts || []).map(d => [d.lesson_id, d])), [drafts]);
  const briefReady = !!brief && brief.missingRequired.length === 0;

  const refuse = (e: any) => {
    const missing = e?.detail?.missing as { question: string }[] | undefined;
    if (missing?.length) { setGate(missing.map(m => m.question)); return true; }
    return false;
  };
  const writeOne = async (lessonId: string) => {
    setBusy(lessonId);
    try { await post('/academy/video-drafts', { action: 'write', courseId, lessonId }); setGate(null); await load(); toast.success('Writing the script', onColab() ? COLAB_WAIT : 'It will be ready for your review in a few minutes. You can keep working.'); }
    catch (e) { if (!refuse(e)) toast.error('Could not start', errorText(e)); } finally { setBusy(''); }
  };
  const writeAll = async () => {
    setBusy('all');
    try {
      const r = await post<{ queued: number; skipped: { lessonId: string; why: string }[] }>('/academy/video-drafts', { action: 'write-all', courseId });
      setGate(null); await load();
      toast.success(`${r.queued} script${r.queued === 1 ? '' : 's'} being written`, r.skipped.length ? `${r.skipped.length} skipped: ${[...new Set(r.skipped.map(s => s.why))].join(', ')}.` : 'They appear below as they finish.');
    } catch (e) { if (!refuse(e)) toast.error('Could not start', errorText(e)); } finally { setBusy(''); }
  };
  const approveTicked = async () => {
    setBusy('approve');
    try {
      const r = await post<{ approved: number; refused: { why: string }[] }>('/academy/video-drafts', { action: 'approve', draftIds: [...ticked] });
      setTicked(new Set()); await load();
      toast.success(`${r.approved} approved`, r.refused.length ? `${r.refused.length} could not be approved: ${r.refused[0].why}.` : (onColab() ? COLAB_WAIT : 'The videos are being made. Each takes about 8 to 25 minutes.'));
    } catch (e) { toast.error('Not approved', errorText(e)); } finally { setBusy(''); }
  };

  if (review) {
    const d = drafts?.find(x => x.id === review);
    return <DraftReview draftId={review} lessonTitle={lessons.find(l => l.id === d?.lesson_id)?.title || 'Lesson'} onBack={() => setReview(null)} onChanged={() => { void load(); }} onOpen={id => setReview(id)} />;
  }
  if (error) return <p className="p-6 text-sm text-rose-700" role="alert">{error}</p>;
  if (!drafts) return <div className="p-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-slate-400" aria-label="Loading" /></div>;

  const writable = lessons.filter(l => textLength(l) >= MIN_TEXT && !['writing', 'review', 'approved', 'rendering', 'published'].includes(latest.get(l.id)?.status || ''));
  const inReview = [...latest.values()].filter(d => d.status === 'review');

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="px-4 sm:px-6 py-4 border-b border-slate-200 bg-slate-50">
        <p className="text-sm text-slate-700 max-w-3xl">The steps are: answer the questions, the AI writes each script, you read and change it, then you approve it and only then is the video made. Writing a script costs nothing extra; making a video takes about 8 to 25 minutes of cloud time, so it waits for your approval.</p>
        {!briefReady && (
          <p className="mt-3 flex flex-wrap items-center gap-2 text-sm text-amber-900"><TriangleAlert className="w-4 h-4" aria-hidden="true" /> Answer the required course questions before any script is written.
            <button type="button" onClick={onNeedBrief} className="font-medium text-indigo-700 underline underline-offset-2">Open the questions</button></p>
        )}
        {gate && (
          <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950" role="alert">
            <p className="font-medium">These questions still need an answer:</p>
            <ul className="mt-1 list-disc pl-5">{gate.map((q, i) => <li key={i}>{q}</li>)}</ul>
            <button type="button" onClick={onNeedBrief} className="mt-2 font-medium text-indigo-700 underline underline-offset-2">Answer them now</button>
          </div>
        )}
        <ScriptPackPanel courseId={courseId} modules={modules} onChanged={() => { void load(); }} />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" onClick={writeAll} disabled={!writable.length || busy === 'all' || !briefReady} className="min-h-[44px] inline-flex items-center gap-2 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium disabled:opacity-50">
            {busy === 'all' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <PenLine className="w-4 h-4" aria-hidden="true" />} Write scripts for {writable.length} lesson{writable.length === 1 ? '' : 's'}
          </button>
          {inReview.length > 0 && (
            <>
              <button type="button" onClick={() => setTicked(ticked.size === inReview.length ? new Set() : new Set(inReview.map(d => d.id)))} className="min-h-[44px] px-3 text-sm text-slate-700">{ticked.size === inReview.length ? 'Clear selection' : `Select the ${inReview.length} ready for review`}</button>
              <button type="button" onClick={approveTicked} disabled={!ticked.size || busy === 'approve'} className="min-h-[44px] inline-flex items-center gap-2 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-medium disabled:opacity-50">
                {busy === 'approve' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="w-4 h-4" aria-hidden="true" />} Approve {ticked.size || ''} selected
              </button>
            </>
          )}
        </div>
      </div>

      <ul className="flex-1 overflow-y-auto divide-y divide-slate-100">
        {lessons.map(l => {
          const d = latest.get(l.id), chars = textLength(l), st = STATUS_LABEL[d?.status || 'none'];
          const step = d ? jobs.get(d.id)?.progress?.step : undefined;
          const tooShort = chars < MIN_TEXT;
          return (
            <li key={l.id} className="px-4 sm:px-6 py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
              {d?.status === 'review' && <input type="checkbox" disabled={!!d.review?.pending} checked={ticked.has(d.id)} onChange={() => setTicked(t => { const n = new Set(t); n.has(d.id) ? n.delete(d.id) : n.add(d.id); return n; })} aria-label={`Select ${l.title} for approval`} className="w-5 h-5" />}
              <div className="min-w-0 flex-1 basis-56">
                <p className="text-sm font-medium text-slate-900 truncate">{l.title}{(() => { const t = lessonTextLevel(chars); return t.level === 'short' || t.level === 'very-short' ? <span title={t.hint} className={`ml-2 align-middle text-xs font-medium px-1.5 py-0.5 rounded ${t.level === 'very-short' ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-700'}`}>{t.label}</span> : null; })()}</p>
                <p className="text-xs text-slate-500 truncate">
                  {tooShort && !d ? 'Too little lesson text to write from yet' : d ? `Version ${d.version} · ${stamp(d.updated_at)}${d.review?.minutes ? ` · about ${d.review.minutes} min` : ''}${d.review?.flags?.length ? ` · ${d.review.flags.length} thing${d.review.flags.length === 1 ? '' : 's'} to look at` : ''}` : hasVideo(l) ? 'Already has a video' : `${chars.toLocaleString('en-US')} characters of lesson text`}
                </p>
              </div>
              <span className={`text-xs font-medium px-2 py-1 rounded-md ${TONE_CLASS[st.tone]}`}>{st.label}{(d?.status === 'writing' || d?.status === 'rendering') && step ? `: ${step}` : ''}</span>
              {d?.status === 'review' && d.review?.pending && <span className="text-xs font-medium px-2 py-1 rounded-md bg-sky-100 text-sky-900" title="The free AI reviewers were used up. The script is reviewed by itself later and can be approved after that.">Waiting for its review</span>}
              {(d?.status === 'writing' || d?.status === 'rendering') && <Loader2 className="w-4 h-4 animate-spin text-slate-400" aria-hidden="true" />}
              {d?.status === 'review' && <button type="button" onClick={() => setReview(d.id)} className="min-h-[40px] px-3 rounded-lg border border-slate-300 text-sm font-medium text-slate-800 hover:bg-slate-50">Review script</button>}
              {d?.status === 'published' && <button type="button" onClick={() => setReview(d.id)} className="min-h-[40px] inline-flex items-center gap-1 px-3 text-sm text-slate-700"><Play className="w-4 h-4" aria-hidden="true" /> Read or edit script</button>}
              {(!d || ['failed', 'rejected', 'published'].includes(d.status)) && !tooShort && (
                <button type="button" onClick={() => writeOne(l.id)} disabled={busy === l.id || !briefReady} className="min-h-[40px] px-3 rounded-lg text-sm font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-50">
                  {busy === l.id ? 'Starting…' : d?.status === 'published' ? 'Write a new version' : d ? 'Write again' : 'Write script'}
                </button>
              )}
              {d?.status === 'failed' && d.error && <p className="basis-full text-xs text-rose-700" role="alert">{d.error}</p>}
            </li>
          );
        })}
        {!lessons.length && <li className="p-6 text-sm text-slate-500">This course has no lessons yet.</li>}
      </ul>
    </div>
  );
}
