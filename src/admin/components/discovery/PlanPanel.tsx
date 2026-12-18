import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, RefreshCw } from 'lucide-react';
import { toast } from '../../../lib/toast';
import { discoveryApi, parseError, type PlanCompare, type Stage } from './discoveryApi';
import { BTN_PRIMARY, BTN_QUIET, CARD, Chip, Meter } from './ui';

export const STAGE_LABEL: Record<Stage, string> = { planned: 'Not created', created: 'Created', written: 'Written', reviewed: 'Reviewed', scripted: 'Script ready', video: 'Has a video' };
export const stageTone = (stage: Stage, complete: boolean): 'slate' | 'green' | 'amber' => (complete ? 'green' : stage === 'planned' ? 'slate' : 'amber');

interface Props {
  id: string; courseId: string; plan: PlanCompare | null; loading: boolean; error: string;
  flush: () => Promise<boolean>; version: () => number; reload: () => Promise<void>; refresh: () => Promise<void>;
}
type Preview = { direction: 'push' | 'pull'; lines: string[] };

const n = (v: number | { modules: number; lessons: number } | undefined) => (typeof v === 'number' ? v : (v ? v.modules + v.lessons : 0));

/** How far the course is, item by item, against the plan; what drifted; and the two ways to bring them in line. Nothing is deleted either way. */
export function PlanPanel({ id, courseId, plan, loading, error, flush, version, reload, refresh }: Props) {
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);

  const ask = async (direction: 'push' | 'pull') => {
    setBusy(true);
    try {
      if (!(await flush())) { toast.error('Your latest changes could not be saved first.'); return; }
      const r = await discoveryApi.syncCourse(id, version(), direction, true);
      const lines: string[] = [];
      if (direction === 'push') {
        if (r.created?.modules) lines.push(`${r.created.modules} new module${r.created.modules === 1 ? ' is' : 's are'} created`);
        if (r.created?.lessons) lines.push(`${r.created.lessons} new lesson${r.created.lessons === 1 ? ' is' : 's are'} created, each with a starter text`);
        const u = typeof r.updated === 'object' ? r.updated : { modules: 0, lessons: 0 };
        if (u.modules + u.lessons) lines.push(`${u.modules + u.lessons} title, description or order change${u.modules + u.lessons === 1 ? '' : 's'} in the course`);
      } else {
        if (r.added?.modules) lines.push(`${r.added.modules} module${r.added.modules === 1 ? ' that exists' : 's that exist'} only in the course ${r.added.modules === 1 ? 'is' : 'are'} added to the plan`);
        if (r.added?.lessons) lines.push(`${r.added.lessons} lesson${r.added.lessons === 1 ? ' that exists' : 's that exist'} only in the course ${r.added.lessons === 1 ? 'is' : 'are'} added to the plan`);
        if (n(r.updated)) lines.push(`${n(r.updated)} title or description ${n(r.updated) === 1 ? 'follows' : 'follow'} the course`);
      }
      for (const x of r.notes) lines.push(x);
      if (!lines.length) { toast.success('Nothing to change: the plan and the course already match'); setPreview(null); return; }
      setPreview({ direction, lines });
    } catch (e) { toast.error(parseError(e).message); } finally { setBusy(false); }
  };

  const apply = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      const r = await discoveryApi.syncCourse(id, version(), preview.direction, false);
      if (preview.direction === 'push') toast.success('The course now follows the plan');
      else if (r.proposed) { toast.success('Sent for approval', 'The plan is not changed until an admin approves it in the Changes tab.'); window.dispatchEvent(new CustomEvent('plan-changes-updated')); }
      else toast.success('Nothing to change in the plan');
      setPreview(null); await reload(); await refresh();
    } catch (e) { toast.error(parseError(e).message); } finally { setBusy(false); }
  };

  if (!plan) {
    return (
      <section className={`${CARD} space-y-2`} aria-label="Course status">
        <h2 className="text-base font-medium text-slate-900">The course exists</h2>
        {loading ? <p className="text-sm text-slate-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Reading the course</p>
          : <p className="text-sm text-slate-600">{error || 'The status of the course is not available right now.'} <button type="button" className="underline" onClick={() => void refresh()}>Try again</button></p>}
        <Link className={BTN_PRIMARY} to={`/admin/academy/courses/${courseId}`}>Open the course</Link>
      </section>
    );
  }

  const s = plan.summary, off = s.drift + s.extra + s.orphans + s.planned;
  return (
    <section className={`${CARD} space-y-4`} aria-label="Course status">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-medium text-slate-900">The course, against this plan</h2>
          <p className="text-sm text-slate-600">{s.complete} of {s.lessons} lessons are complete ({s.percent}%). A lesson is complete when its text is written and reviewed and it has what the plan expects of it.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" className={BTN_QUIET} disabled={loading} onClick={() => void refresh()} aria-label="Check the course again"><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden /> Check again</button>
          <Link className={BTN_PRIMARY} to={`/admin/academy/courses/${courseId}`}>Open the course</Link>
        </div>
      </div>
      <Meter value={s.percent} label="Lessons complete" />

      <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
        {plan.modules.map((m, i) => (
          <li key={m.itemId} className="p-3 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium text-slate-900">{i + 1}. {m.title}</span>
              <Chip tone={m.complete ? 'green' : m.stage === 'planned' ? 'slate' : 'amber'}>{m.complete ? 'Complete' : m.stage === 'planned' ? 'Not created' : 'In progress'}</Chip>
              {m.missing.filter(x => x !== 'module').map(x => <Chip key={x} tone="amber">needs a {x}</Chip>)}
              {m.drift.map(d => <Chip key={d.field} tone="red">{d.field} differs</Chip>)}
              {m.orphan && <Chip tone="red">deleted in the course</Chip>}
            </div>
            <ul className="space-y-1">
              {m.lessons.map((l, j) => (
                <li key={l.itemId} className="flex flex-wrap items-center gap-2 text-sm text-slate-700 pl-3">
                  <span className="text-xs text-slate-400 tabular-nums w-8">{i + 1}.{j + 1}</span>
                  <span className="min-w-0 flex-1 truncate">{l.title}</span>
                  <Chip tone={stageTone(l.stage, l.complete)}>{l.complete ? 'Complete' : STAGE_LABEL[l.stage]}</Chip>
                  {!l.complete && l.stage !== 'planned' && <span className="text-xs text-slate-500">needs {l.missing.join(', ')}</span>}
                  {l.drift.map(d => <Chip key={d.field} tone="red">{d.field === 'module' ? `now in ${d.course}` : `${d.field} differs`}</Chip>)}
                  {l.orphan && <Chip tone="red">deleted in the course</Chip>}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>

      {plan.extra.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-medium">Only in the course, not in the plan ({plan.extra.length})</p>
          <ul className="mt-1 list-disc pl-5">{plan.extra.slice(0, 8).map(x => <li key={x.id}>{x.kind === 'module' ? 'Module' : 'Lesson'} "{x.title}"{x.moduleTitle ? ` in ${x.moduleTitle}` : ''}</li>)}</ul>
          {plan.extra.length > 8 && <p className="mt-1">and {plan.extra.length - 8} more</p>}
        </div>
      )}

      {off > 0 && (
        <div className="space-y-2">
          <p className="text-sm text-slate-700">{s.drift} difference{s.drift === 1 ? '' : 's'} in titles, descriptions or order{s.planned ? `, ${s.planned} planned lesson${s.planned === 1 ? '' : 's'} not yet in the course` : ''}{s.extra ? `, ${s.extra} item${s.extra === 1 ? '' : 's'} only in the course` : ''}. Choose which side is right. Nothing is ever deleted, and lesson text is never changed.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => void ask('push')}>Update the course from the plan</button>
            <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => void ask('pull')}>Update the plan from the course</button>
          </div>
        </div>
      )}
      {off === 0 && <p className="text-sm text-emerald-700">The plan and the course match.</p>}

      {preview && (
        <div role="dialog" aria-label="Review the changes" className="rounded-lg border border-slate-300 bg-slate-50 p-3 space-y-2">
          <p className="text-sm font-medium text-slate-900">{preview.direction === 'push' ? 'These changes are made to the course' : 'These changes are made to the plan'}</p>
          <ul className="list-disc pl-5 text-sm text-slate-700 space-y-0.5">{preview.lines.map(l => <li key={l}>{l}</li>)}</ul>
          <div className="flex gap-2">
            <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={() => void apply()}>{busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : null} Make these changes</button>
            <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => setPreview(null)}>Cancel</button>
          </div>
        </div>
      )}
    </section>
  );
}
