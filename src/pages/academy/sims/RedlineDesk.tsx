import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, Clock, Lightbulb, Loader2, Mail, Pencil, ShieldAlert, X } from 'lucide-react';
import { academyAPI } from '../../../academy/api';
import { toast } from '../../../lib/toast';
import type { Decision, RedlineAction, SimMode } from '../../../../functions/api/academy/_simEngine';
import { RedlineResults } from './RedlineResults';
import { ACTION_LABEL, type AttemptView } from './simShared';
const ACTION_HELP: Record<RedlineAction, string> = {
  accept: 'The clause is within the playbook.',
  revise: 'Replace it with a playbook fallback.',
  strike: 'Delete the clause entirely.',
  escalate: 'Outside what you may agree. Send it to the General Counsel.',
};
const ACTION_TONE: Record<RedlineAction, string> = {
  accept: 'bg-emerald-50 text-emerald-800 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900',
  revise: 'bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900',
  strike: 'bg-rose-50 text-rose-800 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900',
  escalate: 'bg-violet-50 text-violet-800 ring-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:ring-violet-900',
};

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function RedlineDeskComponent() {
  const { missionId = '' } = useParams();
  const [params] = useSearchParams();
  const mode: SimMode = params.get('mode') === 'assessment' ? 'assessment' : 'practice';
  const queryClient = useQueryClient();
  const [view, setView] = useState<AttemptView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [startKey, setStartKey] = useState(0);

  useEffect(() => {
    let live = true;
    setView(null); setLoadError(null);
    academyAPI.sims.start(missionId, mode)
      .then((v: AttemptView) => { if (live) setView(v); })
      .catch((e: Error) => { if (live) setLoadError(e.message || 'Could not open this mission'); });
    return () => { live = false; };
  }, [missionId, mode, startKey]);

  const restart = () => { window.scrollTo(0, 0); queryClient.invalidateQueries({ queryKey: ['academy', 'sims'] }); setStartKey(k => k + 1); };

  if (loadError) return (
    <div className="pt-24 pb-16 min-h-screen page-frame mx-auto max-w-xl text-center">
      <p className="text-slate-700 dark:text-slate-300">{loadError}</p>
      <Link to="/practice" className="mt-4 inline-block text-sm underline underline-offset-2">Back to the simulator</Link>
    </div>
  );
  if (!view) return <div className="pt-32 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-slate-500" aria-label="Loading mission" /></div>;

  if (view.attempt.status === 'submitted' && view.report) {
    return <RedlineResults view={view} onRetry={restart} />;
  }
  return <Desk view={view} setView={setView} />;
}

function Desk({ view, setView }: { view: AttemptView; setView: (v: AttemptView) => void }) {
  const { mission, attempt, decisions, hints } = view;
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string>(() => mission.clauses.find(c => !decisions[c.id])?.id || mission.clauses[0].id);
  const [briefOpen, setBriefOpen] = useState(() => Object.keys(decisions).length === 0);
  const [saving, setSaving] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

  const elapsed = Math.max(0, Math.round((now - Date.parse(attempt.startedAt)) / 1000));
  const overTime = elapsed > mission.minutes * 60;
  const decided = mission.clauses.filter(c => decisions[c.id]).length;
  const clause = mission.clauses.find(c => c.id === selectedId)!;
  const topic = mission.world.playbook.find(t => t.id === clause.topicId);
  const saved = decisions[clause.id];

  const [action, setAction] = useState<RedlineAction | null>(saved?.action ?? null);
  const [fallbackId, setFallbackId] = useState<string>(saved?.fallbackId ?? '');
  const [note, setNote] = useState(saved?.note ?? '');
  useEffect(() => {
    const d = view.decisions[selectedId];
    setAction(d?.action ?? null); setFallbackId(d?.fallbackId ?? ''); setNote(d?.note ?? '');
  }, [selectedId]); // eslint-disable-line react-hooks/exhaustive-deps
  // On a phone the decision panel opens under the clause, so keep that clause in view as the reviewer moves on.
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    if (window.innerWidth < 1024) document.getElementById(`clause-${selectedId}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [selectedId]);

  const nextUndecided = (after: string, ds: Record<string, Decision>) => {
    const i = mission.clauses.findIndex(c => c.id === after);
    const order = [...mission.clauses.slice(i + 1), ...mission.clauses.slice(0, i)];
    return order.find(c => !ds[c.id])?.id ?? null;
  };

  const record = async (events: unknown[]) => {
    setSaving(true);
    try {
      const res = await academyAPI.sims.record(attempt.id, events) as { decisions: Record<string, Decision>; hints: Record<string, string> };
      setView({ ...view, decisions: res.decisions, hints: res.hints });
      return res;
    } catch (e: any) {
      toast.error(e?.message || 'Could not save that. Try again.');
      return null;
    } finally { setSaving(false); }
  };

  const save = async () => {
    if (!action) return;
    if (action === 'revise' && !fallbackId) { toast.error('Pick the fallback wording to propose.'); return; }
    const decision: Decision = { action, ...(action === 'revise' ? { fallbackId } : {}), ...(note.trim() ? { note: note.trim() } : {}) };
    const res = await record([{ type: 'decide', clauseId: clause.id, decision }]);
    if (res) { const next = nextUndecided(clause.id, res.decisions); if (next) setSelectedId(next); }
  };

  const submit = async () => {
    setSaving(true);
    try {
      const v = await academyAPI.sims.submit(attempt.id) as AttemptView;
      queryClient.invalidateQueries({ queryKey: ['academy', 'sims'] });
      window.scrollTo(0, 0);
      setView(v);
    } catch (e: any) { toast.error(e?.message || 'Could not submit. Try again.'); }
    finally { setSaving(false); setConfirmSubmit(false); }
  };

  const panel = (
          <section className="rounded-card border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900" aria-label="Your decision">
            <p className="text-xs text-slate-500">Clause {clause.number} of {mission.clauses.length}</p>
            <h2 className="mt-0.5 font-medium text-slate-900 dark:text-white">{clause.heading}</h2>

            {topic && (
              <div className="mt-4 rounded-control bg-slate-50 p-3 text-sm dark:bg-slate-800/60">
                <p className="text-xs font-medium text-slate-500">Playbook: {topic.title}</p>
                <p className="mt-1 text-slate-700 dark:text-slate-300">{topic.standard}</p>
                <p className="mt-2 text-xs text-slate-500"><ShieldAlert className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />{topic.escalate}</p>
              </div>
            )}

            <fieldset className="mt-4">
              <legend className="text-sm font-medium text-slate-900 dark:text-white">Your call</legend>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {(Object.keys(ACTION_LABEL) as RedlineAction[]).map(a => (
                  <button key={a} type="button" onClick={() => setAction(a)} aria-pressed={action === a} title={ACTION_HELP[a]}
                    className={`min-h-[44px] rounded-control border px-3 text-sm font-medium transition-colors ${action === a ? `ring-2 ${ACTION_TONE[a]} border-transparent` : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'}`}>
                    {ACTION_LABEL[a]}
                  </button>
                ))}
              </div>
              {action && <p className="mt-2 text-xs text-slate-500">{ACTION_HELP[action]}</p>}
            </fieldset>

            {action === 'revise' && topic && (
              <fieldset className="mt-4">
                <legend className="text-sm font-medium text-slate-900 dark:text-white">Propose this wording</legend>
                <div className="mt-2 space-y-2">
                  {topic.fallbacks.map(f => (
                    <label key={f.id} className={`flex cursor-pointer gap-2 rounded-control border p-3 text-sm ${fallbackId === f.id ? 'border-slate-900 dark:border-white' : 'border-slate-200 dark:border-slate-700'}`}>
                      <input type="radio" name="fallback" value={f.id} checked={fallbackId === f.id} onChange={() => setFallbackId(f.id)} className="mt-0.5" />
                      <span className="text-slate-700 dark:text-slate-300">{f.text}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}

            <label className="mt-4 block text-sm">
              <span className="font-medium text-slate-900 dark:text-white">Note to the other side or the GC</span> <span className="text-slate-500">(optional)</span>
              <textarea value={note} onChange={e => setNote(e.target.value)} maxLength={600} rows={2}
                className="mt-1 w-full rounded-control border border-slate-200 bg-white p-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white" placeholder="Why you made this call" />
            </label>

            {hints[clause.id] && (
              <p className="mt-3 rounded-control bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200"><Lightbulb className="mr-1 inline h-4 w-4" aria-hidden="true" />{hints[clause.id]}</p>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button onClick={save} disabled={!action || saving} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-control bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-40 dark:bg-white dark:text-slate-900">
                {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Check className="h-4 w-4" aria-hidden="true" />}{saved ? 'Update decision' : 'Save and next'}
              </button>
              {saved && (
                <button onClick={() => record([{ type: 'clear', clauseId: clause.id }]).then(r => { if (r) { setAction(null); setFallbackId(''); setNote(''); } })} disabled={saving}
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-control px-3 text-sm text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"><X className="h-4 w-4" aria-hidden="true" />Clear</button>
              )}
              {attempt.mode === 'practice' && !hints[clause.id] && (
                <button onClick={() => record([{ type: 'hint', clauseId: clause.id }])} disabled={saving} title="A hint halves the credit for this clause"
                  className="ml-auto inline-flex min-h-[44px] items-center gap-1 rounded-control px-3 text-sm text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"><Lightbulb className="h-4 w-4" aria-hidden="true" />Hint</button>
              )}
            </div>
            {saved && <p className="mt-3 text-xs text-slate-500"><Pencil className="mr-1 inline h-3 w-3" aria-hidden="true" />Saved as {ACTION_LABEL[saved.action]}{saved.fallbackId ? ' with a fallback' : ''}. You can change it until you submit.</p>}
          </section>
  );

  return (
    <div className="pt-20 pb-16 min-h-screen bg-surface-50 dark:bg-surface-950">
      <Helmet><title>{mission.title} | SpotCLM Academy</title></Helmet>

      <div className="sticky top-[52px] sm:top-16 z-20 border-b border-slate-200 bg-white/90 backdrop-blur dark:border-slate-800 dark:bg-slate-950/90">
        <div className="page-frame mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-2 py-3 sm:gap-x-6">
          <Link to="/practice" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900 dark:hover:text-white"><ArrowLeft className="h-4 w-4" aria-hidden="true" /><span className="sr-only sm:not-sr-only">Simulator</span></Link>
          <div className="hidden min-w-0 flex-1 sm:block">
            <p className="truncate font-medium text-slate-900 dark:text-white">{mission.title}</p>
            <p className="truncate text-xs text-slate-500">{mission.world.company} · {attempt.mode === 'assessment' ? 'Assessment: no hints' : 'Practice: hints available'}</p>
          </div>
          <span className={`inline-flex items-center gap-1 text-sm tabular ${overTime ? 'text-amber-700 dark:text-amber-400' : 'text-slate-600 dark:text-slate-400'}`} title={`Suggested time: ${mission.minutes} minutes`}>
            <Clock className="h-4 w-4" aria-hidden="true" />{clock(elapsed)} / {mission.minutes}:00
          </span>
          <span className="text-sm text-slate-600 dark:text-slate-400"><span className="tabular text-slate-900 dark:text-white">{decided}</span>/{mission.clauses.length}<span className="hidden sm:inline"> decided</span></span>
          <button onClick={() => setConfirmSubmit(true)} disabled={saving} className="ml-auto min-h-[40px] rounded-control bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-50 dark:bg-white dark:text-slate-900">Submit<span className="hidden sm:inline"> review</span></button>
        </div>
        {confirmSubmit && (
          <div className="border-t border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900">
            <div className="page-frame mx-auto flex max-w-7xl flex-wrap items-center gap-3 py-3 text-sm">
              <span className="flex-1 text-slate-700 dark:text-slate-300">
                {decided < mission.clauses.length ? `${mission.clauses.length - decided} clauses are not decided yet. They will count as accepted. ` : ''}Submit now? You can't change decisions after this.
              </span>
              <button onClick={() => setConfirmSubmit(false)} className="min-h-[36px] rounded-control px-3 text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white">Keep reviewing</button>
              <button onClick={submit} disabled={saving} className="min-h-[36px] rounded-control bg-slate-900 px-3 font-medium text-white disabled:opacity-50 dark:bg-white dark:text-slate-900">{saving ? 'Scoring…' : 'Submit and see my score'}</button>
            </div>
          </div>
        )}
      </div>

      <div className="page-frame mx-auto mt-6 grid max-w-7xl gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="min-w-0">
          <section className="rounded-card border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <button onClick={() => setBriefOpen(o => !o)} aria-expanded={briefOpen} className="flex w-full items-center gap-2 px-5 py-3 text-left text-sm font-medium text-slate-900 dark:text-white">
              <Mail className="h-4 w-4 text-slate-500" aria-hidden="true" />Request from the business<span className="ml-auto text-xs font-normal text-slate-500">{briefOpen ? 'Hide' : 'Show'}</span>
            </button>
            {briefOpen && (
              <div className="border-t border-slate-100 px-5 py-4 text-sm dark:border-slate-800">
                <p className="text-slate-700 dark:text-slate-300">{mission.brief}</p>
                <p className="mt-3 text-slate-500">{mission.world.reviewer} {mission.world.about}</p>
              </div>
            )}
          </section>

          <article className="mt-4 rounded-card border border-slate-200 bg-white px-5 py-6 sm:px-8 dark:border-slate-800 dark:bg-slate-900">
            <h1 className="text-center font-serif text-lg font-medium text-slate-900 dark:text-white">{mission.documentTitle}</h1>
            <ol className="mt-6 space-y-2">
              {mission.clauses.map(c => {
                const d = decisions[c.id];
                const active = c.id === selectedId;
                return (
                  <li key={c.id} id={`clause-${c.id}`} className="scroll-mt-40">
                    <button onClick={() => setSelectedId(c.id)} aria-current={active ? 'true' : undefined}
                      className={`w-full rounded-control border px-4 py-3 text-left transition-colors ${active ? 'border-slate-900 bg-slate-50 dark:border-white dark:bg-slate-800' : 'border-transparent hover:border-slate-200 hover:bg-slate-50 dark:hover:border-slate-700 dark:hover:bg-slate-800/60'}`}>
                      <span className="flex items-center gap-2">
                        <span className="text-sm font-medium text-slate-900 dark:text-white">{c.number}. {c.heading}</span>
                        {d && <span className={`ml-auto rounded-full px-2 py-0.5 text-xs ring-1 ${ACTION_TONE[d.action]}`}>{ACTION_LABEL[d.action]}</span>}
                      </span>
                      <span className={`mt-1 block font-serif text-[15px] leading-relaxed text-slate-700 dark:text-slate-300 ${d?.action === 'strike' ? 'line-through decoration-rose-500/70' : ''}`}>{c.text}</span>
                    </button>
                    {active && <div className="mt-2 lg:hidden">{panel}</div>}
                  </li>
                );
              })}
            </ol>
          </article>
        </div>

        <aside className="hidden lg:block lg:sticky lg:top-40 lg:max-h-[calc(100vh-11rem)] lg:overflow-y-auto">
          {panel}
        </aside>
      </div>
    </div>
  );
}
