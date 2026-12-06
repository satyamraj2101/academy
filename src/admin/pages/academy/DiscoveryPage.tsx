import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Loader2, Trash2 } from 'lucide-react';
import { toast } from '../../../lib/toast';
import { discoveryApi, parseError, type SessionRow } from '../../components/discovery/discoveryApi';
import { BTN_PRIMARY, CARD, Chip, INPUT } from '../../components/discovery/ui';

const STEPS = [
  ['Describe', 'Write the brief: who the course is for, the goal, what it must and must not cover.'],
  ['Outline', 'Say how many modules and how long each lesson is. The AI reads every document in full and drafts the modules and lessons, each with a summary, objectives, key points and an example.'],
  ['Add your material', 'Attach documents, slides, transcripts and notes. The agent and the video engine read them.'],
  ['Align', 'The discovery agent asks what is missing and checks that everything lines up.'],
  ['Export or create', 'Export a zip to improve with your own AI and import it back, or create the course. The video engine receives all of it.'],
] as const;

const when = (s?: string) => (s ? new Date(s).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : '');

/** Where "Create course" starts: a discovery session before the course exists. */
export default function DiscoveryPage() {
  const navigate = useNavigate();
  const [rows, setRows] = useState<SessionRow[] | null>(null);
  const [error, setError] = useState('');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => { try { setRows(await discoveryApi.list()); setError(''); } catch (e) { setError(parseError(e).message); } };
  useEffect(() => { void load(); }, []);

  const start = async () => {
    setBusy(true);
    try { const r = await discoveryApi.create(title.trim() || 'Untitled discovery', title.trim() ? { brief: { topic: title.trim() } as any } : undefined); navigate(`/admin/academy/courses/discovery/${r.id}`); }
    catch (e) { toast.error('Could not start the discovery', parseError(e).message); setBusy(false); }
  };
  const remove = async (r: SessionRow) => {
    if (!window.confirm(`Delete the discovery "${r.title}" and its resources?${r.course_id ? ' The course made from it stays.' : ''}`)) return;
    try { await discoveryApi.remove(r.id); await load(); } catch (e) { toast.error(parseError(e).message); }
  };

  return (
    <div className="w-full max-w-[1600px] mx-auto space-y-6 pb-16">
      <div className="flex items-center gap-3">
        <button aria-label="Back to courses" onClick={() => navigate('/admin/academy/courses')} className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 shrink-0"><ArrowLeft className="w-5 h-5" /></button>
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-semibold text-slate-900">Course discovery</h1>
          <p className="text-sm text-slate-500 mt-0.5">Plan the course properly first. The plan is what the lessons and the videos are made from.</p>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,5fr)_minmax(0,4fr)] gap-6 items-start">
      <section className={`${CARD} space-y-4`} aria-labelledby="d-start">
        <h2 id="d-start" className="text-base font-medium text-slate-900">Start a discovery</h2>
        <ol className="space-y-2">
          {STEPS.map(([t, d], i) => (
            <li key={t} className="flex gap-3 text-sm"><span className="w-5 shrink-0 text-xs font-mono text-slate-400 pt-0.5 tabular-nums">{i + 1}</span><span><span className="font-medium text-slate-900">{t}.</span> <span className="text-slate-600">{d}</span></span></li>
          ))}
        </ol>
        <div className="flex flex-col sm:flex-row gap-2">
          <label htmlFor="d-title" className="sr-only">Topic or name</label>
          <input id="d-title" className={INPUT} value={title} onChange={e => setTitle(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !busy) void start(); }} placeholder="What is the course about? For example: Contract redlining fundamentals" />
          <button type="button" className={`${BTN_PRIMARY} shrink-0`} disabled={busy} onClick={() => void start()}>{busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : null} Start the discovery</button>
        </div>
        <p className="text-xs text-slate-500">Already have a plan, or want it quick? <Link className="underline underline-offset-2" to="/admin/academy/courses/wizard">Generate a course with AI</Link> or <Link className="underline underline-offset-2" to="/admin/academy/courses/new">create an empty course</Link>.</p>
      </section>

      <section aria-labelledby="d-list" className="space-y-3 xl:sticky xl:top-4">
        <h2 id="d-list" className="text-base font-medium text-slate-900">Your discoveries</h2>
        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        {!rows && !error && <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading</p>}
        {rows && !rows.length && <p className={`${CARD} text-sm text-slate-500`}>No discoveries yet.</p>}
        <ul className="space-y-2">
          {rows?.map(r => (
            <li key={r.id} className={`${CARD} !p-3 flex flex-wrap items-center gap-3`}>
              <Link to={`/admin/academy/courses/discovery/${r.id}`} className="min-w-0 flex-1 group">
                <span className="block font-medium text-slate-900 group-hover:underline truncate">{r.title}</span>
                <span className="block text-xs text-slate-500">{r.modules} modules, {r.lessons} lessons{r.updated_at ? `, edited ${when(r.updated_at)}` : ''}</span>
              </Link>
              {r.status === 'converted' ? <Chip tone="green">Course created</Chip> : <Chip tone={r.ready ? 'green' : 'amber'}>{r.ready ? `Ready, ${r.score}` : `Draft, ${r.score}`}</Chip>}
              <button type="button" aria-label={`Delete ${r.title}`} className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-slate-100" onClick={() => void remove(r)}><Trash2 className="w-4 h-4" aria-hidden /></button>
            </li>
          ))}
        </ul>
      </section>
      </div>
    </div>
  );
}
