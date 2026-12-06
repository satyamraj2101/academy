import { useRef, useState } from 'react';
import { FileUp, Loader2 } from 'lucide-react';
import { toast } from '../../../lib/toast';
import { discoveryApi, parseError, LEVELS, newId, LIMITS, type BriefFill, type DiscoveryDoc } from './discoveryApi';
import { BTN_PRIMARY, BTN_QUIET, CARD } from './ui';

interface Props { id: string; doc: DiscoveryDoc; update: (fn: (d: DiscoveryDoc) => DiscoveryDoc) => void; flush: () => Promise<boolean>; refreshResources: () => Promise<void> }

type Row = { key: string; label: string; current: string; found: string; checked: boolean };
const LISTS = [['must', 'Must cover'], ['avoid', 'Must avoid'], ['examples', 'Real examples'], ['facts', 'Facts to rely on']] as const;
const BRIEF = [['topic', 'Topic'], ['audience', 'Audience'], ['level', 'Level'], ['goal', 'Goal'], ['duration', 'Duration'], ['tone', 'Tone']] as const;

/** Rows to review: what the document gave for each field next to what is there now. A field that is empty is ticked; one that already has text is not. */
export function fillRows(doc: DiscoveryDoc, f: BriefFill): Row[] {
  const rows: Row[] = [];
  for (const [k, label] of BRIEF) {
    const raw = (f.brief as any)[k] as string | undefined; const found = k === 'level' ? (LEVELS.find(l => l.toLowerCase() === (raw || '').toLowerCase()) || '') : (raw || '').trim();
    const current = (doc.brief as any)[k] as string;
    if (found && found !== current) rows.push({ key: `brief.${k}`, label, current: k === 'level' && current === 'Beginner' ? '' : current, found, checked: !current || (k === 'level' && current === 'Beginner') });
  }
  for (const [k, label] of LISTS) {
    const fresh = (f.requirements[k] || []).filter(x => !doc.requirements[k].some(y => y.toLowerCase() === x.toLowerCase()));
    if (fresh.length) rows.push({ key: `req.${k}`, label, current: doc.requirements[k].join('\n'), found: fresh.join('\n'), checked: true });
  }
  const terms = f.glossary.filter(g => !doc.glossary.some(x => x.term.toLowerCase() === g.term.toLowerCase()));
  if (terms.length) rows.push({ key: 'glossary', label: 'Glossary', current: doc.glossary.map(g => g.term).join(', '), found: terms.map(g => `${g.term}: ${g.definition}`).join('\n'), checked: true });
  if (f.notes.length) rows.push({ key: 'notes', label: 'Notes', current: '', found: f.notes.map(n => `${n.title}: ${n.text}`).join('\n'), checked: true });
  return rows;
}

/** Puts the ticked rows into the document. Lists are added to, not replaced; single fields are replaced. */
export function applyFill(doc: DiscoveryDoc, f: BriefFill, keys: string[]): DiscoveryDoc {
  const d: DiscoveryDoc = JSON.parse(JSON.stringify(doc));
  for (const [k] of BRIEF) if (keys.includes(`brief.${k}`)) {
    const raw = (f.brief as any)[k] as string; (d.brief as any)[k] = k === 'level' ? (LEVELS.find(l => l.toLowerCase() === raw.toLowerCase()) || d.brief.level) : raw.trim();
  }
  for (const [k] of LISTS) if (keys.includes(`req.${k}`)) for (const x of f.requirements[k]) if (!d.requirements[k].some(y => y.toLowerCase() === x.toLowerCase()) && d.requirements[k].length < LIMITS.list) d.requirements[k].push(x);
  if (keys.includes('glossary')) for (const g of f.glossary) if (!d.glossary.some(x => x.term.toLowerCase() === g.term.toLowerCase()) && d.glossary.length < LIMITS.glossary) d.glossary.push(g);
  if (keys.includes('notes')) for (const n of f.notes) if (d.notes.length < LIMITS.notes) d.notes.push({ id: newId('note'), title: n.title, text: n.text });
  return d;
}

/** Upload a Markdown, Word or text file and let the AI fill the brief from it. The file is kept as a resource, so the outline draft reads it in full too. */
export function BriefUpload({ id, doc, update, flush, refreshResources }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<'' | 'upload' | 'read'>('');
  const [name, setName] = useState('');
  const [fill, setFill] = useState<BriefFill | null>(null);
  const [rows, setRows] = useState<Row[]>([]);

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setName(f.name); setFill(null); setBusy('upload');
    try {
      if (!(await flush())) { toast.error('Your latest changes could not be saved first.'); return; }
      const r = await discoveryApi.addFile(id, f, 'Brief document');
      await refreshResources();
      if (r.extracted !== 'ok' || !r.chars) { toast.error(`${f.name} was added, but no text could be read from it`, 'Use a Markdown, Word or text file, or paste the text on the Resources tab.'); return; }
      setBusy('read');
      const got = await discoveryApi.fillBrief(id, r.id);
      const rs = fillRows(doc, got);
      if (!rs.length) { toast.success('Nothing new to add', 'The document gave nothing the form does not already have.'); return; }
      setFill(got); setRows(rs);
    } catch (e) { toast.error(parseError(e).message); } finally { setBusy(''); if (input.current) input.current.value = ''; }
  };

  const apply = () => {
    if (!fill) return;
    const keys = rows.filter(r => r.checked).map(r => r.key);
    update(d => applyFill(d, fill, keys));
    toast.success(`${keys.length} part${keys.length === 1 ? '' : 's'} of the form filled from ${name}`);
    setFill(null); setRows([]);
  };

  return (
    <section className={`${CARD} space-y-3`} aria-labelledby="bu-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="bu-title" className="text-base font-medium text-slate-900">Start from a document</h2>
          <p className="text-xs text-slate-500 mt-0.5">Upload a Markdown or Word file that describes the course, such as a spec, a syllabus or your notes. The AI fills in the form from it, and you choose what to keep. The file stays attached as a resource.</p>
        </div>
        <>
          <input ref={input} type="file" className="sr-only" aria-label="Upload a Markdown or Word file" accept=".md,.markdown,.docx,.txt,text/markdown,text/plain" onChange={e => void onFile(e.target.files?.[0])} />
          <button type="button" className={BTN_PRIMARY} disabled={!!busy} onClick={() => input.current?.click()}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <FileUp className="w-4 h-4" aria-hidden />} {busy === 'upload' ? 'Uploading' : busy === 'read' ? 'Reading the document' : 'Upload a .md or .docx file'}
          </button>
        </>
      </div>
      {fill && (
        <div className="space-y-3" aria-live="polite">
          <p className="text-sm text-slate-700">Found in <strong className="font-medium">{name}</strong>{fill.sampled ? ' (a long file: its start, middle and end were read)' : ''}. Tick what to use. A field that already has text is not ticked.</p>
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {rows.map(r => (
              <li key={r.key} className="px-3 py-2">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input type="checkbox" className="mt-1" checked={r.checked} onChange={e => setRows(x => x.map(y => (y.key === r.key ? { ...y, checked: e.target.checked } : y)))} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-slate-900">{r.label}</span>
                    {r.current && <span className="block text-xs text-slate-500 whitespace-pre-line">Now: {r.current.length > 160 ? `${r.current.slice(0, 160)}...` : r.current}</span>}
                    <span className="block text-sm text-slate-800 whitespace-pre-line">{r.found.length > 400 ? `${r.found.slice(0, 400)}...` : r.found}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <button type="button" className={BTN_PRIMARY} disabled={!rows.some(r => r.checked)} onClick={apply}>Use the ticked parts</button>
            <button type="button" className={BTN_QUIET} onClick={() => { setFill(null); setRows([]); }}>Keep the form as it is</button>
          </div>
        </div>
      )}
    </section>
  );
}
