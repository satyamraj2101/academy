import { ModalAccountSelect } from '../builder/ModalAccountSelect';
import { useMemo, useState } from 'react';
import { AlertTriangle, Check, CircleAlert, Loader2, Sparkles } from 'lucide-react';
import { toast } from '../../../lib/toast';
import { discoveryApi, parseError, cleanOptions, targetShape, type DiscoveryDoc, type DraftOptions, type Proposal, type ResourceMeta } from './discoveryApi';
import type { DraftJobState } from './useDraftJob';
import { applyProposal, estimateWait, hours } from './draftApply';
import { proposalFromDocuments } from './fromDocument';
import { BTN_PRIMARY, BTN_QUIET, CARD, Chip, Field, INPUT, Meter } from './ui';

interface Props { doc: DiscoveryDoc; resources: ResourceMeta[]; job: DraftJobState; update: (fn: (d: DiscoveryDoc) => DiscoveryDoc) => void; flush: () => Promise<boolean> }

const MINUTES = [5, 8, 10, 12, 15, 20];
const DEPTHS = [['overview', 'Overview', 'The essentials of each topic, so learners know what exists and when to use it.'], ['standard', 'Standard', 'Each topic explained well enough to use with the documentation open.'], ['deep', 'Deep', 'Each topic in depth, with the edge cases, limits and mistakes the documents mention.']] as const;
const APPROACHES = [['concepts', 'Concepts first', 'Explain the idea, then show it in use.'], ['hands-on', 'Hands-on', 'Each lesson is one task the learner performs, step by step.'], ['cases', 'Case-based', 'Each lesson starts from a situation the learner will meet.']] as const;

const readable = (r: ResourceMeta) => r.chars > 0;
/** Uploads used to be cut at 60,000 characters; such a copy is missing the rest of the document and has to be added again. */
const wasCut = (r: ResourceMeta) => r.chars >= 60_000 && r.chars <= 60_200;

/** Asks the basic questions, then reads every document and drafts the outline in the background; the result is reviewed here before it is used. */
export function DraftStudio({ doc, resources, job, update, flush }: Props) {
  const usable = resources.filter(readable);
  const [o, setO] = useState<DraftOptions>(() => cleanOptions({ mode: doc.modules.length ? 'append' : 'replace' }));
  const [picked, setPicked] = useState<string[]>([]);       // empty = every readable document
  const set = (patch: Partial<DraftOptions>) => setO(x => ({ ...x, ...patch }));
  const [direct, setDirect] = useState<Proposal | null>(null);
  const [reading, setReading] = useState(false);
  const used = picked.length ? usable.filter(r => picked.includes(r.id)) : usable;
  const topics = used.reduce((n, r) => n + (r.a_topics || 0), 0);
  const shape = useMemo(() => targetShape(o, topics), [o, topics]);
  const unread = used.filter(r => !r.analyzed_at).reduce((n, r) => n + r.chars, 0);
  const wait = estimateWait(unread, shape.modules);

  const start = async () => {
    if (!(await flush())) { toast.error('Your latest changes could not be saved first.'); return; }
    await job.start({ ...o, resourceIds: picked }, false);
  };
  const readOnly = async () => { if (await flush()) await job.start({ resourceIds: picked }, true); };

  const readStraight = async () => {
    setReading(true);
    try {
      const texts = await Promise.all(used.map(async r => ({ id: r.id, name: r.name, text: (await discoveryApi.resourceText(r.id)).text || '' })));
      const p = proposalFromDocuments(texts);
      if (p) setDirect(p); else toast.error('These documents do not number their units and lessons, so use "Draft the outline".');
    } catch (e) { toast.error(parseError(e).message); } finally { setReading(false); }
  };

  if (direct) return <ProposalReview p={direct} doc={doc} update={update} onClose={() => setDirect(null)} onRedo={() => setDirect(null)} />;
  if (job.active) return <Progress job={job} />;
  if (job.proposal && !job.proposal.analyzedOnly && job.proposal.modules?.length) return <ProposalReview key={job.jobId} p={job.proposal} doc={doc} update={update} onClose={() => job.close(job.jobId)} onRedo={() => job.close(job.jobId)} />;
  const failed = job.job?.status === 'failed' ? job.job.error : '';

  return (
    <section className={`${CARD} space-y-5`} aria-labelledby="ds-title">
      <div>
        <h2 id="ds-title" className="text-base font-medium text-slate-900 flex items-center gap-2"><Sparkles className="w-4 h-4 text-slate-500" aria-hidden /> Draft the outline with AI</h2>
        <p className="text-xs text-slate-500 mt-0.5">Tell it what size you want. It reads every attached document in full, designs the modules and lessons, writes the detail of each lesson from the passages that belong to it, and checks that everything under "must cover" is taught.</p>
      </div>
      {failed && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-900">The last draft stopped: {failed}</p>}
      {job.error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-900">{job.error}</p>}
      {job.proposal?.analyzedOnly && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 flex flex-wrap items-center gap-2">
          <Check className="w-4 h-4" aria-hidden /> The documents were read. Open "What the AI found" on the Resources tab to see the topics and terms.
          <button type="button" className="ml-auto underline underline-offset-2" onClick={() => job.close(job.jobId)}>Dismiss</button>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Field label="Modules" help="0 lets the AI decide." htmlFor="ds-mod">
          <select id="ds-mod" className={INPUT} value={o.modules} onChange={e => set({ modules: Number(e.target.value) })}><option value={0}>Let the AI decide</option>{Array.from({ length: 11 }, (_, i) => i + 2).map(n => <option key={n} value={n}>{n}</option>)}</select>
        </Field>
        <Field label="Lessons per module" help="About this many." htmlFor="ds-lpm">
          <select id="ds-lpm" className={INPUT} value={o.lessonsPerModule} onChange={e => set({ lessonsPerModule: Number(e.target.value) })}><option value={0}>Let the AI decide</option>{Array.from({ length: 10 }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n}</option>)}</select>
        </Field>
        <Field label="Minutes per lesson" help="The length of each video." htmlFor="ds-min">
          <select id="ds-min" className={INPUT} value={o.lessonMinutes} onChange={e => set({ lessonMinutes: Number(e.target.value) })}>{MINUTES.map(n => <option key={n} value={n}>{n} minutes</option>)}</select>
        </Field>
        <Field label="Total course time" help="Hours. Leave empty to decide from the material." htmlFor="ds-hours">
          <input id="ds-hours" type="number" min={0} max={100} step={0.5} className={INPUT} value={o.totalHours || ''} placeholder="Auto" onChange={e => set({ totalHours: Number(e.target.value) || 0 })} />
        </Field>
      </div>
      <p className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-sm text-slate-700 tabular-nums" aria-live="polite">
        About <strong className="font-medium text-slate-900">{shape.modules} modules</strong> with {shape.lessonsPerModule} lessons each, {shape.lessons} lessons in all, {hours(shape.minutes)} of video.
        {topics > 0 ? ` The documents hold about ${topics} topics.` : usable.length ? ' The documents have not been read yet, so this is a guess; it is corrected once they are.' : ''}
        {usable.length > 0 && !o.modules && !o.lessonsPerModule && !o.totalHours && o.depth !== 'overview' ? ' If a document has its own modules or chapters and lessons, the draft follows them instead.' : ''}
      </p>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Choice legend="How deep" value={o.depth} options={DEPTHS} onChange={v => set({ depth: v })} />
        <Choice legend="How each lesson teaches" value={o.approach} options={APPROACHES} onChange={v => set({ approach: v })} />
      </div>

      <fieldset>
        <legend className="text-xs font-medium text-slate-600">Documents to use</legend>
        {!resources.length ? <p className="mt-1 text-sm text-slate-500">None attached. The outline will come from the brief and notes only, so it will be general. Add documents on the Resources tab for a specific one.</p> : (
          <>
            <p className="mt-0.5 mb-1.5 text-xs text-slate-500">{picked.length ? `${picked.length} chosen.` : 'All of them.'} Every document is read in full, not skimmed.</p>
            <ul className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {resources.map(r => {
                const on = !picked.length || picked.includes(r.id);
                return (
                  <li key={r.id}>
                    <label className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm min-h-[44px] ${readable(r) ? 'cursor-pointer border-slate-200 hover:bg-slate-50' : 'opacity-60 border-slate-200'}`}>
                      <input type="checkbox" className="mt-1" disabled={!readable(r)} checked={on && readable(r)} onChange={e => setPicked(p => { const all = p.length ? p : usable.map(x => x.id); return e.target.checked ? [...new Set([...all, r.id])] : all.filter(x => x !== r.id); })} />
                      <span className="min-w-0"><span className="block text-slate-800 break-words">{r.name}</span>
                        <span className="block text-xs text-slate-500">{!readable(r) ? 'No readable text. It will be tried again when drafting.' : r.analyzed_at ? `Read: ${r.a_topics ?? 0} topics, ${r.a_terms ?? 0} terms` : `${r.chars.toLocaleString('en-US')} characters, not read yet`}</span></span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </fieldset>

      {doc.modules.length > 0 && (
        <fieldset>
          <legend className="text-xs font-medium text-slate-600">The outline already has {doc.modules.length} modules</legend>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {([['append', 'Add the new modules after them'], ['replace', 'Replace the outline']] as const).map(([v, label]) => (
              <label key={v} className={`min-h-[40px] inline-flex items-center gap-2 px-3 rounded-lg border text-sm cursor-pointer ${o.mode === v ? 'border-indigo-600 bg-slate-50 text-slate-900' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
                <input type="radio" name="ds-mode" className="sr-only" checked={o.mode === v} onChange={() => set({ mode: v })} /> {label}
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <Field label="Anything else the AI should know" help="For example: skip the basics of authentication, they know it; spend longer on error handling; use our sandbox for every example." htmlFor="ds-guide">
        <textarea id="ds-guide" rows={3} className={INPUT} value={o.guidance} onChange={e => set({ guidance: e.target.value })} />
      </Field>

      {used.some(wasCut) && <p role="alert" className="flex gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-900"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden /> {used.filter(wasCut).map(r => r.name).join(', ')} was cut short when it was uploaded, so most of it is missing. Remove it on the Resources tab and add it again.</p>}
      {usable.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2">
          <p className="flex-1 min-w-[16rem] text-sm text-slate-800">Does your document already list units and lessons? Take them exactly as written: instant, and nothing is invented.</p>
          <button type="button" className={BTN_PRIMARY} disabled={reading} onClick={() => void readStraight()}>{reading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />} Use the document's outline</button>
        </div>
      )}

      <ModalAccountSelect className="mb-2" />
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={BTN_PRIMARY} disabled={job.starting || (!doc.brief.topic.trim() && !usable.length)} onClick={() => void start()}>
          {job.starting ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Sparkles className="w-4 h-4" aria-hidden />} Draft the outline
        </button>
        {usable.some(r => !r.analyzed_at) && <button type="button" className={BTN_QUIET} disabled={job.starting} onClick={() => void readOnly()}>Only read the documents first</button>}
        <p className="text-xs text-slate-500">Takes about {wait} minutes. It runs in the background, so you can leave this page.</p>
      </div>
    </section>
  );
}

function Choice<T extends string>({ legend, value, options, onChange }: { legend: string; value: T; options: readonly (readonly [T, string, string])[]; onChange: (v: T) => void }) {
  return (
    <fieldset>
      <legend className="text-xs font-medium text-slate-600 mb-1.5">{legend}</legend>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {options.map(([v, name, d]) => (
          <label key={v} className={`rounded-lg border p-3 cursor-pointer min-h-[44px] focus-within:outline focus-within:outline-2 focus-within:outline-indigo-600 ${value === v ? 'border-indigo-600 bg-slate-50' : 'border-slate-200 hover:bg-slate-50'}`}>
            <input type="radio" name={legend} className="sr-only" checked={value === v} onChange={() => onChange(v)} />
            <span className="block text-sm font-medium text-slate-900">{name}</span><span className="block mt-0.5 text-xs leading-relaxed text-slate-600">{d}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Progress({ job }: { job: DraftJobState }) {
  const j = job.job!, p = j.progress || {};
  const pct = p.total ? Math.min(99, Math.round(((p.done || 0) / p.total) * 100)) : 0;
  const waiting = j.status === 'queued';
  return (
    <section className={`${CARD} space-y-3`} aria-live="polite" aria-labelledby="ds-prog">
      <h2 id="ds-prog" className="text-base font-medium text-slate-900 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin text-slate-500" aria-hidden /> {waiting ? 'Waiting for a worker to start' : 'Drafting the outline'}</h2>
      <p className="text-sm text-slate-700">{p.step || 'Starting'}</p>
      <Meter value={pct} label="Progress of the draft" />
      <p className="text-xs text-slate-500">It reads every document in full, so it takes several minutes. You can leave this page: the draft goes on, and the result is here when you come back.</p>
    </section>
  );
}

function ProposalReview({ p, doc, update, onClose, onRedo }: { p: Proposal; doc: DiscoveryDoc; update: Props['update']; onClose: () => void; onRedo: () => void }) {
  const [ids, setIds] = useState<string[]>(p.modules.map(m => m.id));
  const [open, setOpen] = useState<string | null>(p.modules[0]?.id ?? null);
  const [mode, setMode] = useState<'replace' | 'append'>(p.options.mode);
  const [glossary, setGlossary] = useState(true), [questions, setQuestions] = useState(true);
  const lessons = p.modules.filter(m => ids.includes(m.id)).reduce((n, m) => n + m.lessons.length, 0);
  const minutes = p.modules.filter(m => ids.includes(m.id)).reduce((n, m) => n + m.lessons.reduce((a, l) => a + (l.minutes || p.options.lessonMinutes), 0), 0);
  const missing = p.coverage.filter(c => !c.covered);
  const linked = doc.modules.some(m => m.moduleId || m.lessons.some(l => l.lessonId));

  const use = () => {
    let result = { modules: 0, lessons: 0 };
    update(d => { const r = applyProposal(d, p, { mode, moduleIds: ids, addGlossary: glossary, addQuestions: questions }); result = r; return r.doc; });
    toast.success(`${result.modules} modules and ${result.lessons} lessons added to the outline`, 'Read through them. You can change anything.');
    onClose();
  };

  return (
    <section className={`${CARD} space-y-4`} aria-labelledby="dp-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="dp-title" className="text-base font-medium text-slate-900">The proposed outline{p.title ? `: ${p.title}` : ''}</h2>
          <p className="text-xs text-slate-500 mt-0.5">{p.modules.length} modules, {p.modules.reduce((n, m) => n + m.lessons.length, 0)} lessons. Nothing has changed in your outline until you use it.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BTN_QUIET} onClick={onRedo}>Draft again with other settings</button>
          <button type="button" className={BTN_QUIET} onClick={onClose}>Discard</button>
        </div>
      </div>

      <dl className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
        {([['Modules chosen', ids.length], ['Lessons', lessons], ['Video time', hours(minutes)], ['Needs a look', p.weak.length]] as const).map(([k, v]) => (
          <div key={k} className="rounded-lg border border-slate-200 px-3 py-2"><dt className="text-xs text-slate-500">{k}</dt><dd className="mt-0.5 text-lg font-medium text-slate-900 tabular-nums">{v}</dd></div>
        ))}
      </dl>

      {(missing.length > 0 || p.unusedResources.length > 0 || p.weak.length > 0 || p.stats.planWarnings?.length) && (
        <div className="space-y-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          {missing.length > 0 && <p className="flex gap-2"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden /> Not taught by any lesson: {missing.map(m => m.item).join('; ')}. The documents may not cover it.</p>}
          {p.unusedResources.length > 0 && <p className="flex gap-2"><CircleAlert className="w-4 h-4 mt-0.5 shrink-0" aria-hidden /> These documents were not used: {p.unusedResources.join(', ')}.</p>}
          {p.weak.length > 0 && <p className="flex gap-2"><CircleAlert className="w-4 h-4 mt-0.5 shrink-0" aria-hidden /> {p.stats.aiCalls ? 'Still thin after a second try' : 'The document does not give everything for'}: {p.weak.slice(0, 5).join('; ')}{p.weak.length > 5 ? '...' : ''}. {p.stats.aiCalls ? 'The documents may say little about them.' : 'Open each one after using the outline and answer its questions.'}</p>}
          {p.stats.planWarnings?.map(w => <p key={w} className="flex gap-2"><CircleAlert className="w-4 h-4 mt-0.5 shrink-0" aria-hidden /> {w}</p>)}
        </div>
      )}
      {p.coverage.length > 0 && missing.length === 0 && <p className="flex gap-2 text-sm text-emerald-700"><Check className="w-4 h-4 mt-0.5" aria-hidden /> Every "must cover" item is taught by at least one lesson.</p>}

      <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
        {p.modules.map((m, mi) => (
          <li key={m.id}>
            <div className="flex items-start gap-3 px-3 py-2">
              <input type="checkbox" className="mt-1.5" aria-label={`Use module ${mi + 1}: ${m.title}`} checked={ids.includes(m.id)} onChange={e => setIds(x => (e.target.checked ? [...x, m.id] : x.filter(i => i !== m.id)))} />
              <button type="button" className="flex-1 min-w-0 text-left min-h-[40px]" aria-expanded={open === m.id} onClick={() => setOpen(open === m.id ? null : m.id)}>
                <span className="block text-sm font-medium text-slate-900"><span className="text-xs text-slate-400 tabular-nums mr-2">{mi + 1}</span>{m.title}<span className="ml-2 text-xs font-normal text-slate-500">{m.lessons.length} lessons</span></span>
                {m.description && <span className="block text-xs text-slate-500">{m.description}</span>}
              </button>
            </div>
            {open === m.id && (
              <ol className="border-t border-slate-100 bg-slate-50 px-3 py-2 space-y-3">
                {m.lessons.map((l, li) => (
                  <li key={l.id} className="text-sm">
                    <p className="font-medium text-slate-900"><span className="text-xs text-slate-400 tabular-nums mr-2">{mi + 1}.{li + 1}</span>{l.title}{l.minutes ? <span className="ml-2 text-xs font-normal text-slate-500">{l.minutes} min</span> : null}</p>
                    <p className="text-slate-700">{l.summary}</p>
                    {l.keyPoints.length > 0 && <ul className="mt-1 list-disc pl-5 text-xs text-slate-600">{l.keyPoints.map(k => <li key={k}>{k}</li>)}</ul>}
                    {l.notes && <p className="mt-1 text-xs text-slate-500 whitespace-pre-line">{l.notes}</p>}
                  </li>
                ))}
              </ol>
            )}
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-slate-700">
        {doc.modules.length > 0 && (
          <fieldset className="flex flex-wrap gap-2" aria-label="What to do with the current outline">
            {([['append', 'Add after the current outline'], ['replace', 'Replace the current outline']] as const).map(([v, label]) => (
              <label key={v} className={`min-h-[40px] inline-flex items-center gap-2 px-3 rounded-lg border cursor-pointer ${mode === v ? 'border-indigo-600 bg-slate-50' : 'border-slate-200 hover:bg-slate-50'}`}>
                <input type="radio" name="dp-mode" className="sr-only" checked={mode === v} onChange={() => setMode(v)} /> {label}
              </label>
            ))}
          </fieldset>
        )}
        {p.glossary.length > 0 && <label className="inline-flex items-center gap-2 min-h-[32px]"><input type="checkbox" checked={glossary} onChange={e => setGlossary(e.target.checked)} /> Add {p.glossary.length} glossary terms</label>}
        {p.questions.length > 0 && <label className="inline-flex items-center gap-2 min-h-[32px]"><input type="checkbox" checked={questions} onChange={e => setQuestions(e.target.checked)} /> Keep {p.questions.length} open questions as a note</label>}
      </div>
      {mode === 'replace' && linked && <p className="text-xs text-amber-900">A course was already created from this discovery. Replacing the outline does not change that course.</p>}
      <button type="button" className={BTN_PRIMARY} disabled={!ids.length} onClick={use}>Use {ids.length === p.modules.length ? 'this outline' : `${ids.length} of ${p.modules.length} modules`}</button>
    </section>
  );
}
