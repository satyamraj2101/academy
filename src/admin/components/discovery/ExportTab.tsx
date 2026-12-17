import { useRef, useState } from 'react';
import { Download, FileArchive, Loader2, Upload } from 'lucide-react';
import { toast } from '../../../lib/toast';
import { discoveryApi, parseError, type DiscoveryDoc, type ImportPreview } from './discoveryApi';
import { BTN_PRIMARY, BTN_QUIET, CARD, Chip } from './ui';
import { TemplatePanel } from './TemplatePanel';
import { SaveAsTemplate } from './PlanTemplates';

interface Props {
  id: string; flush: () => Promise<boolean>; version: () => number;
  replaceDoc: (d: DiscoveryDoc, v: number) => void; refreshResources: () => Promise<void>;
}

const KIND_TONE = { added: 'green', changed: 'amber', removed: 'red' } as const;
const AREA: Record<string, string> = { brief: 'Brief', requirements: 'Requirements', world: 'Example world', module: 'Module', lesson: 'Lesson', note: 'Note', glossary: 'Glossary', resource: 'Resource' };

/** Everything in one zip that a person, or their own AI, can read and improve; and the way back in, with every change shown first. */
export function ExportTab({ id, flush, version, replaceDoc, refreshResources }: Props) {
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [removals, setRemovals] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const download = async () => {
    setBusy(true);
    try {
      if (!(await flush())) { toast.error('Your latest changes could not be saved, so the zip would be missing them.'); return; }
      const { blob, name } = await discoveryApi.downloadZip(id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast.success('The zip was downloaded', name);
    } catch (e) { toast.error('Could not make the zip', parseError(e).message); } finally { setBusy(false); }
  };

  const check = async (f: File, rem = removals) => {
    setBusy(true); setPreview(null);
    try { if (await flush()) setPreview(await discoveryApi.previewImport(id, f, rem)); else toast.error('Your latest changes could not be saved first.'); }
    catch (e) { toast.error('This zip could not be read', parseError(e).message); } finally { setBusy(false); }
  };

  const apply = async () => {
    if (!file || !preview) return;
    setBusy(true);
    try {
      const r = await discoveryApi.applyImport(id, file, preview.baseVersion, removals);
      await refreshResources();
      if (r.proposed) { toast.success(`${r.changes.length} change${r.changes.length === 1 ? '' : 's'} sent for approval`, 'The plan is not changed until an admin approves it in the Changes tab.'); window.dispatchEvent(new CustomEvent('plan-changes-updated')); }
      else toast.success('Nothing needed changing');
      setFile(null); setPreview(null); if (input.current) input.current.value = '';
    } catch (e) { const err = parseError(e); toast.error(err.message); if (err.conflict) await check(file); } finally { setBusy(false); }
  };

  const counts = preview ? (['added', 'changed', 'removed'] as const).map(k => [k, preview.changes.filter(c => c.kind === k).length] as const) : [];

  return (
    <div className="space-y-5">
      <TemplatePanel id={id} flush={flush} />
      <SaveAsTemplate id={id} flush={flush} defaultName="" />
      <section className={`${CARD} space-y-3`}>
        <div>
          <h2 className="text-base font-medium text-slate-900">Export the discovery</h2>
          <p className="text-xs text-slate-500">A zip with the brief, requirements, every module and lesson as a readable file, the notes, the glossary, your resources and their text, and instructions for another AI. Use it to review everything in one place, or to improve it with your own AI.</p>
        </div>
        <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={() => void download()}>
          {busy && !file ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Download className="w-4 h-4" aria-hidden />} Download the zip
        </button>
        <ol className="list-decimal pl-5 text-xs text-slate-600 space-y-1">
          <li>Download the zip and unzip it. Start with README.md.</li>
          <li>Give the folder and AI-INSTRUCTIONS.md to your own AI, or edit the files yourself.</li>
          <li>Zip the folder again and import it below. You see every change before anything is saved.</li>
        </ol>
      </section>

      <section className={`${CARD} space-y-3`}>
        <div>
          <h2 className="text-base font-medium text-slate-900">Import a zip</h2>
          <p className="text-xs text-slate-500">Read a zip made by the export, after you or your AI changed it. The plan is not changed by the import: the changes wait in the Changes tab for an admin to approve.</p>
        </div>
        <input ref={input} type="file" accept=".zip,application/zip" className="sr-only" aria-label="Choose the zip" onChange={e => { const f = e.target.files?.[0] || null; setFile(f); setPreview(null); if (f) void check(f); }} />
        <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => input.current?.click()}>
          {busy && file ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Upload className="w-4 h-4" aria-hidden />} {file ? `Chosen: ${file.name}` : 'Choose a zip'}
        </button>

        {preview && (
          <div className="space-y-3" aria-live="polite">
            {preview.fromVersion !== null && preview.fromVersion !== preview.baseVersion && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">This zip was exported from version {preview.fromVersion}, and the discovery is now at version {preview.baseVersion}. Changes made here since then are kept unless the zip changes the same thing.</p>
            )}
            {preview.issues.map(i => <p key={i} className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">{i}</p>)}
            {!preview.changes.length ? <p className="text-sm text-slate-700 flex items-center gap-2"><FileArchive className="w-4 h-4 text-slate-400" aria-hidden /> This zip matches the discovery. Nothing to change.</p> : (
              <>
                <p className="text-sm text-slate-800">{counts.filter(([, n]) => n).map(([k, n]) => `${n} ${k}`).join(', ')}</p>
                <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 max-h-80 overflow-auto">
                  {preview.changes.map((c, i) => (
                    <li key={i} className="flex items-start gap-2 px-3 py-2 text-sm">
                      <Chip tone={KIND_TONE[c.kind]}>{c.kind}</Chip>
                      <span className="text-xs text-slate-500 shrink-0 w-24">{AREA[c.area] || c.area}</span>
                      <span className="min-w-0 text-slate-800">{c.label}{c.detail ? <span className="text-slate-500">: {c.detail}</span> : null}</span>
                    </li>
                  ))}
                </ul>
                <label className="flex items-start gap-2 text-sm text-slate-700 cursor-pointer">
                  <input type="checkbox" className="mt-1" checked={removals} onChange={e => { setRemovals(e.target.checked); if (file) void check(file, e.target.checked); }} />
                  <span>Also remove what is missing from the zip <span className="text-slate-500">(lessons, notes or glossary terms whose files were deleted)</span></span>
                </label>
                <div className="flex gap-2">
                  <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={() => void apply()}>Send {preview.changes.length} change{preview.changes.length === 1 ? '' : 's'} for approval</button>
                  <button type="button" className={BTN_QUIET} onClick={() => { setFile(null); setPreview(null); if (input.current) input.current.value = ''; }}>Cancel</button>
                </div>
              </>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
