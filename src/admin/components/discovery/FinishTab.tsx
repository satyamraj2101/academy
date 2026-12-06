import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Circle, Loader2 } from 'lucide-react';
import { toast } from '../../../lib/toast';
import { discoveryApi, parseError, lessonsOf, type DiscoveryDoc, type PlanCompare, type Readiness } from './discoveryApi';
import { PlanPanel } from './PlanPanel';
import { BTN_PRIMARY, CARD, Chip, Meter } from './ui';

interface Props {
  id: string; doc: DiscoveryDoc; ready: Readiness; status: string; courseId: string | null;
  flush: () => Promise<boolean>; version: () => number; reload: () => Promise<void>; onOpenOutline: () => void;
  plan: PlanCompare | null; planLoading: boolean; planError: string; refreshPlan: () => Promise<void>;
}

/** Is there enough to hand over, what will be created, and the button that creates the course. */
export function FinishTab({ id, doc, ready, status, courseId, flush, version, reload, onOpenOutline, plan, planLoading, planError, refreshPlan }: Props) {
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ courseId: string; lessons: number } | null>(null);
  const lessons = lessonsOf(doc).length;
  const cid = made?.courseId || courseId;

  const create = async () => {
    setBusy(true);
    try {
      if (!(await flush())) { toast.error('Your latest changes could not be saved first.'); return; }
      const r = await discoveryApi.createCourse(id, version());
      setMade(r); await reload();
      toast.success('The course was created as a draft');
    } catch (e) {
      const err = parseError(e);
      toast.error(err.message, Array.isArray(err.detail.blocking) ? err.detail.blocking.join(' ') : undefined);
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-5">
      <section className={`${CARD} space-y-3`} aria-labelledby="d-ready">
        <div className="flex items-center justify-between gap-3">
          <h2 id="d-ready" className="text-base font-medium text-slate-900">Is it ready for the video engine?</h2>
          <span className="text-sm tabular-nums text-slate-700">{ready.score} of 100</span>
        </div>
        <Meter value={ready.score} label="Readiness" />
        {ready.blocking.length > 0 && (
          <div>
            <p className="text-xs font-medium text-slate-600 mb-1">Needed before the course can be created</p>
            <ul className="space-y-1">{ready.blocking.map(b => <li key={b} className="flex gap-2 text-sm text-slate-800"><Circle className="w-4 h-4 mt-0.5 text-rose-500 shrink-0" aria-hidden />{b}</li>)}</ul>
          </div>
        )}
        {ready.warnings.length > 0 && (
          <div>
            <p className="text-xs font-medium text-slate-600 mb-1">Worth improving, so the engine guesses less</p>
            <ul className="space-y-1">{ready.warnings.map(w => <li key={w} className="flex gap-2 text-sm text-slate-700"><Circle className="w-4 h-4 mt-0.5 text-amber-500 shrink-0" aria-hidden />{w}</li>)}</ul>
          </div>
        )}
        {ready.ready && !ready.warnings.length && <p className="flex gap-2 text-sm text-emerald-700"><Check className="w-4 h-4 mt-0.5" aria-hidden /> Everything the engine needs is here.</p>}
        {ready.lessons.some(l => l.missing.length) && (
          <details className="text-sm">
            <summary className="cursor-pointer text-slate-700 min-h-[32px] flex items-center">What each lesson still needs</summary>
            <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
              {ready.lessons.filter(l => l.missing.length).map(l => (
                <li key={l.id} className="px-3 py-2 flex flex-wrap gap-2 items-baseline"><span className="font-medium text-slate-800">{l.title}</span><Chip tone={l.score >= 60 ? 'amber' : 'red'}>{l.score}</Chip><span className="text-xs text-slate-500">{l.missing.join(', ')}</span></li>
              ))}
            </ul>
            <button type="button" className="mt-2 text-xs font-medium text-indigo-700 underline underline-offset-2 min-h-[32px]" onClick={onOpenOutline}>Open the outline</button>
          </details>
        )}
      </section>

      {cid && <PlanPanel id={id} courseId={cid} plan={plan} loading={planLoading} error={planError} flush={flush} version={version} reload={reload} refresh={refreshPlan} />}
      {cid && <p className="text-sm text-slate-600 px-1">This plan stays the project plan of the course. The video studio reads each lesson's entry, the requirements and your resources from here whenever a script is written, so changes you make in the outline reach the next script. Use the buttons above to bring the lessons themselves in line.</p>}
      {!cid && (
        <section className={`${CARD} space-y-3`}>
            <h2 className="text-base font-medium text-slate-900">Create the course</h2>
            <p className="text-sm text-slate-600">Creates {doc.modules.length} modules and {lessons} lessons from the outline, as a draft that learners cannot see. Each lesson starts from its summary, objectives, key points and example. The course questions in the video studio are filled in from the brief and requirements, so nobody is asked twice. The AI studio can then expand every lesson.</p>
            <button type="button" className={BTN_PRIMARY} disabled={busy || !ready.ready || status === 'converting'} onClick={() => void create()}>
              {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : null} {busy ? 'Creating the course' : 'Create the course'}
            </button>
            {!ready.ready && <p className="text-xs text-slate-500">Finish the items above first.</p>}
            {status === 'converting' && <p className="text-xs text-slate-500">A course is being created from this discovery. Reload in a minute.</p>}
        </section>
      )}
    </div>
  );
}
