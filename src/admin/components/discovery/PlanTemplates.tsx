// ST10: start a new plan from a course template, and save a plan that worked as a template for the next course.
import { useEffect, useState } from 'react';
import { LayoutTemplate, Loader2, Trash2 } from 'lucide-react';
import { toast } from '../../../lib/toast';
import { discoveryApi, parseError, type PlanTemplateRow } from './discoveryApi';
import { BTN_PRIMARY, BTN_QUIET, CARD, INPUT } from './ui';

/** On the discovery list: pick a template, then start the plan from it. */
export function StartFromTemplate({ title, onStarted }: { title: string; onStarted: (id: string) => void }) {
  const [rows, setRows] = useState<PlanTemplateRow[] | null>(null);
  const [picked, setPicked] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => discoveryApi.planTemplates().then(setRows).catch(() => setRows([]));
  useEffect(() => { void load(); }, []);
  if (!rows?.length) return null;
  const t = rows.find(r => r.id === picked);
  const start = async () => {
    if (!t) return;
    setBusy(true);
    try { onStarted((await discoveryApi.startFromTemplate(t.id, title.trim())).id); }
    catch (e) { toast.error('Could not start from the template', parseError(e).message); setBusy(false); }
  };
  const remove = async () => {
    if (!t || t.builtIn || !window.confirm(`Delete the template "${t.name}"? Plans started from it stay as they are.`)) return;
    try { await discoveryApi.deleteTemplate(t.id); setPicked(''); await load(); } catch (e) { toast.error(parseError(e).message); }
  };
  return (
    <div className="space-y-2 rounded-lg border border-slate-200 p-3">
      <label htmlFor="d-template" className="flex items-center gap-1.5 text-sm font-medium text-slate-900"><LayoutTemplate className="w-4 h-4 text-slate-500" aria-hidden /> Or start from a template</label>
      <div className="flex flex-col sm:flex-row gap-2">
        <select id="d-template" className={INPUT} value={picked} onChange={e => setPicked(e.target.value)}>
          <option value="">Pick a template</option>
          {rows.map(r => <option key={r.id} value={r.id}>{r.name}{r.builtIn ? '' : ' (saved)'} · {r.modules} modules, {r.lessons} lessons</option>)}
        </select>
        <button type="button" className={`${BTN_PRIMARY} shrink-0`} disabled={!t || busy} onClick={() => void start()}>{busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : null} Start from it</button>
      </div>
      {t && (
        <div className="text-xs text-slate-600 space-y-1">
          {t.description && <p>{t.description}</p>}
          <p>Modules: {t.outline.join(', ')}.</p>
          <p className="text-slate-500">The plan starts with these modules and lesson titles, the house rules and the glossary. You write the detail for your topic.</p>
          {!t.builtIn && <button type="button" onClick={() => void remove()} className="inline-flex items-center gap-1 text-slate-500 hover:text-rose-700"><Trash2 className="w-3.5 h-3.5" aria-hidden /> Delete this template</button>}
        </div>
      )}
    </div>
  );
}

/** In a plan: keep its structure as a template for the next course. */
export function SaveAsTemplate({ id, flush, defaultName }: { id: string; flush: () => Promise<boolean>; defaultName: string }) {
  const [name, setName] = useState(defaultName);
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      if (!(await flush())) { toast.error('Your latest changes could not be saved first.'); return; }
      await discoveryApi.saveAsTemplate(id, name.trim(), description.trim());
      toast.success('Saved as a template', 'New plans can start from it on the discovery page.');
    } catch (e) { toast.error('Could not save the template', parseError(e).message); } finally { setBusy(false); }
  };
  return (
    <section className={`${CARD} space-y-3`}>
      <div>
        <h2 className="text-base font-medium text-slate-900">Save as a course template</h2>
        <p className="text-xs text-slate-500">Keeps this plan's modules, lesson titles, house rules (must cover, must avoid), level, tone and glossary, so the next course starts from a structure that worked. Summaries, examples and documents stay with this plan.</p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-sm">Name<input className={`${INPUT} mt-1`} value={name} onChange={e => setName(e.target.value)} /></label>
        <label className="text-sm">What it is for<input className={`${INPUT} mt-1`} value={description} onChange={e => setDescription(e.target.value)} placeholder="For example: one vendor tool, start to finish" /></label>
      </div>
      <button type="button" className={BTN_QUIET} disabled={busy || !name.trim()} onClick={() => void save()}>{busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Save as a template</button>
    </section>
  );
}
