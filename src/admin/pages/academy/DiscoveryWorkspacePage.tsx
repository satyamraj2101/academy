import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { toast } from '../../../lib/toast';
import { discoveryApi, parseError } from '../../components/discovery/discoveryApi';
import { useDiscoverySession, type SaveState } from '../../components/discovery/useDiscoverySession';
import { OverviewTab } from '../../components/discovery/OverviewTab';
import { OutlineTab } from '../../components/discovery/OutlineTab';
import { NotesTab } from '../../components/discovery/NotesTab';
import { ResourcesTab } from '../../components/discovery/ResourcesTab';
import { AgentTab, useAgentStore } from '../../components/discovery/AgentTab';
import { ExportTab } from '../../components/discovery/ExportTab';
import { FinishTab } from '../../components/discovery/FinishTab';
import { BTN_QUIET, Chip, INPUT, Meter } from '../../components/discovery/ui';

const TABS = [
  ['overview', 'Brief'], ['outline', 'Outline'], ['notes', 'Notes'], ['resources', 'Resources'], ['agent', 'Agent'], ['export', 'Export and import'], ['finish', 'Create the course'],
] as const;
type Tab = typeof TABS[number][0];

const SAVE_TEXT: Record<SaveState, string> = { saved: 'Saved', dirty: 'Unsaved changes', saving: 'Saving', error: 'Not saved', conflict: 'Not saved' };

/** One course discovery: the place where the course is planned before it exists. */
export default function DiscoveryWorkspacePage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const s = useDiscoverySession(id);
  const [tab, setTab] = useState<Tab>('overview');
  const [drafting, setDrafting] = useState(false);
  const agent = useAgentStore();

  if (s.loadError) return (
    <div className="max-w-2xl mx-auto space-y-3">
      <p className="text-sm text-rose-700" role="alert">{s.loadError}</p>
      <button className={BTN_QUIET} onClick={() => navigate('/admin/academy/courses/discovery')}>Back to the discoveries</button>
    </div>
  );
  if (!s.session || !s.doc || !s.ready) return <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading the discovery</div>;
  const { doc, ready } = s;

  const draftOutline = async () => {
    setDrafting(true);
    try {
      if (!(await s.save())) { toast.error('Your latest changes could not be saved first.'); return; }
      const r = await discoveryApi.outline(id);
      s.update(d => ({ ...d, modules: [...d.modules, ...r.modules] }));
      toast.success(`${r.modules.length} modules proposed`, 'Read them through. Nothing is final until you create the course.');
    } catch (e) { toast.error(parseError(e).message); } finally { setDrafting(false); }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-4 pb-16">
      <div className="flex items-start gap-3">
        <button aria-label="Back to the discoveries" onClick={() => navigate('/admin/academy/courses/discovery')} className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 shrink-0"><ArrowLeft className="w-5 h-5" /></button>
        <div className="min-w-0 flex-1 space-y-2">
          <input aria-label="Name of the discovery" className={`${INPUT} text-lg font-semibold`} value={s.title} onChange={e => s.setTitle(e.target.value)} />
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
            <span role="status" className={s.state === 'error' || s.state === 'conflict' ? 'text-rose-700' : ''}>{SAVE_TEXT[s.state]}</span>
            <span className="inline-flex items-center gap-2">Ready for the video engine <span className="w-24"><Meter value={ready.score} label="Ready for the video engine" /></span> <span className="tabular-nums">{ready.score}</span></span>
            {s.session.status === 'converted' && <Chip tone="green">Course created</Chip>}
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
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" id={`tab-${k}`} aria-selected={tab === k} aria-controls="d-panel" onClick={() => setTab(k)}
            className={`shrink-0 min-h-[44px] px-3 text-sm border-b-2 -mb-px ${tab === k ? 'border-indigo-600 text-slate-900 font-medium' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
            {label}{k === 'outline' && doc.modules.length ? <span className="ml-1.5 text-xs text-slate-400 tabular-nums">{doc.modules.length}</span> : null}{k === 'resources' && s.resources.length ? <span className="ml-1.5 text-xs text-slate-400 tabular-nums">{s.resources.length}</span> : null}
          </button>
        ))}
      </div>

      <div id="d-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === 'overview' && <OverviewTab doc={doc} update={s.update} />}
        {tab === 'outline' && <OutlineTab doc={doc} update={s.update} ready={ready} resources={s.resources} onDraft={draftOutline} drafting={drafting} />}
        {tab === 'notes' && <NotesTab doc={doc} update={s.update} />}
        {tab === 'resources' && <ResourcesTab id={id} resources={s.resources} refresh={s.refreshResources} update={s.update} />}
        {tab === 'agent' && <AgentTab id={id} doc={doc} update={s.update} flush={s.save} store={agent} />}
        {tab === 'export' && <ExportTab id={id} flush={s.save} version={s.version} replaceDoc={s.replaceDoc} refreshResources={s.refreshResources} />}
        {tab === 'finish' && <FinishTab id={id} doc={doc} ready={ready} status={s.session.status} courseId={s.session.course_id} flush={s.save} version={s.version} reload={s.reload} onOpenOutline={() => setTab('outline')} />}
      </div>
    </div>
  );
}
