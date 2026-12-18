import { useRef, useState } from 'react';
import { Download, FileUp, Loader2, Undo2 } from 'lucide-react';
import { adminFetch } from '../../hooks/useD1Query';
import { toast } from '../../../lib/toast';
import { errorText } from './videoWorkflowApi';
import type { ModuleLite } from './ScriptsPanel';

interface Change { sceneId: string; fields: string[]; before: Record<string, string>; after: Record<string, string> }
interface Row { newVersion?: boolean; name: string; lessonId: string; number: string; title: string; state: 'ok' | 'none' | 'held' | 'invalid'; reason?: string; problems: string[]; repairs: string[]; changeRequests?: string[]; changes: Change[] }
interface Preview { issues: string[]; lessons: Row[]; counts: Record<'ok' | 'none' | 'held' | 'invalid', number> }
interface ApplyResult { lessonId: string; number: string; state: 'applied' | 'skipped' | 'failed'; why?: string; changed?: number }

const STATE: Record<Row['state'], { label: string; cls: string }> = {
  ok: { label: 'Will be saved', cls: 'bg-emerald-100 text-emerald-900' },
  none: { label: 'No change', cls: 'bg-slate-100 text-slate-700' },
  held: { label: 'Left alone', cls: 'bg-amber-100 text-amber-900' },
  invalid: { label: 'Breaks a rule', cls: 'bg-rose-100 text-rose-900' },
};
const CHUNK = 25;
/** The same repair is reported once per scene; show each kind once with how many scenes it touched. */
function summariseRepairs(repairs: string[]): string[] {
  const n = new Map<string, number>();
  for (const r of repairs) { const k = r.replace(/^scene [^:]+: /, ''); n.set(k, (n.get(k) || 0) + 1); }
  return [...n].map(([k, c]) => (c > 1 ? `${k} (${c} scenes)` : k));
}

/** Export the scripts of a course (or one module) as a pack, and read an edited pack back: every change is shown first, nothing is saved until you apply, and an import can be undone. */
export function ScriptPackPanel({ courseId, modules, onChanged }: { courseId: string; modules: ModuleLite[]; onChanged: () => void }) {
  const [scope, setScope] = useState('');
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [withVideo, setWithVideo] = useState(false);
  const [busy, setBusy] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [openRow, setOpenRow] = useState('');
  const [done, setDone] = useState<{ batchId: string; results: ApplyResult[] } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const exportPack = async () => {
    setBusy('export');
    try {
      const headers: Record<string, string> = {};
      try { const dev = localStorage.getItem('spotclm_admin_dev'); if (dev) headers.Authorization = `Bearer ${JSON.parse(dev).email}`; } catch { /* no dev login */ }
      const qs = new URLSearchParams({ courseId, ...(scope ? { moduleId: scope } : {}), ...(onlyOpen ? { onlyOpen: '1' } : {}), ...(withVideo ? { includeVideo: '1' } : {}) });
      const res = await fetch(`/api/admin/academy/script-pack?${qs}`, { credentials: 'include', headers });
      if (!res.ok) throw new Error(await res.text());
      const blob = await res.blob();
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || 'script-pack.zip';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      const n = res.headers.get('X-Pack-Lessons'), left = Number(res.headers.get('X-Pack-Left') || 0);
      toast.success(`Exported ${n} lesson${n === '1' ? '' : 's'}`, left ? `${left} left out; manifest.json in the pack says why.` : 'Give the whole folder, with AI-INSTRUCTIONS.md, to your AI.');
    } catch (e) { toast.error('Could not export', errorText(e)); } finally { setBusy(''); }
  };

  const form = (f: File, mode: string, extra: Record<string, string> = {}) => { const fd = new FormData(); fd.set('courseId', courseId); fd.set('file', f); fd.set('mode', mode); for (const [k, v] of Object.entries(extra)) fd.set(k, v); return fd; };
  const read = async (f: File) => {
    setFile(f); setPreview(null); setDone(null); setBusy('preview');
    try {
      const p = await adminFetch('/academy/script-pack', { method: 'POST', body: form(f, 'preview') }) as Preview;
      setPreview(p); setPicked(new Set(p.lessons.filter(l => l.state === 'ok').map(l => l.lessonId)));
    } catch (e) { toast.error('Could not read that file', errorText(e)); setFile(null); } finally { setBusy(''); }
  };
  const apply = async () => {
    if (!file || !picked.size) return;
    setBusy('apply');
    try {
      const ids = [...picked]; let batchId = ''; const results: ApplyResult[] = [];
      for (let i = 0; i < ids.length; i += CHUNK) {
        const r = await adminFetch('/academy/script-pack', { method: 'POST', body: form(file, 'apply', { lessonIds: JSON.stringify(ids.slice(i, i + CHUNK)), ...(batchId ? { batchId } : {}) }) }) as { batchId: string; results: ApplyResult[] };
        batchId = r.batchId; results.push(...r.results);
      }
      setDone({ batchId, results }); setPreview(null); setFile(null); if (input.current) input.current.value = '';
      const n = results.filter(r => r.state === 'applied').length;
      toast.success(`${n} lesson${n === 1 ? '' : 's'} saved`, 'Nothing was approved and no video was started.');
      onChanged();
    } catch (e) { toast.error('Not saved', errorText(e)); } finally { setBusy(''); }
  };
  const undo = async () => {
    if (!done) return;
    setBusy('undo');
    try {
      const r = await adminFetch('/academy/script-pack', { method: 'POST', body: JSON.stringify({ mode: 'undo', courseId, batchId: done.batchId }) }) as { undone: number; refused: { why: string }[] };
      toast.success(`${r.undone} lesson${r.undone === 1 ? '' : 's'} put back`, r.refused.length ? `${r.refused.length} not put back: ${r.refused[0].why}.` : undefined);
      setDone(null); onChanged();
    } catch (e) { toast.error('Could not undo', errorText(e)); } finally { setBusy(''); }
  };

  return (
    <details className="mt-3 rounded-lg border border-slate-200 bg-white">
      <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-slate-900">Script packs: export, edit with AI, import back</summary>
      <div className="px-4 pb-4 space-y-4 text-sm text-slate-700 max-h-[65vh] overflow-y-auto">
        <p className="max-w-3xl">A pack is one JSON file per lesson with only the words of each scene. Another AI can edit it. When you import it you see every change first; lessons you did not touch, and the cards and camera, are never changed. Nothing here approves a script or starts a video.</p>

        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs font-medium text-slate-700">Export
            <select value={scope} onChange={e => setScope(e.target.value)} className="mt-1 block min-h-[40px] rounded-lg border border-slate-300 px-2 text-sm">
              <option value="">The whole course</option>
              {modules.filter(m => m.id).map(m => <option key={m.id} value={m.id}>{m.title}</option>)}
            </select>
          </label>
          <label className="inline-flex items-center gap-2 min-h-[40px]"><input type="checkbox" checked={onlyOpen} onChange={e => setOnlyOpen(e.target.checked)} /> Only lessons with open review flags</label>
          <label className="inline-flex items-center gap-2 min-h-[40px]" title="Their changes are saved as a new version in review. The live video is not touched until you approve that version, which starts a paid render."><input type="checkbox" checked={withVideo} onChange={e => setWithVideo(e.target.checked)} /> Include lessons that already have a video</label>
          <button type="button" onClick={exportPack} disabled={busy === 'export'} className="min-h-[40px] inline-flex items-center gap-2 px-4 rounded-lg border border-slate-300 text-sm font-medium text-slate-900 hover:bg-slate-50 disabled:opacity-50">
            {busy === 'export' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Download className="w-4 h-4" aria-hidden="true" />} Download pack
          </button>
        </div>

        <div>
          <label className="min-h-[40px] inline-flex items-center gap-2 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium cursor-pointer">
            {busy === 'preview' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <FileUp className="w-4 h-4" aria-hidden="true" />} Choose a pack or lesson file to import
            <input ref={input} type="file" accept=".zip,.json,application/zip,application/json" className="sr-only" onChange={e => { const f = e.target.files?.[0]; if (f) void read(f); }} />
          </label>
          <span className="ml-3 text-xs text-slate-500">Shows the changes first; saves nothing yet.</span>
        </div>

        {preview && (
          <div className="space-y-2">
            <p className="font-medium text-slate-900">{preview.counts.ok} to save · {preview.counts.none} unchanged · {preview.counts.held} left alone · {preview.counts.invalid} break a rule</p>
            {preview.issues.map((s, i) => <p key={i} className="text-amber-900">{s}</p>)}
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={apply} disabled={!picked.size || busy === 'apply'} className="min-h-[40px] inline-flex items-center gap-2 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-medium disabled:opacity-50">
                {busy === 'apply' && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />} Save {picked.size} lesson{picked.size === 1 ? '' : 's'}
              </button>
              <button type="button" onClick={() => { setPreview(null); setFile(null); if (input.current) input.current.value = ''; }} className="min-h-[40px] px-3 text-sm text-slate-700">Cancel</button>
            </div>
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 max-h-[45vh] overflow-y-auto">
              {preview.lessons.filter(l => l.state !== 'none').map(l => (
                <li key={l.lessonId} className="px-3 py-2">
                  <div className="flex flex-wrap items-center gap-3">
                    <input type="checkbox" disabled={l.state !== 'ok'} checked={picked.has(l.lessonId)} onChange={() => setPicked(s => { const n = new Set(s); n.has(l.lessonId) ? n.delete(l.lessonId) : n.add(l.lessonId); return n; })} aria-label={`Save ${l.number} ${l.title}`} />
                    <span className="font-medium text-slate-900">{l.number} {l.title}</span>
                    <span className={`text-xs font-medium px-2 py-0.5 rounded-md ${STATE[l.state].cls}`}>{STATE[l.state].label}</span>
                    {l.newVersion && <span className="text-xs font-medium px-2 py-0.5 rounded-md bg-violet-100 text-violet-900" title="This lesson has a video. Saving makes a new version in review; the live video stays until you approve it.">New version, video stays</span>}
                    {l.changes.length > 0 && <button type="button" className="text-xs text-indigo-700 underline underline-offset-2" onClick={() => setOpenRow(openRow === l.lessonId ? '' : l.lessonId)}>{l.changes.length} scene{l.changes.length === 1 ? '' : 's'} changed</button>}
                  </div>
                  {l.reason && <p className="ml-7 mt-1 text-xs text-slate-600">{l.reason}</p>}
                  {l.problems.map((p, i) => <p key={i} className="ml-7 mt-1 text-xs text-rose-800">{p}</p>)}
                  {summariseRepairs(l.repairs).map((p, i) => <p key={i} className="ml-7 mt-1 text-xs text-sky-900">Fixed for you: {p}</p>)}
                  {l.changeRequests?.map((p, i) => <p key={i} className="ml-7 mt-1 text-xs text-slate-700">For a person: {p}</p>)}
                  {openRow === l.lessonId && l.changes.map(c => (
                    <div key={c.sceneId} className="ml-7 mt-2 rounded-lg bg-slate-50 p-2 text-xs">
                      <p className="font-medium text-slate-800">Scene {c.sceneId}: {c.fields.join(', ')}</p>
                      {c.fields.map(f => (
                        <div key={f} className="mt-1 grid gap-1 sm:grid-cols-2">
                          <p className="text-slate-600"><span className="font-medium">Was ({f}):</span> {c.before[f]}</p>
                          <p className="text-slate-900"><span className="font-medium">Now:</span> {c.after[f]}</p>
                        </div>
                      ))}
                    </div>
                  ))}
                </li>
              ))}
            </ul>
          </div>
        )}

        {done && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3" role="status">
            <p className="font-medium text-emerald-950">{done.results.filter(r => r.state === 'applied').length} saved, {done.results.filter(r => r.state !== 'applied').length} not saved.</p>
            {done.results.filter(r => r.state !== 'applied').map(r => <p key={r.lessonId} className="text-xs text-emerald-950">{r.number}: {r.why}</p>)}
            <button type="button" onClick={undo} disabled={busy === 'undo'} className="mt-2 min-h-[40px] inline-flex items-center gap-2 px-3 rounded-lg border border-emerald-700 text-sm font-medium text-emerald-950 hover:bg-emerald-100 disabled:opacity-50">
              {busy === 'undo' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Undo2 className="w-4 h-4" aria-hidden="true" />} Undo this import
            </button>
          </div>
        )}
      </div>
    </details>
  );
}
