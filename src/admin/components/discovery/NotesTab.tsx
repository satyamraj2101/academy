import { Plus, Trash2 } from 'lucide-react';
import { LIMITS, newId, type DiscoveryDoc } from './discoveryApi';
import { BTN_QUIET, CARD, Field, INPUT } from './ui';

interface Props { doc: DiscoveryDoc; update: (fn: (d: DiscoveryDoc) => DiscoveryDoc) => void }

/** Free notes about the requirements, and the terms the lessons use. */
export function NotesTab({ doc, update }: Props) {
  return (
    <div className="space-y-5">
      <section className={`${CARD} space-y-4`} aria-labelledby="d-notes">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="d-notes" className="text-base font-medium text-slate-900">Notes</h2>
            <p className="text-xs text-slate-500">Write down what the creator, a subject expert or a learner said. Notes are read by the discovery agent and kept in the export.</p>
          </div>
          <button type="button" className={BTN_QUIET} disabled={doc.notes.length >= LIMITS.notes} onClick={() => update(d => ({ ...d, notes: [...d.notes, { id: newId('note'), title: 'New note', text: '' }] }))}>
            <Plus className="w-4 h-4" aria-hidden /> Add a note
          </button>
        </div>
        {!doc.notes.length && <p className="text-sm text-slate-500">No notes yet. Good first notes: what the audience said they struggle with, what the sponsor wants to see, and what went wrong in earlier training.</p>}
        {doc.notes.map((n, i) => (
          <div key={n.id} className="rounded-lg border border-slate-200 p-3 space-y-2">
            <div className="flex items-center gap-2">
              <input aria-label={`Note ${i + 1} title`} className={`${INPUT} font-medium`} value={n.title} onChange={e => update(d => ({ ...d, notes: d.notes.map(x => (x.id === n.id ? { ...x, title: e.target.value } : x)) }))} />
              <button type="button" aria-label={`Remove note ${i + 1}`} className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-slate-100 shrink-0"
                onClick={() => update(d => ({ ...d, notes: d.notes.filter(x => x.id !== n.id) }))}><Trash2 className="w-4 h-4" aria-hidden /></button>
            </div>
            <textarea aria-label={`Note ${i + 1} text`} rows={4} className={INPUT} value={n.text} onChange={e => update(d => ({ ...d, notes: d.notes.map(x => (x.id === n.id ? { ...x, text: e.target.value } : x)) }))} />
          </div>
        ))}
      </section>

      <section className={`${CARD} space-y-3`} aria-labelledby="d-glossary">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="d-glossary" className="text-base font-medium text-slate-900">Glossary</h2>
            <p className="text-xs text-slate-500">Terms the lessons use and what each one means. The videos use these definitions word for word.</p>
          </div>
          <button type="button" className={BTN_QUIET} disabled={doc.glossary.length >= LIMITS.glossary} onClick={() => update(d => ({ ...d, glossary: [...d.glossary, { term: '', definition: '' }] }))}>
            <Plus className="w-4 h-4" aria-hidden /> Add a term
          </button>
        </div>
        {doc.glossary.map((g, i) => (
          <div key={i} className="grid grid-cols-1 sm:grid-cols-[12rem_1fr_auto] gap-2 items-start">
            <Field label={`Term ${i + 1}`}><input className={INPUT} value={g.term} onChange={e => update(d => ({ ...d, glossary: d.glossary.map((x, j) => (j === i ? { ...x, term: e.target.value } : x)) }))} /></Field>
            <Field label="Definition"><textarea rows={2} className={INPUT} value={g.definition} onChange={e => update(d => ({ ...d, glossary: d.glossary.map((x, j) => (j === i ? { ...x, definition: e.target.value } : x)) }))} /></Field>
            <button type="button" aria-label={`Remove term ${i + 1}`} className="sm:mt-6 p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-slate-100" onClick={() => update(d => ({ ...d, glossary: d.glossary.filter((_, j) => j !== i) }))}><Trash2 className="w-4 h-4" aria-hidden /></button>
          </div>
        ))}
        <p className="text-xs text-slate-500">Terms with an empty name or definition are dropped when the discovery is saved.</p>
      </section>
    </div>
  );
}
