import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Loader2 } from 'lucide-react';
import { useDiscoverySession, type SaveState } from '../../components/discovery/useDiscoverySession';
import { OverviewTab } from '../../components/discovery/OverviewTab';
import { OutlineTab } from '../../components/discovery/OutlineTab';
import { NotesTab } from '../../components/discovery/NotesTab';
import { ResourcesTab } from '../../components/discovery/ResourcesTab';
import { AgentTab, useAgentStore } from '../../components/discovery/AgentTab';
import { ExportTab } from '../../components/discovery/ExportTab';
import { FinishTab } from '../../components/discovery/FinishTab';
import { FailuresPanel, useUnseen } from '../../components/engine/FailuresPanel';
import { MemoryTab } from '../../components/discovery/MemoryTab';
import { LessonBoard } from '../../components/discovery/LessonBoard';
import { ChangesTab, usePendingChanges } from '../../components/discovery/ChangesTab';
import { BriefUpload } from '../../components/discovery/BriefUpload';
import { DraftStudio } from '../../components/discovery/DraftStudio';
import { useDraftJob } from '../../components/discovery/useDraftJob';
import { usePlanStatus } from '../../components/discovery/usePlanStatus';
import { nextStep, type TabKey } from '../../components/discovery/nextStep';
import { lessonsOf } from '../../components/discovery/discoveryApi';
import { hours } from '../../components/discovery/draftApply';
import { BTN_PRIMARY, BTN_QUIET, CARD, Chip, INPUT, Meter } from '../../components/discovery/ui';

const TABS = [
  ['overview', 'Brief'], ['outline', 'Outline'], ['notes', 'Notes'], ['resources', 'Resources'], ['agent', 'Agent'], ['export', 'Export and import'], ['board', 'Lesson board'], ['memory', 'Memory'], ['failures', 'Failures'], ['changes', 'Changes'], ['finish', 'Create the course'],
] as const;
type Tab = TabKey;

const SAVE_TEXT: Record<SaveState, string> = { saved: 'Saved', dirty: 'Unsaved changes', saving: 'Saving', error: 'Not saved', conflict: 'Not saved' };

/** One course discovery: the place where the course is planned before it exists. */
export default function DiscoveryWorkspacePage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const s = useDiscoverySession(id);
  const [tab, setTabState] = useState<Tab>(() => { try { const t = localStorage.getItem(`academy:tab:${id}`); return TABS.some(x => x[0] === t) ? t as Tab : 'overview'; } catch { return 'overview'; } });
  const setTab = (t: Tab) => { setTabState(t); try { localStorage.setItem(`academy:tab:${id}`, t); } catch { /* private mode */ } };
  const agent = useAgentStore();
  const pending = usePendingChanges(id);
  const unseenErrors = useUnseen(s.session?.course_id || undefined);
  const job = useDraftJob(id);
  const planStatus = usePlanStatus(id, s.session?.course_id ?? null);
  const wasActive = useRef(false);
  // when the background draft finishes, the documents have been read: show what was found
  useEffect(() => { if (wasActive.current && !job.active) void s.refreshResources(); wasActive.current = job.active; }, [job.active]); // eslint-disable-line react-hooks/exhaustive-deps

  if (s.loadError) return (
    <div className="max-w-2xl mx-auto space-y-3">
      <p className="text-sm text-rose-700" role="alert">{s.loadError}</p>
      <button className={BTN_QUIET} onClick={() => navigate('/admin/academy/courses/discovery')}>Back to the discoveries</button>
    </div>
  );
  if (!s.session || !s.doc || !s.ready) return <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading the discovery</div>;
  const { doc, ready } = s;
  const sum = planStatus.plan?.summary;
  const step = nextStep(doc, s.resources, ready, job.active, sum ? { percent: sum.percent, drift: sum.drift, extra: sum.extra, planned: sum.planned } : null);
  const lessons = lessonsOf(doc).length;
  // a finished "read the documents" job has no draft settings, so the minutes per lesson fall back to the default
  const perLesson = job.proposal?.options?.lessonMinutes || 8;
  const minutes = lessons * perLesson;

  return (
    <div className="w-full max-w-[1600px] mx-auto space-y-4 pb-16">
      <div className="flex items-start gap-3">
        <button aria-label="Back to the discoveries" onClick={() => navigate('/admin/academy/courses/discovery')} className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 shrink-0"><ArrowLeft className="w-5 h-5" /></button>
        <div className="min-w-0 flex-1 space-y-2">
          <input aria-label="Name of the discovery" className={`${INPUT} text-lg font-semibold`} value={s.title} onChange={e => s.setTitle(e.target.value)} />
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
            <span role="status" className={s.state === 'error' || s.state === 'conflict' ? 'text-rose-700' : ''}>{SAVE_TEXT[s.state]}</span>
            <span className="inline-flex items-center gap-2">Plan filled in <span className="w-24"><Meter value={ready.score} label="Plan filled in: how much of the plan the video engine can work from" /></span> <span className="tabular-nums">{ready.score}</span></span>
            {s.session.status === 'converted' && <Chip tone="green">Course created{sum ? `, ${sum.complete} of ${sum.lessons} lessons complete` : ''}</Chip>}
            {sum && sum.drift + sum.extra > 0 && <button type="button" className="underline underline-offset-2 text-amber-800" onClick={() => setTab('finish')}>The course differs from this plan</button>}
          </div>
        </div>
      </div>

      {s.state === 'conflict' && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900 space-y-2">
          <p>{s.error || 'Someone saved a newer version of this discovery.'}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BTN_QUIET} onClick={() => void s.reload()}>Load the newer version (drops what you just typed)</button>
            <button type="button" className={BTN_QUIET} onClick={() => void s.keepMine()}>Keep my version</button>
          </div>
        </div>
      )}
      {s.state === 'error' && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">Your changes could not be saved: {s.error} <button className="underline ml-1" onClick={() => void s.save()}>Try again</button></p>}

      <div role="tablist" aria-label="Discovery sections" className="flex gap-1 overflow-x-auto border-b border-slate-200">
        {TABS.map(([k, name]) => { const label = k === 'finish' && s.session?.course_id ? 'Course status' : name; return (
          <button key={k} role="tab" id={`tab-${k}`} aria-selected={tab === k} aria-controls="d-panel" onClick={() => setTab(k)}
            className={`shrink-0 min-h-[44px] px-3 text-sm border-b-2 -mb-px ${tab === k ? 'border-indigo-600 text-slate-900 font-medium' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
            {label}{k === 'outline' && doc.modules.length ? <span className="ml-1.5 text-xs text-slate-400 tabular-nums">{doc.modules.length}</span> : null}{k === 'failures' && unseenErrors ? <span className="ml-1.5 text-xs rounded-full bg-rose-100 text-rose-900 px-1.5 tabular-nums">{unseenErrors}</span> : null}{k === 'changes' && pending.count ? <span className="ml-1.5 text-xs rounded-full bg-amber-100 text-amber-900 px-1.5 tabular-nums">{pending.count}</span> : null}{k === 'resources' && s.resources.length ? <span className="ml-1.5 text-xs text-slate-400 tabular-nums">{s.resources.length}</span> : null}
          </button>
        ); })}
      </div>

      <div className="xl:hidden"><NextCard step={step} onGo={setTab} /></div>
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-6 items-start">
        <div id="d-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="min-w-0">
          {tab === 'overview' && (
            <div className="space-y-5">
              <BriefUpload id={id} doc={doc} update={s.update} flush={s.save} refreshResources={s.refreshResources} />
              <OverviewTab doc={doc} update={s.update} />
            </div>
          )}
          {tab === 'outline' && <OutlineTab discoveryId={id} doc={doc} update={s.update} plan={planStatus.plan} ready={ready} resources={s.resources} draftBusy={job.active || !!job.proposal} draft={<DraftStudio doc={doc} resources={s.resources} job={job} update={s.update} flush={s.save} />} />}
          {tab === 'notes' && <NotesTab doc={doc} update={s.update} />}
          {tab === 'resources' && <ResourcesTab id={id} resources={s.resources} refresh={s.refreshResources} update={s.update} job={job} flush={s.save} />}
          {tab === 'agent' && <AgentTab id={id} doc={doc} update={s.update} flush={s.save} store={agent} />}
          {tab === 'export' && <ExportTab id={id} flush={s.save} version={s.version} replaceDoc={s.replaceDoc} refreshResources={s.refreshResources} />}
          {tab === 'board' && <LessonBoard id={id} courseId={s.session.course_id} />}
          {tab === 'failures' && (s.session.course_id ? <FailuresPanel courseId={s.session.course_id} /> : <p className="text-sm text-slate-500">Failures appear once the course exists.</p>)}
          {tab === 'memory' && <MemoryTab courseId={s.session.course_id} />}
          {tab === 'changes' && <ChangesTab id={id} flush={s.save} reload={s.reload} onCount={pending.refresh} />}
          {tab === 'finish' && <FinishTab id={id} doc={doc} ready={ready} status={s.session.status} courseId={s.session.course_id} flush={s.save} version={s.version} reload={s.reload} onOpenOutline={() => setTab('outline')} plan={planStatus.plan} planLoading={planStatus.loading} planError={planStatus.error} refreshPlan={planStatus.refresh} />}
        </div>

        <aside aria-label="Where you are" className="hidden xl:block xl:sticky xl:top-4 space-y-4">
          <NextCard step={step} onGo={setTab} />
          <section className={`${CARD} space-y-3`} aria-labelledby="rail-ready">
            <div className="flex items-center justify-between"><h2 id="rail-ready" className="text-sm font-medium text-slate-900">Plan filled in</h2><span className="text-sm tabular-nums text-slate-700">{ready.score}</span></div>
            <Meter value={ready.score} label="Plan filled in" />
            <p className="text-xs text-slate-500">How much of the plan the video engine can work from. It says nothing about the lessons themselves{sum ? `: ${sum.complete} of ${sum.lessons} are complete in the course.` : ', which exist once the course is created.'}</p>
            <dl className="grid grid-cols-3 gap-2 text-center">
              {([['Modules', doc.modules.length], ['Lessons', lessons], ['Documents', s.resources.length]] as const).map(([k, v]) => <div key={k}><dd className="text-lg font-medium text-slate-900 tabular-nums">{v}</dd><dt className="text-xs text-slate-500">{k}</dt></div>)}
            </dl>
            {lessons > 0 && <p className="text-xs text-slate-500 tabular-nums">About {hours(minutes)} of video at {perLesson} minutes a lesson.</p>}
            {ready.blocking.length > 0 && <ul className="space-y-1 text-xs text-slate-700">{ready.blocking.slice(0, 4).map(b => <li key={b} className="flex gap-2"><span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-rose-400 shrink-0" aria-hidden />{b}</li>)}</ul>}
            {!ready.blocking.length && ready.warnings.length > 0 && <ul className="space-y-1 text-xs text-slate-600">{ready.warnings.slice(0, 3).map(b => <li key={b} className="flex gap-2"><span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" aria-hidden />{b}</li>)}</ul>}
          </section>
        </aside>
      </div>
    </div>
  );
}

function NextCard({ step, onGo }: { step: ReturnType<typeof nextStep>; onGo: (t: Tab) => void }) {
  return (
    <section className="rounded-xl border border-indigo-200 bg-white p-4 space-y-2" aria-labelledby="next-step">
      <p className="text-xs font-medium text-indigo-700">Next step</p>
      <h2 id="next-step" className="text-sm font-medium text-slate-900">{step.title}</h2>
      <p className="text-xs leading-relaxed text-slate-600">{step.why}</p>
      <button type="button" className={`${BTN_PRIMARY} w-full`} onClick={() => onGo(step.tab)}>Go to {TABS.find(t => t[0] === step.tab)?.[1].toLowerCase()} <ArrowRight className="w-4 h-4" aria-hidden /></button>
    </section>
  );
}
