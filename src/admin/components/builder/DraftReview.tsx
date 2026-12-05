import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CheckCircle2, Loader2, MessageSquarePlus, RefreshCw, TriangleAlert, XCircle } from 'lucide-react';
import { adminFetch } from '../../hooks/useD1Query';
import { toast } from '../../../lib/toast';
import { MAX_COMMENT, MAX_NOTE, errorText, post, type DraftFull, type Scene } from './videoWorkflowApi';

const cardLine = (s: Scene) => {
  const d = (s.card?.data || {}) as Record<string, unknown>;
  const bits = Object.values(d).filter(v => typeof v === 'string').slice(0, 2) as string[];
  return bits.join(' · ');
};

/**
 * One script, scene by scene. The creator ticks the scenes they want changed, says what is wrong with each, and the AI rewrites ONLY those scenes.
 * Nothing is rendered (and nothing costs anything) until the script is approved.
 */
export function DraftReview({ draftId, lessonTitle, onBack, onChanged }: { draftId: string; lessonTitle: string; onBack: () => void; onChanged: () => void }) {
  const [d, setD] = useState<DraftFull | null>(null);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [comments, setComments] = useState<Record<number, string>>({});
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'' | 'regen' | 'approve' | 'reject'>('');

  useEffect(() => {
    let alive = true;
    setD(null); setPicked(new Set()); setComments({}); setNote('');
    adminFetch(`/academy/video-drafts?id=${encodeURIComponent(draftId)}`).then(r => { if (alive) setD(r as DraftFull); }).catch(e => alive && setError(errorText(e, 'The script could not be opened.')));
    return () => { alive = false; };
  }, [draftId]);

  const scenes = d?.script?.scenes || [];
  const notes = useMemo(() => new Map((d?.review?.scenes || []).map(r => [r.n, r])), [d]);
  const editable = d?.status === 'review';
  const withText = Object.entries(comments).filter(([i, t]) => t.trim() && picked.has(Number(i)));
  const canRegen = editable && (withText.length > 0 || note.trim().length > 0) && !busy;
  const toggle = (i: number) => setPicked(p => { const n = new Set(p); n.has(i) ? n.delete(i) : n.add(i); return n; });

  const regenerate = async () => {
    if (!d) return;
    setBusy('regen');
    try {
      const feedback = withText.map(([i, t]) => ({ scene: Number(i) + 1, ...(scenes[Number(i)]?.id ? { sceneId: scenes[Number(i)].id } : {}), text: t.trim() }));
      await post('/academy/video-drafts', { action: 'write', courseId: d.course_id, lessonId: d.lesson_id, basedOn: d.id, feedback, note: note.trim() });
      toast.success('Rewriting started', feedback.length ? `Only the ${feedback.length} scene${feedback.length === 1 ? '' : 's'} you commented on will change. The new version appears in a few minutes.` : 'A new version appears in a few minutes.');
      onChanged(); onBack();
    } catch (e) { toast.error('Could not start the rewrite', errorText(e)); } finally { setBusy(''); }
  };
  const approve = async () => {
    if (!d) return;
    setBusy('approve');
    try {
      await post('/academy/video-drafts', { action: 'approve', draftId: d.id });
      toast.success('Approved', 'The video is being made. This takes about 8 to 25 minutes.');
      onChanged(); onBack();
    } catch (e) { toast.error('Not approved', errorText(e)); } finally { setBusy(''); }
  };
  const reject = async () => {
    if (!d) return;
    setBusy('reject');
    try { await post('/academy/video-drafts', { action: 'reject', draftId: d.id, note: note.trim() || undefined }); toast.success('Script rejected'); onChanged(); onBack(); }
    catch (e) { toast.error('Could not reject', errorText(e)); } finally { setBusy(''); }
  };

  if (error) return <div className="p-6"><button type="button" onClick={onBack} className="text-sm text-indigo-700">Back</button><p className="mt-3 text-sm text-rose-700" role="alert">{error}</p></div>;
  if (!d) return <div className="p-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-slate-400" aria-label="Loading" /></div>;

  const r = d.review || {};
  const flags = r.flags || [];
  const objectives = d.plan?.objectives || [];
  const cov = new Map((r.lesson?.coverage || []).map(c => [c.objective, c]));

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="px-4 sm:px-6 py-3 border-b border-slate-200 flex flex-wrap items-center gap-x-4 gap-y-1">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1 min-h-[36px] text-sm text-slate-600 hover:text-slate-900"><ArrowLeft className="w-4 h-4" aria-hidden="true" /> All lessons</button>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-slate-900 truncate">{lessonTitle} <span className="font-normal text-slate-500">· version {d.version}</span></h3>
          <p className="text-xs text-slate-500">{scenes.length} scenes{r.minutes ? ` · about ${r.minutes} minutes` : ''}{r.overall ? ` · reviewer score ${r.overall} of 5` : ''}{r.revised ? ' · revised from an earlier version' : ''}</p>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4">
        {d.status !== 'review' && <p className="rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-700" role="status">This script is "{d.status}", so it can be read but not changed here.{d.error ? ` ${d.error}` : ''}</p>}

        {flags.length > 0 && (
          <section aria-label="Look at these first" className="rounded-xl border border-amber-200 bg-amber-50 p-3">
            <h4 className="text-sm font-semibold text-amber-950">Look at these first</h4>
            <ul className="mt-1 space-y-0.5 text-sm text-amber-950">{flags.map((f, i) => <li key={i} className="flex gap-2"><TriangleAlert className={`w-4 h-4 mt-0.5 shrink-0 ${f.level === 'warn' ? 'text-amber-700' : 'text-slate-400'}`} aria-hidden="true" />{f.text}</li>)}</ul>
          </section>
        )}

        {objectives.length > 0 && (
          <section aria-label="What the lesson teaches">
            <h4 className="text-sm font-semibold text-slate-900">What this video teaches</h4>
            <ol className="mt-1 space-y-0.5 text-sm text-slate-700 list-decimal pl-5">
              {objectives.map((o, i) => { const c = cov.get(i + 1); return <li key={i}>{o}{c && (!c.taught || !c.checked) ? <span className="ml-2 text-xs text-amber-800">{!c.taught ? 'not fully taught' : 'not checked by a question'}</span> : null}</li>; })}
            </ol>
            {r.lesson?.summary && <p className="mt-2 text-xs text-slate-600">Reviewer: {r.lesson.summary}</p>}
          </section>
        )}

        <section aria-label="Scenes">
          <div className="flex items-end justify-between gap-3">
            <h4 className="text-sm font-semibold text-slate-900">Scenes</h4>
            {editable && <p className="text-xs text-slate-500">Tick a scene, say what to change, then rewrite. Scenes you do not tick stay exactly as they are.</p>}
          </div>
          <ol className="mt-2 space-y-2">
            {scenes.map((s, i) => {
              const rv = notes.get(i + 1), on = picked.has(i);
              return (
                <li key={s.id || i} className={`rounded-xl border bg-white ${on ? 'border-indigo-500 ring-1 ring-indigo-500' : 'border-slate-200'}`}>
                  <div className="p-3 flex gap-3">
                    {editable && <input type="checkbox" checked={on} onChange={() => toggle(i)} aria-label={`Change scene ${i + 1}`} className="mt-1 w-5 h-5 shrink-0" />}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-slate-500 tabular-nums">Scene {i + 1}{s.card?.type ? ` · ${s.card.type}` : ''}{s.quiz ? ' · question' : ''}{rv?.min != null && rv.min <= 3 ? <span className="ml-2 text-amber-800">reviewer scored this low</span> : null}</p>
                      {s.narration && <p className="mt-0.5 text-sm text-slate-900 whitespace-pre-line">{s.narration}</p>}
                      {cardLine(s) && <p className="mt-1 text-xs text-slate-600">On screen: {cardLine(s)}</p>}
                      {s.quiz && (
                        <div className="mt-1 rounded-lg bg-slate-50 px-3 py-2 text-sm">
                          <p className="font-medium text-slate-900">{s.quiz.question}</p>
                          <ul className="mt-1 space-y-0.5">{(s.quiz.options || []).map((o, k) => <li key={k} className={k === s.quiz!.answer ? 'text-emerald-800' : 'text-slate-700'}>{k === s.quiz!.answer ? <CheckCircle2 className="inline w-3.5 h-3.5 mr-1" aria-label="Correct answer" /> : null}{o}</li>)}</ul>
                          {s.quiz.explanation && <p className="mt-1 text-xs text-slate-600">{s.quiz.explanation}</p>}
                        </div>
                      )}
                      {rv?.fix && <p className="mt-1 text-xs text-slate-600">Reviewer suggests: {rv.fix}</p>}
                    </div>
                  </div>
                  {editable && on && (
                    <div className="px-3 pb-3 pl-11">
                      <label htmlFor={`c-${i}`} className="sr-only">What should change in scene {i + 1}</label>
                      <textarea id={`c-${i}`} value={comments[i] || ''} onChange={e => setComments(c => ({ ...c, [i]: e.target.value }))} maxLength={MAX_COMMENT} rows={2} autoFocus
                        placeholder="What should change in this scene? For example: the example should be about a vendor contract."
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:border-indigo-600" />
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </section>

        {editable && (
          <section aria-label="Notes for the whole script">
            <label htmlFor="draft-note" className="text-sm font-semibold text-slate-900">A note for the whole script <span className="font-normal text-slate-500">(optional)</span></label>
            <textarea id="draft-note" value={note} onChange={e => setNote(e.target.value)} maxLength={MAX_NOTE} rows={2} placeholder="For example: make the tone a little warmer." className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:border-indigo-600" />
          </section>
        )}
      </div>

      {editable && (
        <div className="px-4 sm:px-6 py-3 border-t border-slate-200 bg-white flex flex-wrap items-center gap-2 justify-between">
          <p className="text-sm text-slate-600 tabular-nums" aria-live="polite">{picked.size} scene{picked.size === 1 ? '' : 's'} ticked{withText.length !== picked.size && picked.size ? `, ${picked.size - withText.length} with no comment yet` : ''}</p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={reject} disabled={!!busy} className="min-h-[44px] inline-flex items-center gap-1.5 px-3 rounded-lg text-sm text-slate-700 hover:bg-slate-100 disabled:opacity-50">{busy === 'reject' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <XCircle className="w-4 h-4" aria-hidden="true" />} Reject</button>
            <button type="button" onClick={regenerate} disabled={!canRegen} className="min-h-[44px] inline-flex items-center gap-1.5 px-4 rounded-lg border border-indigo-600 text-indigo-700 text-sm font-medium disabled:opacity-50 disabled:border-slate-300 disabled:text-slate-500">
              {busy === 'regen' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : withText.length ? <RefreshCw className="w-4 h-4" aria-hidden="true" /> : <MessageSquarePlus className="w-4 h-4" aria-hidden="true" />} Rewrite {withText.length ? `${withText.length} scene${withText.length === 1 ? '' : 's'}` : 'with my note'}
            </button>
            <button type="button" onClick={approve} disabled={!!busy} className="min-h-[44px] inline-flex items-center gap-1.5 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-medium disabled:opacity-50">
              {busy === 'approve' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="w-4 h-4" aria-hidden="true" />} Approve and make the video
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
