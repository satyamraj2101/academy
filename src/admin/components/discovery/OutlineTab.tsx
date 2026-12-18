import { useEffect, useMemo, useState } from 'react';
import { LongerVideo } from './LongerVideo';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Merge, Plus, Sparkles, Split, Trash2 } from 'lucide-react';
import { mergeDocLessons, splitDocLesson } from '../../../../functions/api/admin/academy/_restructure';
import { MergeDialog, SplitDialog } from '../builder/RestructureDialog';
import { LessonGaps } from './LessonGaps';
import { SourceProblems } from './SourceProblems';
import { LIMITS, newLesson, newModule, lessonsOf, type DiscoveryDoc, type DLesson, type DModule, type PlanCompare, type Readiness, type ResourceMeta } from './discoveryApi';
import { STAGE_LABEL, stageTone } from './PlanPanel';
import { BTN_QUIET, CARD, Chip, Field, INPUT, LinesField } from './ui';

interface Props {
  doc: DiscoveryDoc; update: (fn: (d: DiscoveryDoc) => DiscoveryDoc) => void; ready: Readiness; resources: ResourceMeta[];
  /** The "draft with AI" panel. It is shown while there is no outline, while a draft runs, and when asked for. */
  draft: React.ReactNode; draftBusy: boolean;
  /** The plan against the real course. Present once the course exists: every item then shows how far it is. */
  plan?: PlanCompare | null;
  /** The discovery, so the AI can be asked to fill a lesson's gaps from its documents. */
  discoveryId?: string;
}

type Sel = { kind: 'module' | 'lesson'; id: string };
const move = <T,>(arr: T[], i: number, to: number) => { if (to < 0 || to >= arr.length) return arr; const a = [...arr]; const [x] = a.splice(i, 1); a.splice(to, 0, x); return a; };
const dot = (score: number) => (score >= 100 ? 'bg-emerald-500' : score >= 60 ? 'bg-amber-400' : 'bg-rose-400');

/** Two panes: the outline on the left, the module or lesson being edited on the right. */
export function OutlineTab({ doc, update, ready, resources, draft, draftBusy, plan, discoveryId }: Props) {
  const [sel, setSel] = useState<Sel | null>(null);
  const [showDraft, setShowDraft] = useState(false);
  const [dialog, setDialog] = useState<'merge' | 'split' | null>(null);
  const flat = useMemo(() => doc.modules.flatMap((m, mi) => [{ kind: 'module' as const, id: m.id, mi }, ...m.lessons.map((l, li) => ({ kind: 'lesson' as const, id: l.id, mi, li }))]), [doc.modules]);
  const current = sel && flat.find(x => x.id === sel.id) ? sel : flat[0] ? { kind: flat[0].kind, id: flat[0].id } : null;
  useEffect(() => { if (current && (!sel || sel.id !== current.id)) setSel(current); }, [current, sel]);

  const total = lessonsOf(doc).length;
  const patchModule = (mi: number, patch: Partial<DModule>) => update(d => ({ ...d, modules: d.modules.map((m, i) => (i === mi ? { ...m, ...patch } : m)) }));
  const patchLesson = (mi: number, li: number, patch: Partial<DLesson>) => update(d => ({ ...d, modules: d.modules.map((m, i) => (i === mi ? { ...m, lessons: m.lessons.map((l, j) => (j === li ? { ...l, ...patch } : l)) } : m)) }));
  const score = (id: string) => ready.lessons.find(l => l.id === id);
  const lessonStatus = useMemo(() => new Map((plan?.modules || []).flatMap(m => m.lessons).map(l => [l.itemId, l])), [plan]);
  const moduleStatus = useMemo(() => new Map((plan?.modules || []).map(m => [m.itemId, m])), [plan]);
  const draftOpen = showDraft || draftBusy || !doc.modules.length;

  const mi = current ? flat.find(x => x.id === current.id)!.mi : 0;
  const li = current?.kind === 'lesson' ? (flat.find(x => x.id === current.id) as { li: number }).li : -1;
  const mod = doc.modules[mi], lesson = li >= 0 ? mod?.lessons[li] : undefined;
  const order = flat.filter(x => x.kind === 'lesson'), at = order.findIndex(x => x.id === current?.id);

  const addLesson = (m: number) => { const l = newLesson(); patchModule(m, { lessons: [...doc.modules[m].lessons, l] }); setSel({ kind: 'lesson', id: l.id }); };
  const addModule = () => { const m = newModule(); update(d => ({ ...d, modules: [...d.modules, m] })); setSel({ kind: 'module', id: m.id }); };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">{doc.modules.length} modules, {total} lessons. A lesson is complete with a summary, an objective, two key points and an example.</p>
        {doc.modules.length > 0 && !draftBusy && <button type="button" className={BTN_QUIET} aria-expanded={draftOpen} onClick={() => setShowDraft(s => !s)}><Sparkles className="w-4 h-4" aria-hidden /> {draftOpen ? 'Hide the AI draft panel' : 'Draft more with AI'}</button>}
      </div>
      {draftOpen && <SourceProblems resources={resources} />}
      {draftOpen && draft}

      {!doc.modules.length ? (
        <div className={`${CARD} flex flex-wrap items-center gap-3 text-sm text-slate-600`}>
          <span className="flex-1 min-w-[16rem]">There is no outline yet. Draft one with AI above, or start it yourself.</span>
          <button type="button" className={BTN_QUIET} onClick={addModule}><Plus className="w-4 h-4" aria-hidden /> Add a module</button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(240px,320px)_minmax(0,1fr)] gap-5 items-start">
          <nav aria-label="Outline" className={`${CARD} !p-2 lg:sticky lg:top-4 lg:max-h-[calc(100vh-8rem)] overflow-auto`}>
            <ul className="space-y-1">
              {doc.modules.map((m, i) => (
                <li key={m.id}>
                  <button type="button" aria-current={current?.id === m.id} aria-label={`Open module ${i + 1}`} onClick={() => setSel({ kind: 'module', id: m.id })}
                    className={`w-full flex items-center gap-2 rounded-lg px-2 min-h-[36px] text-left text-sm font-medium ${current?.id === m.id ? 'bg-slate-100 text-slate-900' : 'text-slate-800 hover:bg-slate-50'}`}>
                    <span className="w-5 text-xs text-slate-400 tabular-nums">{i + 1}</span><span className="flex-1 truncate">{m.title}</span><span className="text-xs font-normal text-slate-400 tabular-nums">{m.lessons.length}</span>
                  </button>
                  <ul className="ml-3 border-l border-slate-100 pl-1 space-y-0.5">
                    {m.lessons.map((l, j) => {
                      const sc = score(l.id);
                      return (
                        <li key={l.id}>
                          <button type="button" aria-current={current?.id === l.id} aria-label={`Open lesson ${i + 1}.${j + 1}`} onClick={() => setSel({ kind: 'lesson', id: l.id })}
                            className={`w-full flex items-center gap-2 rounded-lg px-2 min-h-[32px] text-left text-sm ${current?.id === l.id ? 'bg-slate-100 text-slate-900' : 'text-slate-600 hover:bg-slate-50'}`}>
                            <span className="w-7 text-xs text-slate-400 tabular-nums">{i + 1}.{j + 1}</span><span className="flex-1 truncate">{l.title}</span>
                            {lessonStatus.get(l.id) && <span className={`w-2 h-2 rounded-full ${lessonStatus.get(l.id)!.complete ? 'bg-emerald-500' : lessonStatus.get(l.id)!.stage === 'planned' ? 'bg-slate-300' : 'bg-amber-400'}`} title={lessonStatus.get(l.id)!.complete ? 'Complete in the course' : `${STAGE_LABEL[lessonStatus.get(l.id)!.stage]}${lessonStatus.get(l.id)!.missing.length ? `, needs ${lessonStatus.get(l.id)!.missing.join(', ')}` : ''}`} aria-label={`Course status: ${lessonStatus.get(l.id)!.complete ? 'complete' : STAGE_LABEL[lessonStatus.get(l.id)!.stage]}`} />}
                            {!lessonStatus.size && sc && <span className={`w-2 h-2 rounded-full ${dot(sc.score)}`} title={sc.score >= 100 ? 'Complete' : `Needs ${sc.missing.join(', ')}`} aria-label={sc.score >= 100 ? 'Complete' : `Needs ${sc.missing.length}`} />}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </li>
              ))}
            </ul>
            <div className="mt-2 pt-2 border-t border-slate-100">
              <button type="button" className={`${BTN_QUIET} w-full`} disabled={doc.modules.length >= LIMITS.modules} onClick={addModule}><Plus className="w-4 h-4" aria-hidden /> Add a module</button>
            </div>
          </nav>

          {mod && !lesson && (
            <section className={`${CARD} space-y-4`} aria-label={`Module ${mi + 1}`}>
              <div className="flex items-start gap-2">
                <div className="flex-1 min-w-0"><Field label="Module title" htmlFor={`mt-${mod.id}`}><input id={`mt-${mod.id}`} aria-label={`Module ${mi + 1} title`} className={`${INPUT} font-medium`} value={mod.title} onChange={e => patchModule(mi, { title: e.target.value })} /></Field></div>
                <div className="flex gap-1 pt-6">
                  <button type="button" aria-label={`Move module ${mi + 1} up`} disabled={mi === 0} className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30" onClick={() => update(d => ({ ...d, modules: move(d.modules, mi, mi - 1) }))}><ArrowUp className="w-4 h-4" aria-hidden /></button>
                  <button type="button" aria-label={`Move module ${mi + 1} down`} disabled={mi === doc.modules.length - 1} className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30" onClick={() => update(d => ({ ...d, modules: move(d.modules, mi, mi + 1) }))}><ArrowDown className="w-4 h-4" aria-hidden /></button>
                  <button type="button" aria-label={`Remove module ${mi + 1}`} className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-slate-100"
                    onClick={() => { if (!mod.lessons.length || window.confirm(`Remove the module "${mod.title}" and its ${mod.lessons.length} lessons from the outline?`)) update(d => ({ ...d, modules: d.modules.filter((_, i) => i !== mi) })); }}><Trash2 className="w-4 h-4" aria-hidden /></button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                {moduleStatus.get(mod.id) && <Chip tone={moduleStatus.get(mod.id)!.complete ? 'green' : moduleStatus.get(mod.id)!.stage === 'planned' ? 'slate' : 'amber'}>In the course: {moduleStatus.get(mod.id)!.complete ? 'complete' : moduleStatus.get(mod.id)!.stage === 'planned' ? 'not created' : 'in progress'}</Chip>}
                {moduleStatus.get(mod.id)?.missing.filter(x => x !== 'module').map(x => <span key={x}>needs a {x}</span>)}
                {moduleStatus.get(mod.id)?.drift.map(d => <Chip key={d.field} tone="red">{d.field} differs in the course</Chip>)}
                <label className="inline-flex items-center gap-2 min-h-[32px] px-2.5 rounded-lg border border-slate-200 text-xs text-slate-700 cursor-pointer">
                  <input type="checkbox" checked={mod.wantQuiz !== false} onChange={e => patchModule(mi, { wantQuiz: e.target.checked })} /> The plan expects a quiz
                </label>
              </div>
              <Field label="Description" help="What this module is about and why it comes here." htmlFor={`md-${mod.id}`}><textarea id={`md-${mod.id}`} aria-label={`Module ${mi + 1} description`} rows={3} className={INPUT} value={mod.description} onChange={e => patchModule(mi, { description: e.target.value })} /></Field>
              <LinesField label="Module objectives" help="What a learner can do after this module. Start each with a verb." rows={3} value={mod.objectives} onChange={v => patchModule(mi, { objectives: v })} />
              <div>
                <h3 className="text-xs font-medium text-slate-600 mb-1.5">Lessons in this module</h3>
                <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {mod.lessons.map((l, j) => (
                    <li key={l.id}><button type="button" className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-start gap-3" onClick={() => setSel({ kind: 'lesson', id: l.id })}>
                      <span className="w-8 text-xs text-slate-400 tabular-nums pt-0.5">{mi + 1}.{j + 1}</span><span className="min-w-0 flex-1"><span className="block text-sm font-medium text-slate-900">{l.title}</span><span className="block text-xs text-slate-500 truncate">{l.summary || 'No summary yet'}</span></span>
                      {score(l.id) && <Chip tone={score(l.id)!.score >= 100 ? 'green' : score(l.id)!.score >= 60 ? 'amber' : 'red'}>{score(l.id)!.score >= 100 ? 'Complete' : `Needs ${score(l.id)!.missing.length}`}</Chip>}
                    </button></li>
                  ))}
                </ul>
                <button type="button" className={`${BTN_QUIET} mt-2`} disabled={mod.lessons.length >= LIMITS.lessonsPerModule || total >= LIMITS.lessons} onClick={() => addLesson(mi)}><Plus className="w-4 h-4" aria-hidden /> Add a lesson</button>
              </div>
            </section>
          )}

          {mod && lesson && (
            <section className={`${CARD} space-y-4`} aria-label={`Lesson ${mi + 1}.${li + 1}`}>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <button type="button" className="underline underline-offset-2" onClick={() => setSel({ kind: 'module', id: mod.id })}>Module {mi + 1}: {mod.title}</button>
                {lessonStatus.get(lesson.id) && <Chip tone={stageTone(lessonStatus.get(lesson.id)!.stage, lessonStatus.get(lesson.id)!.complete)}>In the course: {lessonStatus.get(lesson.id)!.complete ? 'complete' : STAGE_LABEL[lessonStatus.get(lesson.id)!.stage].toLowerCase()}</Chip>}
                {lessonStatus.get(lesson.id)?.missing.length ? <span>still needs {lessonStatus.get(lesson.id)!.missing.join(', ')}</span> : null}
                {lessonStatus.get(lesson.id)?.drift.map(d => <Chip key={d.field} tone="red">{d.field === 'module' ? `moved to ${d.course} in the course` : `${d.field} differs in the course`}</Chip>)}
                {score(lesson.id) && (score(lesson.id)!.missing.length ? <Chip tone={score(lesson.id)!.score >= 60 ? 'amber' : 'red'}>Needs {score(lesson.id)!.missing.join(', ')}</Chip> : <Chip tone="green">Complete</Chip>)}
              </div>
              <Field label="Lesson title" htmlFor={`lt-${lesson.id}`}><input id={`lt-${lesson.id}`} aria-label={`Lesson ${mi + 1}.${li + 1} title`} className={`${INPUT} font-medium`} value={lesson.title} onChange={e => patchLesson(mi, li, { title: e.target.value })} /></Field>
              <LessonGaps key={lesson.id} discoveryId={discoveryId} lesson={lesson} onChange={patch => patchLesson(mi, li, patch)} />
              <fieldset>
                <legend className="text-xs font-medium text-slate-600">The plan expects this lesson to have</legend>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  <label className="inline-flex items-center gap-2 min-h-[32px] px-2.5 rounded-lg border border-slate-200 text-xs text-slate-700 cursor-pointer">
                    <input type="checkbox" checked={lesson.wantVideo !== false} onChange={e => patchLesson(mi, li, { wantVideo: e.target.checked })} /> A video
                  </label>
                  <label className="inline-flex items-center gap-2 min-h-[32px] px-2.5 rounded-lg border border-slate-200 text-xs text-slate-700 cursor-pointer">
                    <input type="checkbox" checked={lesson.wantAssignment === true} onChange={e => patchLesson(mi, li, { wantAssignment: e.target.checked })} /> An assignment
                  </label>
                </div>
              </fieldset>
              {lesson.wantVideo !== false && <LongerVideo lesson={lesson} onChange={patch => patchLesson(mi, li, patch)} longerCount={doc.modules.reduce((n, m) => n + m.lessons.filter(l => l.longer).length, 0)} total={doc.modules.reduce((n, m) => n + m.lessons.length, 0)} />}
              <Field label="Summary" help="One or two sentences on exactly what the lesson teaches." htmlFor={`sum-${lesson.id}`}>
                <textarea id={`sum-${lesson.id}`} rows={3} className={INPUT} value={lesson.summary} onChange={e => patchLesson(mi, li, { summary: e.target.value })} />
              </Field>
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                <LinesField label="Objectives" help="What a learner can do afterwards. Start each with a verb." rows={5} value={lesson.objectives} onChange={v => patchLesson(mi, li, { objectives: v })} />
                <LinesField label="Key points" help="Three to five concrete things to remember: rules, steps, values." rows={5} value={lesson.keyPoints} onChange={v => patchLesson(mi, li, { keyPoints: v })} />
              </div>
              <Field label="Example" help="One real example, scenario or sample. Names and numbers are allowed here." htmlFor={`ex-${lesson.id}`}>
                <textarea id={`ex-${lesson.id}`} rows={3} className={INPUT} value={lesson.example} onChange={e => patchLesson(mi, li, { example: e.target.value })} />
              </Field>
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                <Field label="Common mistake" help="What learners most often get wrong here." htmlFor={`mi-${lesson.id}`}><textarea id={`mi-${lesson.id}`} rows={3} className={INPUT} value={lesson.mistake} onChange={e => patchLesson(mi, li, { mistake: e.target.value })} /></Field>
                <Field label="Must include or leave out" help="Anything specific for this lesson." htmlFor={`in-${lesson.id}`}><textarea id={`in-${lesson.id}`} rows={3} className={INPUT} value={lesson.include} onChange={e => patchLesson(mi, li, { include: e.target.value })} /></Field>
              </div>
              <Field label="Notes" help="Where this was drafted from and what is still open. Not shown to learners." htmlFor={`no-${lesson.id}`}>
                <textarea id={`no-${lesson.id}`} rows={3} className={INPUT} value={lesson.notes} onChange={e => patchLesson(mi, li, { notes: e.target.value })} />
              </Field>
              {resources.length > 0 && (
                <fieldset>
                  <legend className="text-xs font-medium text-slate-600">Source material for this lesson</legend>
                  <p className="mt-0.5 mb-1.5 text-xs text-slate-500">The video engine reads the parts you tick for this lesson. Material no lesson uses is offered to all of them.</p>
                  <div className="flex flex-wrap gap-2">
                    {resources.map(r => (
                      <label key={r.id} className="inline-flex items-center gap-2 min-h-[32px] px-2.5 rounded-lg border border-slate-200 text-xs text-slate-700 cursor-pointer">
                        <input type="checkbox" checked={lesson.resourceIds.includes(r.id)} onChange={e => patchLesson(mi, li, { resourceIds: e.target.checked ? [...lesson.resourceIds, r.id] : lesson.resourceIds.filter(x => x !== r.id) })} /> {r.name}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
                <button type="button" className={BTN_QUIET} aria-label={`Move lesson ${mi + 1}.${li + 1} up`} disabled={li === 0} onClick={() => patchModule(mi, { lessons: move(mod.lessons, li, li - 1) })}><ArrowUp className="w-4 h-4" aria-hidden /></button>
                <button type="button" className={BTN_QUIET} aria-label={`Move lesson ${mi + 1}.${li + 1} down`} disabled={li === mod.lessons.length - 1} onClick={() => patchModule(mi, { lessons: move(mod.lessons, li, li + 1) })}><ArrowDown className="w-4 h-4" aria-hidden /></button>
                {doc.modules.length > 1 && (
                  <select aria-label={`Move lesson ${mi + 1}.${li + 1} to another module`} className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-2 text-sm" value="" onChange={e => {
                    const to = e.target.value; if (!to) return;
                    update(d => { const moved = d.modules[mi].lessons[li]; return { ...d, modules: d.modules.map(x => x.id === mod.id ? { ...x, lessons: x.lessons.filter(y => y.id !== moved.id) } : x.id === to ? { ...x, lessons: [...x.lessons, moved] } : x) }; });
                  }}>
                    <option value="">Move to module...</option>
                    {doc.modules.filter(x => x.id !== mod.id).map(x => <option key={x.id} value={x.id} disabled={x.lessons.length >= LIMITS.lessonsPerModule}>{x.title}</option>)}
                  </select>
                )}
                {/* once the course exists, merging and splitting is done there, and the plan follows */}
                {!lesson.lessonId && <>
                  <button type="button" className={BTN_QUIET} disabled={total < 2} onClick={() => setDialog('merge')}><Merge className="w-4 h-4" aria-hidden /> Merge</button>
                  <button type="button" className={BTN_QUIET} disabled={mod.lessons.length >= LIMITS.lessonsPerModule || total >= LIMITS.lessons} onClick={() => setDialog('split')}><Split className="w-4 h-4" aria-hidden /> Split</button>
                </>}
                {lesson.lessonId && <span className="text-xs text-slate-500">To merge or split, use the course's Curriculum tab. This plan follows.</span>}
                <button type="button" className={`${BTN_QUIET} text-rose-700`} aria-label={`Remove lesson ${mi + 1}.${li + 1}`} onClick={() => { patchModule(mi, { lessons: mod.lessons.filter((_, j) => j !== li) }); setSel({ kind: 'module', id: mod.id }); }}><Trash2 className="w-4 h-4" aria-hidden /> Remove</button>
                <span className="ml-auto flex gap-2">
                  <button type="button" className={BTN_QUIET} disabled={at <= 0} onClick={() => setSel({ kind: 'lesson', id: order[at - 1].id })}><ArrowLeft className="w-4 h-4" aria-hidden /> Previous lesson</button>
                  <button type="button" className={BTN_QUIET} disabled={at < 0 || at >= order.length - 1} onClick={() => setSel({ kind: 'lesson', id: order[at + 1].id })}>Next lesson <ArrowRight className="w-4 h-4" aria-hidden /></button>
                </span>
              </div>
              {dialog === 'merge' && (
                <MergeDialog target={{ id: lesson.id, title: lesson.title, group: mod.title }} onClose={() => setDialog(null)}
                  others={doc.modules.flatMap(m => m.lessons.filter(l => l.id !== lesson.id && !l.lessonId).map(l => ({ id: l.id, title: l.title, group: m.title })))}
                  note="Everything written in the ticked lessons moves into this one, and they are removed from the outline."
                  onMerge={(ids, title) => { update(d => mergeDocLessons(d, lesson.id, ids, title)); setDialog(null); }} />
              )}
              {dialog === 'split' && (
                <SplitDialog title={lesson.title} onClose={() => setDialog(null)}
                  items={[...lesson.objectives.map(label => ({ label, kind: 'Objective' })), ...lesson.keyPoints.map(label => ({ label, kind: 'Key point' }))]}
                  note="Choose which objectives and key points go to the new lessons. The summary, example and notes stay with the first one."
                  onSplit={(titles, assign) => { const n = lesson.objectives.length; update(d => splitDocLesson(d, lesson.id, titles, assign.slice(0, n), assign.slice(n))); setDialog(null); }} />
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
