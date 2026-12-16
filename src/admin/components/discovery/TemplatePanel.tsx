import { useEffect, useRef, useState } from 'react';
import { Download, FileText, Loader2, Plus, Upload } from 'lucide-react';
import { toast } from '../../../lib/toast';
import { discoveryApi, parseError, type TemplateExtra, type TemplatePreview } from './discoveryApi';
import { BTN_PRIMARY, BTN_QUIET, CARD, Chip, INPUT } from './ui';

const KIND_TONE = { added: 'green', changed: 'amber', removed: 'red' } as const;

function save(markdown: string, name: string) {
  const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown' }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** The discovery template (D1 to D14): one markdown file anyone or any AI can fill in, the way back in as a proposal, and the tray of extra sections. */
export function TemplatePanel({ id, flush }: { id: string; flush: () => Promise<boolean> }) {
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState('');
  const [removals, setRemovals] = useState(false);
  const [preview, setPreview] = useState<TemplatePreview | null>(null);
  const [extras, setExtras] = useState<TemplateExtra[]>([]);
  const [fields, setFields] = useState<{ key: string; label: string }[]>([]);
  const [newSection, setNewSection] = useState({ title: '', help: '' });
  const [version, setVersion] = useState<number | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const loadExtras = async () => { try { const r = await discoveryApi.templateExtras(id); setExtras(r.extras); setFields(r.fields); } catch { /* the tray is optional */ } };
  useEffect(() => { void loadExtras(); discoveryApi.templateSections().then(r => setVersion(r.version)).catch(() => {}); }, [id]);

  const download = async (filled: boolean) => {
    setBusy(true);
    try {
      if (filled && !(await flush())) { toast.error('Your latest changes could not be saved, so the template would be missing them.'); return; }
      const r = await discoveryApi.templateMarkdown(filled ? id : null);
      save(r.markdown, r.filename); setVersion(r.version);
    } catch (e) { toast.error('Could not make the template', parseError(e).message); } finally { setBusy(false); }
  };
  const downloadSchema = async () => {
    try { const s = await discoveryApi.templateSchema(); save(JSON.stringify(s, null, 2), `discovery-template-schema-v${(s as any).version}.json`); }
    catch (e) { toast.error('Could not get the schema', parseError(e).message); }
  };

  const check = async (md = text, rem = removals) => {
    if (!md.trim()) return;
    setBusy(true); setPreview(null);
    try { if (await flush()) setPreview(await discoveryApi.previewTemplate(id, md, rem)); else toast.error('Your latest changes could not be saved first.'); }
    catch (e) { toast.error('This copy could not be read', parseError(e).message); } finally { setBusy(false); }
  };
  const submit = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      const r = await discoveryApi.submitTemplate(id, text, preview.baseVersion, removals);
      if (r.proposed) window.dispatchEvent(new CustomEvent('plan-changes-updated'));
      toast.success(r.proposed || r.extrasAdded ? 'Sent for approval' : 'Nothing needed changing', r.note);
      setText(''); setPreview(null); await loadExtras();
    } catch (e) { const err = parseError(e); toast.error(err.message); if (err.conflict) await check(); } finally { setBusy(false); }
  };

  const decide = async (x: TemplateExtra, choice: string, opts: { field?: string; url?: string } = {}) => {
    setBusy(true);
    try {
      const r = await discoveryApi.decideExtra(x.id, choice, opts);
      setExtras(r.extras);
      if (r.proposed) window.dispatchEvent(new CustomEvent('plan-changes-updated'));
      toast.success(choice === 'dismiss' ? 'Dismissed' : 'Decided', r.note);
    } catch (e) { toast.error(parseError(e).message); } finally { setBusy(false); }
  };
  const addSection = async () => {
    setBusy(true);
    try { const r = await discoveryApi.addTemplateSection(newSection.title, newSection.help); setVersion(r.version); setNewSection({ title: '', help: '' }); toast.success(`Section added. The template is now version ${r.version}.`); }
    catch (e) { toast.error(parseError(e).message); } finally { setBusy(false); }
  };

  const pending = extras.filter(x => x.status === 'pending');

  return (
    <section className={`${CARD} space-y-4`}>
      <div>
        <h2 className="text-base font-medium text-slate-900">The plan as one template {version !== null && <span className="text-xs font-normal text-slate-500">(version {version})</span>}</h2>
        <p className="text-xs text-slate-500">One markdown file with fixed headings that you or any AI (ChatGPT, Gemini, Claude) can fill in. Bring it back here and every change waits for approval in the Changes tab.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={() => void download(true)}><Download className="w-4 h-4" aria-hidden /> Download this plan as a template</button>
        <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => void download(false)}><FileText className="w-4 h-4" aria-hidden /> Blank template</button>
        <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => void downloadSchema()}>Schema (JSON)</button>
      </div>

      <div className="space-y-2">
        <label className="block text-sm font-medium text-slate-800" htmlFor="template-text">Bring a filled copy back</label>
        <textarea id="template-text" className={`${INPUT} font-mono min-h-[140px]`} value={text} placeholder="Paste the filled template here, or choose the file." onChange={e => { setText(e.target.value); setPreview(null); }} />
        <input ref={file} type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" className="sr-only" aria-label="Choose the filled template" onChange={async e => { const f = e.target.files?.[0]; if (!f) return; const t = await f.text(); setText(t); void check(t); if (file.current) file.current.value = ''; }} />
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => file.current?.click()}><Upload className="w-4 h-4" aria-hidden /> Choose the file</button>
          <button type="button" className={BTN_QUIET} disabled={busy || !text.trim()} onClick={() => void check()}>{busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : null} Check it</button>
        </div>
      </div>

      {preview && (
        <div className="space-y-3" aria-live="polite">
          {preview.notes.map(n => <p key={n} className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">{n}</p>)}
          {!!preview.missing.length && (
            <div><p className="text-sm font-medium text-slate-800">Missing ({preview.missing.length})</p>
              <ul className="list-disc pl-5 text-xs text-slate-700">{preview.missing.map(m => <li key={m}>{m}</li>)}</ul></div>
          )}
          {!!preview.invalid.length && (
            <div><p className="text-sm font-medium text-slate-800">Not read ({preview.invalid.length})</p>
              <ul className="list-disc pl-5 text-xs text-slate-700">{preview.invalid.map((i, k) => <li key={k}><span className="font-medium">{i.where}</span>: {i.why}</li>)}</ul></div>
          )}
          {!preview.changes.length ? <p className="text-sm text-slate-700">This copy matches the plan. Nothing to change.</p> : (
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 max-h-80 overflow-auto">
              {preview.changes.map((c, i) => (
                <li key={i} className="flex items-start gap-2 px-3 py-2 text-sm">
                  <Chip tone={KIND_TONE[c.kind]}>{c.kind}</Chip>
                  <span className="min-w-0 text-slate-800">{c.label}{c.after ? <span className="block text-xs text-slate-500 truncate">{c.after}</span> : null}</span>
                </li>
              ))}
            </ul>
          )}
          {!!preview.extras.length && <p className="text-xs text-slate-600">{preview.extras.length} extra section{preview.extras.length === 1 ? '' : 's'} ({preview.extras.map(x => x.name).join(', ')}) will wait in the tray below for a decision.</p>}
          <label className="flex items-start gap-2 text-sm text-slate-700 cursor-pointer">
            <input type="checkbox" className="mt-1" checked={removals} onChange={e => { setRemovals(e.target.checked); void check(text, e.target.checked); }} />
            <span>Also remove modules, lessons and notes that are missing from this copy</span>
          </label>
          {(preview.changes.length > 0 || preview.extras.length > 0) && (
            <div className="flex gap-2">
              <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={() => void submit()}>Send for approval</button>
              <button type="button" className={BTN_QUIET} onClick={() => setPreview(null)}>Cancel</button>
            </div>
          )}
        </div>
      )}

      <div className="space-y-2 border-t border-slate-100 pt-3">
        <h3 className="text-sm font-medium text-slate-900">Extra sections waiting {pending.length ? <Chip tone="amber">{pending.length}</Chip> : null}</h3>
        <p className="text-xs text-slate-500">Content a filled copy brought that has no place in the plan yet. The engine and the course ignore it until someone decides.</p>
        {!pending.length && <p className="text-xs text-slate-500">Nothing waiting.</p>}
        {pending.map(x => <ExtraCard key={x.id} x={x} fields={fields} busy={busy} decide={decide} />)}
      </div>

      <details className="border-t border-slate-100 pt-3">
        <summary className="text-sm font-medium text-slate-900 cursor-pointer">Add a permanent section to the template</summary>
        <p className="mt-1 text-xs text-slate-500">Every plan's template gets this section from now on, and the template's version goes up by one. Older copies still import; the new section stays empty.</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <input className={INPUT} aria-label="Section title" placeholder="Title, for example Grading rubric" value={newSection.title} onChange={e => setNewSection(s => ({ ...s, title: e.target.value }))} />
          <input className={INPUT} aria-label="What goes in it" placeholder="What goes in it, in one line" value={newSection.help} onChange={e => setNewSection(s => ({ ...s, help: e.target.value }))} />
        </div>
        <button type="button" className={`${BTN_QUIET} mt-2`} disabled={busy || newSection.title.trim().length < 2} onClick={() => void addSection()}><Plus className="w-4 h-4" aria-hidden /> Add the section</button>
      </details>
    </section>
  );
}

function ExtraCard({ x, fields, busy, decide }: { x: TemplateExtra; fields: { key: string; label: string }[]; busy: boolean; decide: (x: TemplateExtra, c: string, o?: { field?: string; url?: string }) => Promise<void> }) {
  const [field, setField] = useState(x.fit.field || fields[0]?.key || '');
  const [url, setUrl] = useState('');
  return (
    <div className="rounded-lg border border-slate-200 p-3 space-y-2">
      <div className="flex items-baseline justify-between gap-2"><p className="text-sm font-medium text-slate-900">{x.name}</p><span className="text-xs text-slate-500">{x.createdBy}</span></div>
      <p className="text-xs text-slate-600">Why: {x.reason}</p>
      <pre className="whitespace-pre-wrap text-xs text-slate-700 bg-slate-50 rounded p-2 max-h-40 overflow-auto">{x.content}</pre>
      <div className="text-xs text-slate-700 space-y-1">
        <p><span className="font-medium">The site already has:</span> {x.fit.handles}</p>
        <p><span className="font-medium">What it can't do yet:</span> {x.fit.cannot}</p>
        {x.fit.fromAi && <p><span className="font-medium">The filling AI suggested:</span> {x.fit.fromAi}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select className={`${INPUT} w-auto`} aria-label="Plan field" value={field} onChange={e => setField(e.target.value)}>{fields.map(f => <option key={f.key} value={f.key}>{f.label}</option>)}</select>
        <button type="button" className={BTN_QUIET} disabled={busy || !field} onClick={() => void decide(x, 'map', { field })}>Add to this field</button>
        <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => void decide(x, 'note')}>Keep as a note</button>
        <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => void decide(x, 'section')}>Make it a permanent section</button>
        <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => void decide(x, 'dismiss')}>Dismiss</button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input className={`${INPUT} sm:w-80`} aria-label="Link address" placeholder="https://… (to keep it as a link)" value={url} onChange={e => setUrl(e.target.value)} />
        <button type="button" className={BTN_QUIET} disabled={busy || !/^https:\/\//.test(url)} onClick={() => void decide(x, 'link', { url })}>Keep as a link</button>
      </div>
      <p className="text-[11px] text-slate-500">Suggested: {x.fit.options.find(o => o.choice === x.fit.suggested)?.label}. {x.fit.method}</p>
    </div>
  );
}
