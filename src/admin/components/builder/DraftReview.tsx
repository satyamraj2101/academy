import { COLAB_WAIT, onColab } from '../../modalAccount';
import { REASONS } from '../../../../functions/api/admin/academy/_memory';
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CheckCircle2, Loader2, MessageSquarePlus, Pencil, RefreshCw, Save, XCircle } from 'lucide-react';
import { adminFetch } from '../../hooks/useD1Query';
import { toast } from '../../../lib/toast';
import { MAX_COMMENT, MAX_NOTE, errorText, post, type DraftFull, type Flag, type Scene } from './videoWorkflowApi';
import { ReviewWarnings } from './ReviewWarnings';
import type { Issue } from './reviewIssues';
import { SceneEditor } from './SceneEditor';
import { LanguagesPanel } from './LanguagesPanel';
import type { SceneEdit } from '../../../../functions/api/admin/academy/_scriptEdit';

const cardLine = (s: Scene) => {
  const d = (s.card?.data || {}) as Record<string, unknown>;
  const bits = Object.values(d).filter(v => typeof v === 'string').slice(0, 2) as string[];
  return bits.join(' · ');
};

/**
 * One script, scene by scene. The creator ticks the scenes they want changed, says what is wrong with each, and the AI rewrites ONLY those scenes.
 * This works before the video is made and after it is live: rewriting a published script makes a new version, and the live video stays.
 * Nothing is rendered (and nothing costs anything) until the script is approved.
 */
export function DraftReview({ draftId, lessonTitle, onBack, onChanged, onOpen }: { draftId: string; lessonTitle: string; onBack: () => void; onChanged: () => void; onOpen?: (draftId: string) => void }) {
  const [d, setD] = useState<DraftFull | null>(null);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [comments, setComments] = useState<Record<number, string>>({});
  const [note, setNote] = useState('');
  const [reasons, setReasons] = useState<Set<string>>(new Set());     // one-tap reasons for a rejection: kept as course memory and told to the AI for this lesson
  const [busy, setBusy] = useState<'' | 'regen' | 'approve' | 'reject' | 'save'>('');
  const [edits, setEdits] = useState<Record<string, SceneEdit>>({});
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [problems, setProblems] = useState<string[]>([]);

  useEffect(() => {
    let alive = true;
    setD(null); setPicked(new Set()); setComments({}); setNote(''); setReasons(new Set()); setEdits({}); setOpen(new Set()); setProblems([]);
    adminFetch(`/academy/video-drafts?id=${encodeURIComponent(draftId)}`).then(r => { if (alive) setD(r as DraftFull); }).catch(e => alive && setError(errorText(e, 'The script could not be opened.')));
    return () => { alive = false; };
  }, [draftId]);

  const scenes = d?.script?.scenes || [];
  const notes = useMemo(() => new Map((d?.review?.scenes || []).map(r => [r.n, r])), [d]);
  const editable = d?.status === 'review';
  const withText = Object.entries(comments).filter(([i, t]) => t.trim() && picked.has(Number(i)));
  const canEdit = d?.status === 'review' || d?.status === 'published';
  const sceneLevel = d?.parts !== null;            // a draft made by import (or by the older maker) can only be rewritten whole
  const canRegen = canEdit && (withText.length > 0 || note.trim().length > 0) && !busy;
  const editedIds = Object.keys(edits).filter(k => JSON.stringify(edits[k]) !== '{}');
  const toggleEdit = (id: string) => setOpen(o => { const n = new Set(o); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggle = (i: number) => setPicked(p => { const n = new Set(p); n.has(i) ? n.delete(i) : n.add(i); return n; });

  const sceneComment = (i: number, text: string) => ({ scene: i + 1, ...(scenes[i]?.id ? { sceneId: scenes[i].id } : {}), text: text.trim().slice(0, MAX_COMMENT) });
  const write = async (feedback: ReturnType<typeof sceneComment>[], forAll: string) => {
    if (!d) return;
    setBusy('regen');
    try {
      await post('/academy/video-drafts', { action: 'write', courseId: d.course_id, lessonId: d.lesson_id, basedOn: d.id, feedback, note: forAll.trim().slice(0, MAX_NOTE) });
      toast.success('Rewriting started', feedback.length ? `Only the ${feedback.length} scene${feedback.length === 1 ? '' : 's'} you commented on will change. The new version appears in a few minutes.` : 'A new version appears in a few minutes.');
      onChanged(); onBack();
    } catch (e) { toast.error('Could not start the rewrite', errorText(e)); } finally { setBusy(''); }
  };
  const regenerate = () => write(withText.map(([i, t]) => sceneComment(Number(i), t)), note);

  // A warning's ready prompt: sent as it is, or placed on its scenes (or in the note) for the creator to change first.
  const join = (old: string | undefined, add: string, max: number) => (old?.includes(add) ? old : [old?.trim(), add].filter(Boolean).join(' ')).slice(0, max);
  const sendIssue = (issue: Issue) => {
    if (sceneLevel && issue.targets.length) void write(issue.targets.map(t => sceneComment(t.n - 1, t.prompt)), '');
    else void write([], issue.notePrompt || issue.targets.map(t => `Scene ${t.n}: ${t.prompt}`).join(' '));
  };
  const placeIssue = (issue: Issue) => {
    if (sceneLevel && issue.targets.length) {
      setPicked(p => new Set([...p, ...issue.targets.map(t => t.n - 1)]));
      setComments(c => ({ ...c, ...Object.fromEntries(issue.targets.map(t => [t.n - 1, join(c[t.n - 1], t.prompt, MAX_COMMENT)])) }));
      toast.success('Added to the scenes', 'Read or change each comment, then press Rewrite at the bottom.');
    } else {
      setNote(n => join(n, issue.notePrompt || issue.targets.map(t => `Scene ${t.n}: ${t.prompt}`).join(' '), MAX_NOTE));
      toast.success('Added to the note', 'It is at the end of the page. Read or change it, then press Rewrite.');
    }
  };
  const dismiss = async (flag: Flag, dismissed: boolean) => {
    if (!d) return;
    try {
      let reason: string | undefined;
      if (dismissed) {
        // Q10: going past a flag needs a reason; it is kept and shown on the lesson
        reason = (window.prompt('Why is it fine to leave this as it is? (kept on the lesson)') || '').trim();
        if (reason.length < 5) { toast.error('A reason is needed', 'Write a few words on why it is fine.'); return; }
      }
      const r = await post<{ dismissed: string[] }>('/academy/video-drafts', { action: 'dismiss', draftId: d.id, text: flag.text, dismissed, ...(reason ? { reason } : {}) });
      setD(x => (x ? { ...x, review: { ...x.review, dismissed: r.dismissed } } : x));
    } catch (e) { toast.error('Could not save that', errorText(e)); }
  };
  const saveEdits = async () => {
    if (!d) return;
    setBusy('save'); setProblems([]);
    try {
      const r = await post<{ changed: number; draftId: string; newVersion?: boolean }>('/academy/video-drafts', { action: 'edit', draftId: d.id, scenes: Object.fromEntries(editedIds.map(k => [k, edits[k]])) });
      if (!r.changed) { toast.success('Nothing changed'); return; }
      toast.success(r.newVersion ? 'Saved as a new version' : 'Changes saved', r.newVersion ? 'The video students watch is not touched until you approve this version and the video is made again.' : `${r.changed} scene${r.changed === 1 ? '' : 's'} changed.`);
      onChanged();
      if (r.newVersion && onOpen) onOpen(r.draftId);
      else { setEdits({}); setOpen(new Set()); const fresh = await adminFetch(`/academy/video-drafts?id=${encodeURIComponent(d.id)}`); setD(fresh as DraftFull); }
    } catch (e: any) {
      if (Array.isArray(e?.detail?.problems)) setProblems(e.detail.problems);
      else toast.error('Not saved', errorText(e));
    } finally { setBusy(''); }
  };
  const approve = async () => {
    if (!d) return;
    setBusy('approve');
    try {
      await post('/academy/video-drafts', { action: 'approve', draftId: d.id });
      toast.success('Approved', onColab() ? COLAB_WAIT : 'The video is being made. This takes about 8 to 25 minutes.');
      onChanged(); onBack();
    } catch (e) { toast.error('Not approved', errorText(e)); } finally { setBusy(''); }
  };
  const reject = async () => {
    if (!d) return;
    setBusy('reject');
    try { await post('/academy/video-drafts', { action: 'reject', draftId: d.id, note: note.trim() || undefined, tags: [...reasons] }); toast.success('Script rejected'); onChanged(); onBack(); }
    catch (e) { toast.error('Could not reject', errorText(e)); } finally { setBusy(''); }
  };

  if (error) return <div className="p-6"><button type="button" onClick={onBack} className="text-sm text-indigo-700">Back</button><p className="mt-3 text-sm text-rose-700" role="alert">{error}</p></div>;
  if (!d) return <div className="p-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-slate-400" aria-label="Loading" /></div>;

  const r = d.review || {};
  const objectives = d.plan?.objectives || [];
  const cov = new Map((r.lesson?.coverage || []).map(c => [c.objective, c]));

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="px-4 sm:px-6 py-3 border-b border-slate-200 flex flex-wrap items-center gap-x-4 gap-y-1">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1 min-h-[36px] text-sm text-slate-600 hover:text-slate-900"><ArrowLeft className="w-4 h-4" aria-hidden="true" /> All lessons</button>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-slate-900 truncate">{lessonTitle} <span className="font-normal text-slate-500">· version {d.version}</span></h3>
          <p className="text-xs text-slate-500">{scenes.length} scenes{r.minutes ? ` · about ${r.minutes} minutes` : ''}{r.overall ? ` · reviewer score ${r.overall} of 5` : ''}{r.revised ? ' · revised from an earlier version' : ''}</p>
          {r.stats && <p className="text-xs text-slate-500" title="What writing and reviewing this script took. The cost is at the providers' list prices; the free tiers cost nothing.">Made with {r.stats.calls} AI calls{r.stats.failedCalls ? ` (${r.stats.failedCalls} refused or failed and retried)` : ''} in {Math.round(r.stats.seconds / 60 * 10) / 10} min{Object.keys(r.stats.byModel || {}).length ? ` · ${Object.keys(r.stats.byModel).length} model${Object.keys(r.stats.byModel).length === 1 ? '' : 's'}` : ''}{r.stats.listUsd ? ` · about $${r.stats.listUsd.toFixed(2)} at list price` : ' · free tier'}</p>}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4">
        {d.status !== 'review' && d.status !== 'published' && <p className="rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-700" role="status">This script is "{d.status}", so it can be read but not changed here.{d.error ? ` ${d.error}` : ''}</p>}
        {d.status === 'published' && <p className="rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-700" role="status">This is the script of the video students watch. A rewrite or an edit saves a new version for review; the live video stays as it is until you approve the new version and it is made again.</p>}
        {canEdit && !sceneLevel && <p className="rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-700" role="status">Single scenes of this script cannot be rewritten by AI. Use the note at the end to rewrite the whole script, or edit the words by hand.</p>}

        {editable && r.pending && (
          <p className="rounded-lg bg-sky-50 border border-sky-200 px-3 py-2 text-sm text-sky-900" role="status">
            This script is waiting for its review: the free AI reviewers were used up when it was written{r.retryAt ? ` and start again about ${new Date(r.retryAt).toISOString().slice(0, 16).replace('T', ' ')} UTC` : ''}. It is reviewed by itself, this page then updates, and only after that can it be approved. You can read and edit it meanwhile.
          </p>
        )}
        <ReviewWarnings draft={d} scenes={scenes} canSend={canEdit} sceneLevel={sceneLevel} pending={withText.length > 0 || note.trim().length > 0 || editedIds.length > 0}
          busy={!!busy} onPlace={placeIssue} onSend={sendIssue} onDismiss={(f, v) => void dismiss(f, v)} />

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
            {canEdit && sceneLevel && <p className="text-xs text-slate-500">Tick a scene, say what to change, then rewrite. Scenes you do not tick stay exactly as they are.</p>}
          </div>
          <ol className="mt-2 space-y-2">
            {scenes.map((s, i) => {
              const rv = notes.get(i + 1), on = picked.has(i);
              return (
                <li key={s.id || i} className={`rounded-xl border bg-white ${on ? 'border-indigo-500 ring-1 ring-indigo-500' : 'border-slate-200'}`}>
                  <div className="p-3 flex gap-3">
                    {canEdit && sceneLevel && <input type="checkbox" checked={on} onChange={() => toggle(i)} aria-label={`Change scene ${i + 1}`} className="mt-1 w-5 h-5 shrink-0" />}
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 tabular-nums">Scene {i + 1}{s.card?.type ? ` · ${s.card.type}` : ''}{s.quiz ? ' · question' : ''}{rv?.min != null && rv.min <= 3 ? <span className="text-amber-800">reviewer scored this low</span> : null}
                        {canEdit && s.id && <button type="button" onClick={() => toggleEdit(s.id!)} aria-expanded={open.has(s.id)} aria-label={`Edit the words of scene ${i + 1}`} className="ml-auto inline-flex items-center gap-1 min-h-[32px] px-2 rounded-md text-indigo-700 hover:bg-indigo-50"><Pencil className="w-3.5 h-3.5" aria-hidden="true" /> {open.has(s.id) ? 'Close' : 'Edit the words'}{edits[s.id] && JSON.stringify(edits[s.id]) !== '{}' ? ' (changed)' : ''}</button>}</p>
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
                      {canEdit && s.id && open.has(s.id) && <SceneEditor scene={s as Scene & Record<string, any>} index={i} edit={edits[s.id] || {}} onChange={e => setEdits(x => ({ ...x, [s.id!]: e }))} />}
                    </div>
                  </div>
                  {canEdit && sceneLevel && on && (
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

        {d.status === 'published' && <LanguagesPanel lessonId={d.lesson_id} />}

        {canEdit && (
          <section aria-label="Notes for the whole script">
            <label htmlFor="draft-note" className="text-sm font-semibold text-slate-900">A note for the whole script <span className="font-normal text-slate-500">(optional)</span></label>
            {editable && (
              <div className="mt-1 mb-2" role="group" aria-label="Why would you reject this script?">
                <p className="text-xs text-slate-500 mb-1">Rejecting it? Tap the reasons. They are kept for the course, and the AI is told them the next time it writes this lesson.</p>
                <div className="flex flex-wrap gap-1.5">
                  {REASONS.map(r => (
                    <button key={r.key} type="button" aria-pressed={reasons.has(r.key)} onClick={() => setReasons(prev => { const n = new Set(prev); if (n.has(r.key)) n.delete(r.key); else if (n.size < 4) n.add(r.key); return n; })}
                      className={`min-h-[36px] px-3 rounded-full text-xs border ${reasons.has(r.key) ? 'bg-rose-50 border-rose-300 text-rose-900' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'}`}>{r.label}</button>
                  ))}
                </div>
              </div>
            )}
            <textarea id="draft-note" value={note} onChange={e => setNote(e.target.value)} maxLength={MAX_NOTE} rows={2} placeholder="For example: make the tone a little warmer." className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:border-indigo-600" />
          </section>
        )}
      </div>

      {problems.length > 0 && <ul role="alert" className="px-4 sm:px-6 py-2 border-t border-rose-200 bg-rose-50 space-y-0.5 text-sm text-rose-800">{problems.map(p => <li key={p}>{p}</li>)}</ul>}
      {canEdit && (
        <div className="px-4 sm:px-6 py-3 border-t border-slate-200 bg-white flex flex-wrap items-center gap-2 justify-between">
          <p className="text-sm text-slate-600 tabular-nums" aria-live="polite">{sceneLevel ? `${picked.size} scene${picked.size === 1 ? '' : 's'} ticked${withText.length !== picked.size && picked.size ? `, ${picked.size - withText.length} with no comment yet` : ''}` : ''}{sceneLevel && editedIds.length ? ' · ' : ''}{editedIds.length ? `${editedIds.length} scene${editedIds.length === 1 ? '' : 's'} edited by hand` : ''}</p>
          <div className="flex flex-wrap items-center gap-2">
            {editedIds.length > 0 && <button type="button" onClick={() => void saveEdits()} disabled={!!busy} className="min-h-[44px] inline-flex items-center gap-1.5 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium disabled:opacity-50">{busy === 'save' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Save className="w-4 h-4" aria-hidden="true" />} {editable ? 'Save my edits' : 'Save as a new version'}</button>}
            {editable && <button type="button" onClick={reject} disabled={!!busy} className="min-h-[44px] inline-flex items-center gap-1.5 px-3 rounded-lg text-sm text-slate-700 hover:bg-slate-100 disabled:opacity-50">{busy === 'reject' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <XCircle className="w-4 h-4" aria-hidden="true" />} Reject</button>}
            <button type="button" onClick={() => void regenerate()} disabled={!canRegen} className="min-h-[44px] inline-flex items-center gap-1.5 px-4 rounded-lg border border-indigo-600 text-indigo-700 text-sm font-medium disabled:opacity-50 disabled:border-slate-300 disabled:text-slate-500">
              {busy === 'regen' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : withText.length ? <RefreshCw className="w-4 h-4" aria-hidden="true" /> : <MessageSquarePlus className="w-4 h-4" aria-hidden="true" />} Rewrite {withText.length ? `${withText.length} scene${withText.length === 1 ? '' : 's'}` : 'with my note'}
            </button>
            {editable && <button type="button" onClick={approve} disabled={!!busy || !!r.pending} title={r.pending ? 'Waiting for the script\'s review' : undefined} className="min-h-[44px] inline-flex items-center gap-1.5 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-medium disabled:opacity-50">
              {busy === 'approve' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="w-4 h-4" aria-hidden="true" />} Approve and make the video
            </button>}
          </div>
        </div>
      )}
    </div>
  );
}
