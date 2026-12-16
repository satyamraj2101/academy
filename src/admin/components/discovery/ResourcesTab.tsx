import { useRef, useState } from 'react';
import { Download, FileText, Link2, Loader2, ScanText, Trash2, Upload } from 'lucide-react';
import { toast } from '../../../lib/toast';
import { SourceProblems } from './SourceProblems';
import { discoveryApi, parseError, LIMITS, type Analysis, type DiscoveryDoc, type ResourceMeta } from './discoveryApi';
import type { DraftJobState } from './useDraftJob';
import { BTN_PRIMARY, BTN_QUIET, CARD, Chip, Field, INPUT } from './ui';

interface Props { id: string; resources: ResourceMeta[]; refresh: () => Promise<void>; update: (fn: (d: DiscoveryDoc) => DiscoveryDoc) => void; job: DraftJobState; flush: () => Promise<boolean> }

const size = (n: number) => (n > 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : n > 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);
const state = (r: ResourceMeta) => r.kind === 'link' ? (r.chars ? { t: 'Your summary is read', tone: 'green' as const } : { t: 'Link only: add a summary so the AI can use it', tone: 'amber' as const })
  : r.extracted === 'ok' || r.kind === 'text' ? { t: `${r.chars.toLocaleString('en-US')} characters read`, tone: 'green' as const }
  : r.extracted === 'failed' ? { t: 'Text could not be read: paste it below', tone: 'red' as const } : { t: 'Kept as a file, no text to read', tone: 'amber' as const };

/** What the creator attaches: files, pasted text and links. The text is what the agent and the video engine read. */
export function ResourcesTab({ id, resources, refresh, update, job, flush }: Props) {
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'text' | 'link' | null>(null);
  const [name, setName] = useState(''), [text, setText] = useState(''), [url, setUrl] = useState(''), [note, setNote] = useState('');
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [found, setFound] = useState<{ id: string; a: Analysis | null } | null>(null);
  const unread = resources.filter(r => r.chars > 0 && !r.analyzed_at).length;
  const file = useRef<HTMLInputElement>(null);
  const chars = resources.reduce((n, r) => n + r.chars, 0);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try { await fn(); await refresh(); if (ok) toast.success(ok); return true; } catch (e) { toast.error(parseError(e).message); return false; } finally { setBusy(false); }
  };
  const reset = () => { setMode(null); setName(''); setText(''); setUrl(''); setNote(''); };

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    for (const f of Array.from(files)) {
      setBusy(true);
      try {
        const r = await discoveryApi.addFile(id, f);
        if (r.extracted === 'failed') toast.error(`${f.name} was added, but its text could not be read`, 'Open it and paste the text so the AI can use it.');
        else if (r.extracted === 'none') toast.success(`${f.name} was added as a file`, 'It has no text the AI can read.');
        else toast.success(`${f.name} was added`);
      } catch (e) { toast.error(`${f.name} was not added`, parseError(e).message); } finally { setBusy(false); }
    }
    await refresh();
    if (file.current) file.current.value = '';
  };

  return (
    <div className="space-y-4">
      <SourceProblems resources={resources} />
      <section className={`${CARD} space-y-3`}>
        <div>
          <h2 className="text-base font-medium text-slate-900">Resources</h2>
          <p className="text-xs text-slate-500">Everything the course should be built from: documents, slide decks, transcripts, policies, links. The text is read by the agent and passed to the video engine. {resources.length} of {LIMITS.resources} resources, {chars.toLocaleString('en-US')} of {LIMITS.resourceTotal.toLocaleString('en-US')} characters.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input ref={file} type="file" multiple className="sr-only" aria-label="Choose files" accept=".pdf,.docx,.pptx,.txt,.md,.csv,.json,.srt,.vtt,.html,.htm,.xlsx,.png,.jpg,.jpeg" onChange={e => void upload(e.target.files)} />
          <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={() => file.current?.click()}>{busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Upload className="w-4 h-4" aria-hidden />} Add files</button>
          <button type="button" className={BTN_QUIET} onClick={() => setMode(mode === 'text' ? null : 'text')}><FileText className="w-4 h-4" aria-hidden /> Paste text</button>
          <button type="button" className={BTN_QUIET} onClick={() => setMode(mode === 'link' ? null : 'link')}><Link2 className="w-4 h-4" aria-hidden /> Add a link</button>
          {unread > 0 && (
            <button type="button" className={`${BTN_QUIET} sm:ml-auto`} disabled={job.active || job.starting} onClick={async () => { if (await flush()) await job.start({}, true); }}>
              {job.active ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <ScanText className="w-4 h-4" aria-hidden />} {job.active ? 'Reading the documents' : `Read ${unread === 1 ? 'the new document' : `the ${unread} unread documents`} now`}
            </button>
          )}
        </div>
        {job.active && <p className="text-xs text-slate-500" aria-live="polite">{job.job?.progress?.step || 'Starting'}. This goes on if you leave the page.</p>}
        <p className="text-xs text-slate-500">PDF, Word, PowerPoint, text, subtitles and HTML are read. Up to 15 MB each.</p>

        {mode && (
          <div className="rounded-lg border border-slate-200 p-3 space-y-3 bg-slate-50">
            <Field label="Name" htmlFor="r-name"><input id="r-name" className={INPUT} value={name} onChange={e => setName(e.target.value)} placeholder={mode === 'text' ? 'Sales playbook, section 4' : 'Vendor risk policy'} /></Field>
            {mode === 'link' && <Field label="Address" htmlFor="r-url"><input id="r-url" className={INPUT} value={url} onChange={e => setUrl(e.target.value)} placeholder="https://" /></Field>}
            <Field label={mode === 'text' ? 'Text' : 'What the page says (optional)'} help={mode === 'link' ? 'The AI cannot open links. Paste the part that matters, or summarise it.' : undefined} htmlFor="r-text">
              <textarea id="r-text" rows={mode === 'text' ? 8 : 4} className={INPUT} value={text} onChange={e => setText(e.target.value)} />
            </Field>
            <Field label="Note (optional)" help="Why this matters, or which lessons it belongs to." htmlFor="r-note"><input id="r-note" className={INPUT} value={note} onChange={e => setNote(e.target.value)} /></Field>
            <div className="flex gap-2">
              <button type="button" className={BTN_PRIMARY} disabled={busy || !name.trim() || (mode === 'text' && text.trim().length < 20) || (mode === 'link' && !/^https?:\/\//i.test(url))}
                onClick={async () => { if (await run(() => mode === 'text' ? discoveryApi.addText(id, name, text, note) : discoveryApi.addLink(id, name, url, text, note), 'Added')) reset(); }}>Add</button>
              <button type="button" className={BTN_QUIET} onClick={reset}>Cancel</button>
            </div>
          </div>
        )}
      </section>

      {!resources.length && <div className={`${CARD} text-sm text-slate-500`}>Nothing attached yet.</div>}
      <ul className="space-y-2">
        {resources.map(r => {
          const s = state(r);
          return (
            <li key={r.id} className={`${CARD} !p-3 space-y-2`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-sm text-slate-900 break-all">{r.name}</span>
                <Chip>{r.kind === 'file' ? `File, ${size(r.size)}` : r.kind === 'link' ? 'Link' : 'Pasted text'}</Chip>
                <Chip tone={s.tone}>{s.t}</Chip>
                {r.analyzed_at && <Chip tone="green">Read in full: {r.a_topics ?? 0} topics, {r.a_terms ?? 0} terms, about {r.a_minutes ?? 1} min</Chip>}
                <span className="ml-auto flex items-center gap-1">
                  {r.kind === 'file' && <a className="p-2 rounded-lg text-slate-500 hover:bg-slate-100" aria-label={`Download ${r.name}`} href={discoveryApi.downloadUrl(r.id)}><Download className="w-4 h-4" aria-hidden /></a>}
                  <button type="button" className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-slate-100" aria-label={`Remove ${r.name}`}
                    onClick={async () => { if (!window.confirm(`Remove "${r.name}"? Lessons that used it keep their text but lose the link.`)) return; if (await run(() => discoveryApi.removeResource(r.id))) update(d => ({ ...d, modules: d.modules.map(m => ({ ...m, lessons: m.lessons.map(l => ({ ...l, resourceIds: l.resourceIds.filter(x => x !== r.id) })) })) })); }}><Trash2 className="w-4 h-4" aria-hidden /></button>
                </span>
              </div>
              {r.kind === 'link' && <a href={r.url} target="_blank" rel="noreferrer noopener" className="text-xs text-indigo-700 underline break-all">{r.url}</a>}
              <ResourceNote r={r} onSave={n => run(() => discoveryApi.editResource(r.id, { note: n }))} />
              {editing?.id === r.id ? (
                <div className="space-y-2">
                  <textarea aria-label={`Text of ${r.name}`} rows={10} className={INPUT} value={editing.text} onChange={e => setEditing({ id: r.id, text: e.target.value })} />
                  <div className="flex gap-2">
                    <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={async () => { if (await run(() => discoveryApi.editResource(r.id, { text: editing.text }), 'Text saved')) setEditing(null); }}>Save text</button>
                    <button type="button" className={BTN_QUIET} onClick={() => setEditing(null)}>Cancel</button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-x-4">
                  <button type="button" className="text-xs font-medium text-indigo-700 underline underline-offset-2 min-h-[32px]" onClick={async () => { try { setEditing({ id: r.id, text: (await discoveryApi.resourceText(r.id)).text || '' }); } catch (e) { toast.error(parseError(e).message); } }}>
                    {r.chars ? 'View or edit the text' : 'Paste the text'}
                  </button>
                  {r.analyzed_at && (
                    <button type="button" className="text-xs font-medium text-indigo-700 underline underline-offset-2 min-h-[32px]" aria-expanded={found?.id === r.id}
                      onClick={async () => { if (found?.id === r.id) { setFound(null); return; } try { setFound({ id: r.id, a: (await discoveryApi.analysis(r.id)).analysis }); } catch (e) { toast.error(parseError(e).message); } }}>
                      {found?.id === r.id ? 'Hide what the AI found' : 'What the AI found'}
                    </button>
                  )}
                </div>
              )}
              {found?.id === r.id && <Findings a={found.a} />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ResourceNote({ r, onSave }: { r: ResourceMeta; onSave: (n: string) => Promise<unknown> }) {
  const [v, setV] = useState(r.note);
  return <input aria-label={`Note for ${r.name}`} className={INPUT} placeholder="Note: why this matters" value={v} onChange={e => setV(e.target.value)} onBlur={() => { if (v !== r.note) void onSave(v); }} />;
}

function Findings({ a }: { a: Analysis | null }) {
  if (!a) return <p className="text-sm text-slate-500">The analysis could not be read. Read the documents again.</p>;
  const group = (title: string, items: string[]) => items.length ? <div><h4 className="text-xs font-medium text-slate-600">{title} ({items.length})</h4><ul className="mt-1 list-disc pl-5 text-sm text-slate-700 space-y-0.5">{items.map((x, i) => <li key={i}>{x}</li>)}</ul></div> : null;
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-3" aria-label="What the AI found">
      <p className="text-sm text-slate-800"><strong className="font-medium">{a.title}.</strong> {a.summary}</p>
      <p className="text-xs text-slate-500">{a.words.toLocaleString('en-US')} words, {a.partsRead} part{a.partsRead === 1 ? '' : 's'} read{a.partsFailed ? `, ${a.partsFailed} could not be read` : ''}{a.truncated ? '. Only the first part of a very long document was read' : ''}.</p>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {group('Sections', a.sections.map(s => `${s.title}${s.summary ? `: ${s.summary}` : ''}`))}
        {group('Topics', a.topics.map(t => `${t.name} (${t.level}): ${t.summary}`))}
        {group('Tasks it explains', a.procedures.map(p => `${p.name}: ${p.steps.length} steps`))}
        {group('Terms it defines', a.terms.map(t => `${t.term}: ${t.definition}`))}
        {group('Facts it states', a.facts)}
        {group('Examples it gives', a.examples)}
        {group('Warnings it gives', a.warnings)}
      </div>
    </div>
  );
}
