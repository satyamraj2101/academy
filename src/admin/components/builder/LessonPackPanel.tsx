import { useRef, useState } from 'react';
import { Download, FileUp, Loader2, Undo2 } from 'lucide-react';
import { adminFetch } from '../../hooks/useD1Query';
import { toast } from '../../../lib/toast';
import { errorText } from './videoWorkflowApi';

interface Row { key: string; name: string; lessonId: string; number: string; title: string; module: string; create?: boolean; state: 'ok' | 'none' | 'held' | 'invalid'; reason?: string; problems: string[]; changes: string[]; changeRequests?: string[] }
interface Preview { issues: string[]; lessons: Row[]; counts: Record<'ok' | 'none' | 'held' | 'invalid', number> }
interface ApplyResult { key: string; number: string; title: string; state: 'applied' | 'skipped' | 'failed'; why?: string; created?: boolean }
interface ApplyAnswer { applied: number; results: ApplyResult[]; undo: unknown[]; createdModules: string[] }

const STATE: Record<Row['state'], { label: string; cls: string }> = {
  ok: { label: 'Will be saved', cls: 'bg-emerald-100 text-emerald-900' },
  none: { label: 'No change', cls: 'bg-slate-100 text-slate-700' },
  held: { label: 'Left alone', cls: 'bg-amber-100 text-amber-900' },
  invalid: { label: 'Breaks a rule', cls: 'bg-rose-100 text-rose-900' },
};
const CHUNK = 25;

/**
 * Export the lessons of a course (or one module) as a pack of JSON files, and read an edited pack back: every change is shown first, nothing is
 * saved until you apply, and an import can be undone. Lesson videos are never changed, nothing is deleted, and new lessons stay hidden.
 */
export function LessonPackPanel({ courseId, modules, onChanged }: { courseId: string; modules: { id: string; title: string }[]; onChanged: () => void }) {
  const [scope, setScope] = useState('');
  const [busy, setBusy] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [openRow, setOpenRow] = useState('');
  const [done, setDone] = useState<{ results: ApplyResult[]; undo: unknown[]; createdModules: string[] } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const exportPack = async () => {
    setBusy('export');
    try {
      const headers: Record<string, string> = {};
      try { const dev = localStorage.getItem('spotclm_admin_dev'); if (dev) headers.Authorization = `Bearer ${JSON.parse(dev).email}`; } catch { /* no dev login */ }
      const qs = new URLSearchParams({ courseId, ...(scope ? { moduleId: scope } : {}) });
      const res = await fetch(`/api/admin/academy/lesson-pack?${qs}`, { credentials: 'include', headers });
      if (!res.ok) throw new Error(await res.text());
      const blob = await res.blob();
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || 'lesson-pack.zip';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      const n = res.headers.get('X-Pack-Lessons');
      toast.success(`Exported ${n} lesson${n === '1' ? '' : 's'}`, 'Edit the files, or give the whole folder with AI-INSTRUCTIONS.md to your AI, then import it here.');
    } catch (e) { toast.error('Could not export', errorText(e)); } finally { setBusy(''); }
  };

  const form = (f: File, mode: string, extra: Record<string, string> = {}) => { const fd = new FormData(); fd.set('courseId', courseId); fd.set('file', f); fd.set('mode', mode); for (const [k, v] of Object.entries(extra)) fd.set(k, v); return fd; };
  const clearFile = () => { setFile(null); if (input.current) input.current.value = ''; };
  const read = async (f: File) => {
    setFile(f); setPreview(null); setDone(null); setBusy('preview');
    try {
      const p = await adminFetch('/academy/lesson-pack', { method: 'POST', body: form(f, 'preview') }) as Preview;
      setPreview(p); setPicked(new Set(p.lessons.filter(l => l.state === 'ok').map(l => l.key)));
    } catch (e) { toast.error('Could not read that file', errorText(e)); clearFile(); } finally { setBusy(''); }
  };
  const apply = async () => {
    if (!file || !picked.size) return;
    setBusy('apply');
    try {
      const keys = [...picked]; const results: ApplyResult[] = []; const undo: unknown[] = []; const createdModules: string[] = [];
      for (let i = 0; i < keys.length; i += CHUNK) {
        const r = await adminFetch('/academy/lesson-pack', { method: 'POST', body: form(file, 'apply', { lessonIds: JSON.stringify(keys.slice(i, i + CHUNK)) }) }) as ApplyAnswer;
        results.push(...r.results); undo.push(...r.undo); createdModules.push(...r.createdModules);
      }
      setDone({ results, undo, createdModules }); setPreview(null); clearFile();
      const n = results.filter(r => r.state === 'applied').length, made = results.filter(r => r.created).length;
      toast.success(`${n} lesson${n === 1 ? '' : 's'} saved`, made ? `${made} new lesson${made === 1 ? ' is' : 's are'} hidden from students until you publish ${made === 1 ? 'it' : 'them'}.` : 'Each edited lesson keeps its old version in its history.');
      onChanged();
    } catch (e) { toast.error('Not saved', errorText(e)); } finally { setBusy(''); }
  };
  const undo = async () => {
    if (!done) return;
    setBusy('undo');
    try {
      const r = await adminFetch('/academy/lesson-pack', { method: 'POST', body: JSON.stringify({ mode: 'undo', courseId, items: done.undo, createdModules: done.createdModules }) }) as { undone: number; modulesRemoved: number; refused: { why: string }[] };
      toast.success(`${r.undone} lesson${r.undone === 1 ? '' : 's'} put back`, r.refused.length ? `${r.refused.length} not put back: ${r.refused[0].why}.` : undefined);
      setDone(null); onChanged();
    } catch (e) { toast.error('Could not undo', errorText(e)); } finally { setBusy(''); }
  };

  const toggle = (key: string) => setPicked(s => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  const shown = preview?.lessons.filter(l => l.state !== 'none') || [];

  return (
    <details className="rounded-lg border border-slate-200 bg-white">
      <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-slate-900">Lesson packs: export lessons, edit them in bulk or with AI, import them back</summary>
      <div className="px-4 pb-4 space-y-4 text-sm text-slate-700 max-h-[70vh] overflow-y-auto">
        <p className="max-w-3xl">A pack is one JSON file per lesson with its title and content blocks. Edit the text, add or reorder blocks, or add new lesson files, then import the pack. You see every change first and pick what to save. Lesson videos are never changed, nothing is deleted, and new lessons stay hidden until you publish them.</p>

        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs font-medium text-slate-700">Export
            <select value={scope} onChange={e => setScope(e.target.value)} className="mt-1 block min-h-[40px] rounded-lg border border-slate-300 px-2 text-sm">
              <option value="">The whole course</option>
              {modules.filter(m => m.id).map(m => <option key={m.id} value={m.id}>{m.title}</option>)}
            </select>
          </label>
          <button type="button" onClick={exportPack} disabled={busy === 'export' || !modules.length} className="min-h-[40px] inline-flex items-center gap-2 px-4 rounded-lg border border-slate-300 text-sm font-medium text-slate-900 hover:bg-slate-50 disabled:opacity-50">
            {busy === 'export' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Download className="w-4 h-4" aria-hidden="true" />} Download lesson pack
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
              <button type="button" onClick={() => { setPreview(null); clearFile(); }} className="min-h-[40px] px-3 text-sm text-slate-700">Cancel</button>
            </div>
            {shown.length === 0 && <p className="text-slate-600">Nothing in this file differs from the course.</p>}
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 max-h-[50vh] overflow-y-auto">
              {shown.map(l => (
                <li key={l.key} className="px-3 py-2">
                  <div className="flex flex-wrap items-center gap-3">
                    <input type="checkbox" disabled={l.state !== 'ok'} checked={picked.has(l.key)} onChange={() => toggle(l.key)} aria-label={`Save ${l.number} ${l.title}`} />
                    <span className="font-medium text-slate-900">{l.number === 'new' ? '' : `${l.number} `}{l.title || l.name}</span>
                    {l.module && <span className="text-xs text-slate-500">{l.module}</span>}
                    <span className={`text-xs font-medium px-2 py-0.5 rounded-md ${STATE[l.state].cls}`}>{STATE[l.state].label}</span>
                    {l.create && <span className="text-xs font-medium px-2 py-0.5 rounded-md bg-violet-100 text-violet-900">New lesson, hidden</span>}
                    {l.changes.length > 0 && <button type="button" className="text-xs text-indigo-700 underline underline-offset-2" onClick={() => setOpenRow(openRow === l.key ? '' : l.key)}>{openRow === l.key ? 'Hide changes' : `${l.changes.length} change${l.changes.length === 1 ? '' : 's'}`}</button>}
                  </div>
                  {l.reason && <p className="ml-7 mt-1 text-xs text-slate-600">{l.reason}</p>}
                  {l.problems.map((p, i) => <p key={i} className="ml-7 mt-1 text-xs text-rose-800">{p}</p>)}
                  {l.changeRequests?.map((p, i) => <p key={i} className="ml-7 mt-1 text-xs text-slate-700">For a person: {p}</p>)}
                  {openRow === l.key && (
                    <ul className="ml-7 mt-2 rounded-lg bg-slate-50 p-2 text-xs space-y-1">
                      {l.changes.map((c, i) => <li key={i} className="text-slate-800">{c}</li>)}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {done && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3" role="status">
            <p className="font-medium text-emerald-950">{done.results.filter(r => r.state === 'applied').length} saved, {done.results.filter(r => r.state !== 'applied').length} not saved.</p>
            {done.results.filter(r => r.state !== 'applied').map(r => <p key={r.key} className="text-xs text-emerald-950">{r.number === 'new' ? r.title : r.number}: {r.why}</p>)}
            <button type="button" onClick={undo} disabled={busy === 'undo' || !done.undo.length} className="mt-2 min-h-[40px] inline-flex items-center gap-2 px-3 rounded-lg border border-emerald-700 text-sm font-medium text-emerald-950 hover:bg-emerald-100 disabled:opacity-50">
              {busy === 'undo' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Undo2 className="w-4 h-4" aria-hidden="true" />} Undo this import
            </button>
            <p className="mt-1 text-xs text-emerald-900">Undo is offered until you leave this page. After that, each lesson's History still has the version from before the import.</p>
          </div>
        )}
      </div>
    </details>
  );
}
