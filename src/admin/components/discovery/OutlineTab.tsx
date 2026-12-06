import { useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Plus, Trash2, Wand2, Loader2 } from 'lucide-react';
import { LIMITS, newLesson, newModule, lessonsOf, type DiscoveryDoc, type DLesson, type DModule, type Readiness, type ResourceMeta } from './discoveryApi';
import { BTN_QUIET, CARD, Chip, Field, INPUT, LinesField } from './ui';

interface Props {
  doc: DiscoveryDoc; update: (fn: (d: DiscoveryDoc) => DiscoveryDoc) => void; ready: Readiness; resources: ResourceMeta[];
  locked?: boolean; onDraft: () => Promise<void>; drafting: boolean;
}

const move = <T,>(arr: T[], i: number, to: number) => { if (to < 0 || to >= arr.length) return arr; const a = [...arr]; const [x] = a.splice(i, 1); a.splice(to, 0, x); return a; };

export function OutlineTab({ doc, update, ready, resources, onDraft, drafting }: Props) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const total = lessonsOf(doc).length;
  const patchModule = (mi: number, patch: Partial<DModule>) => update(d => ({ ...d, modules: d.modules.map((m, i) => (i === mi ? { ...m, ...patch } : m)) }));
  const patchLesson = (mi: number, li: number, patch: Partial<DLesson>) => update(d => ({ ...d, modules: d.modules.map((m, i) => (i === mi ? { ...m, lessons: m.lessons.map((l, j) => (j === li ? { ...l, ...patch } : l)) } : m)) }));
  const score = (id: string) => ready.lessons.find(l => l.id === id);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">{doc.modules.length} modules, {total} lessons. Give each lesson a summary, an objective, two key points and an example so the video engine does not have to guess.</p>
        <div className="flex gap-2">
          <button type="button" className={BTN_QUIET} onClick={() => void onDraft()} disabled={drafting}>
            {drafting ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Wand2 className="w-4 h-4" aria-hidden />}
            {doc.modules.length ? 'Suggest more modules' : 'Draft an outline from my brief'}
          </button>
          <button type="button" className={BTN_QUIET} disabled={doc.modules.length >= LIMITS.modules} onClick={() => update(d => ({ ...d, modules: [...d.modules, newModule()] }))}>
            <Plus className="w-4 h-4" aria-hidden /> Add a module
          </button>
        </div>
      </div>

      {!doc.modules.length && (
        <div className={`${CARD} text-sm text-slate-600`}>
          There is no outline yet. Write the brief first, then draft an outline from it, or add modules yourself. Whatever the AI drafts is a proposal you can change.
        </div>
      )}

      {doc.modules.map((m, mi) => (
        <section key={m.id} className={`${CARD} space-y-3`} aria-label={`Module ${mi + 1}`}>
          <div className="flex items-start gap-2">
            <span className="mt-2 w-6 h-6 shrink-0 rounded-full bg-slate-100 text-xs font-medium text-slate-700 flex items-center justify-center tabular-nums">{mi + 1}</span>
            <div className="flex-1 min-w-0 space-y-2">
              <input aria-label={`Module ${mi + 1} title`} className={`${INPUT} font-medium`} value={m.title} onChange={e => patchModule(mi, { title: e.target.value })} />
              <textarea aria-label={`Module ${mi + 1} description`} rows={2} className={INPUT} value={m.description} placeholder="What this module is about and why it comes here" onChange={e => patchModule(mi, { description: e.target.value })} />
              <LinesField label="Module objectives" help="What a learner can do after this module." rows={2} value={m.objectives} onChange={v => patchModule(mi, { objectives: v })} />
            </div>
            <div className="flex flex-col gap-1 shrink-0">
              <button type="button" aria-label={`Move module ${mi + 1} up`} disabled={mi === 0} className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30" onClick={() => update(d => ({ ...d, modules: move(d.modules, mi, mi - 1) }))}><ArrowUp className="w-4 h-4" aria-hidden /></button>
              <button type="button" aria-label={`Move module ${mi + 1} down`} disabled={mi === doc.modules.length - 1} className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30" onClick={() => update(d => ({ ...d, modules: move(d.modules, mi, mi + 1) }))}><ArrowDown className="w-4 h-4" aria-hidden /></button>
              <button type="button" aria-label={`Remove module ${mi + 1}`} className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-slate-100"
                onClick={() => { if (!m.lessons.length || window.confirm(`Remove the module "${m.title}" and its ${m.lessons.length} lessons from the outline?`)) update(d => ({ ...d, modules: d.modules.filter((_, i) => i !== mi) })); }}><Trash2 className="w-4 h-4" aria-hidden /></button>
            </div>
          </div>

          <ul className="space-y-2 sm:pl-8">
            {m.lessons.map((l, li) => {
              const s = score(l.id), isOpen = !!open[l.id];
              return (
                <li key={l.id} className="rounded-lg border border-slate-200 bg-slate-50">
                  <div className="flex items-center gap-2 p-2">
                    <button type="button" aria-expanded={isOpen} aria-label={`${isOpen ? 'Close' : 'Open'} lesson ${mi + 1}.${li + 1}`} className="p-1.5 rounded-lg text-slate-500 hover:bg-white" onClick={() => setOpen(o => ({ ...o, [l.id]: !isOpen }))}>
                      {isOpen ? <ChevronDown className="w-4 h-4" aria-hidden /> : <ChevronRight className="w-4 h-4" aria-hidden />}
                    </button>
                    <span className="text-xs text-slate-400 tabular-nums w-8 shrink-0">{mi + 1}.{li + 1}</span>
                    <input aria-label={`Lesson ${mi + 1}.${li + 1} title`} className="flex-1 min-w-0 bg-transparent text-sm font-medium text-slate-800 focus:outline-none" value={l.title} onChange={e => patchLesson(mi, li, { title: e.target.value })} />
                    {s && <Chip tone={s.score >= 100 ? 'green' : s.score >= 60 ? 'amber' : 'red'}>{s.score >= 100 ? 'Complete' : `Needs ${s.missing.length}`}</Chip>}
                  </div>
                  {isOpen && (
                    <div className="space-y-3 border-t border-slate-200 p-3 bg-white rounded-b-lg">
                      <Field label="Summary" help="One or two sentences on what the lesson teaches." htmlFor={`sum-${l.id}`}>
                        <textarea id={`sum-${l.id}`} rows={2} className={INPUT} value={l.summary} onChange={e => patchLesson(mi, li, { summary: e.target.value })} />
                      </Field>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <LinesField label="Objectives" help="What a learner can do afterwards. Start each with a verb." rows={3} value={l.objectives} onChange={v => patchLesson(mi, li, { objectives: v })} />
                        <LinesField label="Key points" help="The two to five things a learner must remember." rows={3} value={l.keyPoints} onChange={v => patchLesson(mi, li, { keyPoints: v })} />
                      </div>
                      <Field label="Example" help="One real example or story. Names and numbers are allowed here." htmlFor={`ex-${l.id}`}>
                        <textarea id={`ex-${l.id}`} rows={2} className={INPUT} value={l.example} onChange={e => patchLesson(mi, li, { example: e.target.value })} />
                      </Field>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <Field label="Common mistake" help="What beginners most often get wrong here." htmlFor={`mi-${l.id}`}>
                          <textarea id={`mi-${l.id}`} rows={2} className={INPUT} value={l.mistake} onChange={e => patchLesson(mi, li, { mistake: e.target.value })} />
                        </Field>
                        <Field label="Must include or leave out" help="Anything specific for this lesson." htmlFor={`in-${l.id}`}>
                          <textarea id={`in-${l.id}`} rows={2} className={INPUT} value={l.include} onChange={e => patchLesson(mi, li, { include: e.target.value })} />
                        </Field>
                      </div>
                      <Field label="Notes" help="Anything for whoever reads this lesson next. Not shown to learners." htmlFor={`no-${l.id}`}>
                        <textarea id={`no-${l.id}`} rows={2} className={INPUT} value={l.notes} onChange={e => patchLesson(mi, li, { notes: e.target.value })} />
                      </Field>
                      {resources.length > 0 && (
                        <fieldset>
                          <legend className="text-xs font-medium text-slate-600">Source material for this lesson</legend>
                          <p className="mt-0.5 mb-1.5 text-xs text-slate-500">The video engine reads the parts you tick for this lesson. Material no lesson uses is offered to all of them.</p>
                          <div className="flex flex-wrap gap-2">
                            {resources.map(r => (
                              <label key={r.id} className="inline-flex items-center gap-2 min-h-[32px] px-2.5 rounded-lg border border-slate-200 text-xs text-slate-700 cursor-pointer">
                                <input type="checkbox" checked={l.resourceIds.includes(r.id)} onChange={e => patchLesson(mi, li, { resourceIds: e.target.checked ? [...l.resourceIds, r.id] : l.resourceIds.filter(x => x !== r.id) })} /> {r.name}
                              </label>
                            ))}
                          </div>
                        </fieldset>
                      )}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button type="button" className={BTN_QUIET} aria-label={`Move lesson ${mi + 1}.${li + 1} up`} disabled={li === 0} onClick={() => patchModule(mi, { lessons: move(m.lessons, li, li - 1) })}><ArrowUp className="w-4 h-4" aria-hidden /></button>
                        <button type="button" className={BTN_QUIET} aria-label={`Move lesson ${mi + 1}.${li + 1} down`} disabled={li === m.lessons.length - 1} onClick={() => patchModule(mi, { lessons: move(m.lessons, li, li + 1) })}><ArrowDown className="w-4 h-4" aria-hidden /></button>
                        {doc.modules.length > 1 && (
                          <select aria-label={`Move lesson ${mi + 1}.${li + 1} to another module`} className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-2 text-sm" value="" onChange={e => {
                            const to = e.target.value; if (!to) return;
                            update(d => { const lesson = d.modules[mi].lessons[li]; return { ...d, modules: d.modules.map(x => x.id === m.id ? { ...x, lessons: x.lessons.filter(y => y.id !== lesson.id) } : x.id === to ? { ...x, lessons: [...x.lessons, lesson] } : x) }; });
                          }}>
                            <option value="">Move to module...</option>
                            {doc.modules.filter(x => x.id !== m.id).map(x => <option key={x.id} value={x.id} disabled={x.lessons.length >= LIMITS.lessonsPerModule}>{x.title}</option>)}
                          </select>
                        )}
                        <button type="button" className={`${BTN_QUIET} ml-auto text-rose-700`} aria-label={`Remove lesson ${mi + 1}.${li + 1}`} onClick={() => patchModule(mi, { lessons: m.lessons.filter((_, j) => j !== li) })}><Trash2 className="w-4 h-4" aria-hidden /> Remove</button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="sm:pl-8">
            <button type="button" className={BTN_QUIET} disabled={m.lessons.length >= LIMITS.lessonsPerModule || total >= LIMITS.lessons}
              onClick={() => { const l = newLesson(); patchModule(mi, { lessons: [...m.lessons, l] }); setOpen(o => ({ ...o, [l.id]: true })); }}>
              <Plus className="w-4 h-4" aria-hidden /> Add a lesson
            </button>
          </div>
        </section>
      ))}
    </div>
  );
}
