import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from '../../../lib/toast';
import { memoryApi, parseError, type CourseMemory } from './discoveryApi';
import { BTN_PRIMARY, BTN_QUIET, CARD, Chip, INPUT } from './ui';

const when = (iso: string) => { const d = new Date(iso); return isNaN(+d) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); };

/** What the course remembers (M3, M5): its rules, the rules the AI suggests, and what was rejected and why. A person decides; the AI never adds a rule. */
export function MemoryTab({ courseId }: { courseId: string | null }) {
  const [m, setM] = useState<CourseMemory | null>(null);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { if (!courseId) return; try { setM(await memoryApi.get(courseId)); setError(''); } catch (e) { setError(parseError(e).message); } }, [courseId]);
  useEffect(() => { void load(); }, [load]);

  if (!courseId) return <section className={CARD}><h2 className="text-base font-medium text-slate-900">Course memory starts with the course</h2><p className="text-sm text-slate-500">Create the course from this plan first. Then its rules and the reasons scripts were rejected are kept here and given to the AI every time it writes or reviews a lesson.</p></section>;
  if (error && !m) return <p className="text-sm text-rose-700" role="alert">{error} <button className="underline" onClick={() => void load()}>Try again</button></p>;
  if (!m) return <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Loading the memory</div>;

  const run = async (f: () => Promise<unknown>, ok?: string) => { setBusy(true); try { await f(); if (ok) toast.success(ok); await load(); } catch (e) { toast.error(parseError(e).message); } finally { setBusy(false); } };
  const active = m.rules.filter(r => r.status === 'active'), retired = m.rules.filter(r => r.status === 'retired');

  return (
    <div className="space-y-5">
      <section className={`${CARD} space-y-1`}>
        <h2 className="text-base font-medium text-slate-900">Course memory</h2>
        <p className="text-xs text-slate-500">Every time the AI writes or reviews a lesson of this course it is given these rules, and what was rejected before for that lesson. The AI may suggest a rule below, but only you add one.</p>
      </section>

      <section className={`${CARD} space-y-3`} aria-label="Course rules">
        <h3 className="text-sm font-semibold text-slate-900">Rules ({active.length})</h3>
        {active.length === 0 && <p className="text-sm text-slate-500">No rules yet.</p>}
        <ul className="space-y-2">
          {active.map(r => (
            <li key={r.id} className="flex flex-wrap items-center gap-2 text-sm">
              {editing?.id === r.id ? (
                <>
                  <input aria-label="Edit the rule" className={`${INPUT} flex-1 min-w-[16rem]`} value={editing.text} maxLength={300} onChange={e => setEditing({ id: r.id, text: e.target.value })} />
                  <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={() => void run(async () => { await memoryApi.edit(r.id, editing.text); setEditing(null); }, 'Rule saved')}>Save</button>
                  <button type="button" className={BTN_QUIET} onClick={() => setEditing(null)}>Cancel</button>
                </>
              ) : (
                <>
                  <span className="flex-1 min-w-[16rem] text-slate-800">{r.text}</span>
                  {r.tag && <Chip>{m.reasons.find(x => x.key === r.tag)?.label || r.tag}</Chip>}
                  <button type="button" className={BTN_QUIET} onClick={() => setEditing({ id: r.id, text: r.text })}>Edit</button>
                  <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => void run(() => memoryApi.retire(r.id), 'Rule retired')}>Retire</button>
                </>
              )}
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex-1 min-w-[16rem] text-xs text-slate-600">Add a rule
            <input className={`${INPUT} mt-1`} value={text} maxLength={300} onChange={e => setText(e.target.value)} placeholder="For example: always give an everyday example for each new term" />
          </label>
          <button type="button" className={BTN_PRIMARY} disabled={busy || text.trim().length < 8} onClick={() => void run(async () => { await memoryApi.add(courseId, text); setText(''); }, 'Rule added')}>Add rule</button>
        </div>
        {retired.length > 0 && (
          <details className="text-xs text-slate-500">
            <summary className="cursor-pointer">{retired.length} retired rule{retired.length === 1 ? '' : 's'}</summary>
            <ul className="mt-1 space-y-1">{retired.map(r => <li key={r.id} className="flex items-center gap-2"><span className="flex-1">{r.text}</span><button type="button" className="underline" disabled={busy} onClick={() => void run(() => memoryApi.restore(r.id), 'Rule restored')}>Restore</button></li>)}</ul>
          </details>
        )}
      </section>

      {m.suggestions.length > 0 && (
        <section className={`${CARD} space-y-3`} aria-label="Suggested rules">
          <h3 className="text-sm font-semibold text-slate-900">Suggested rules</h3>
          <p className="text-xs text-slate-500">The same problem was the reason for rejecting scripts of two or more lessons.</p>
          <ul className="space-y-2">
            {m.suggestions.map(s => (
              <li key={s.tag} className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm space-y-2">
                <p><span className="font-medium">{s.label}</span> · rejected {s.times} times in {s.lessons.length} lessons ({s.lessons.slice(0, 3).join(', ')}{s.lessons.length > 3 ? ', …' : ''})</p>
                <p className="text-slate-800">Rule: {s.text}</p>
                <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={() => void run(() => memoryApi.add(courseId, s.text, s.tag, true), 'Rule added')}>Make this a rule</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {m.fromLearners && m.fromLearners.items.length > 0 && (
        <section className={`${CARD} space-y-2`} aria-label="From learners">
          <h3 className="text-sm font-semibold text-slate-900">From learners{m.fromLearners.open ? ` (${m.fromLearners.open} waiting)` : ''}</h3>
          <p className="text-xs text-slate-500">What learners said is wrong or unclear. Each waiting report is a rework item on its lesson, and the next script for that lesson is told about it.</p>
          <ul className="space-y-1 text-sm text-slate-700">{m.fromLearners.items.map((x, i) => <li key={i}><Chip tone={x.status === 'new' ? 'amber' : 'slate'}>{x.category === 'wrong' ? 'wrong' : x.category === 'unclear' ? 'unclear' : x.category}{x.status === 'new' ? ', waiting' : ''}</Chip> <span className="font-medium">{x.lesson || 'A lesson'}</span>: {x.message}</li>)}</ul>
        </section>
      )}

      <section className={`${CARD} space-y-3`} aria-label="Lessons learned">
        <h3 className="text-sm font-semibold text-slate-900">Lessons learned</h3>
        {m.rejections.length === 0 ? <p className="text-sm text-slate-500">No script has been rejected yet. When you reject one, give a reason: it is kept here and told to the AI for that lesson.</p> : (
          <>
            <div className="flex flex-wrap gap-2">{m.learned.map(l => <Chip key={l.tag} tone="amber">{l.label} · {l.times}</Chip>)}</div>
            <ul className="space-y-1 text-sm">
              {m.rejections.slice(0, 15).map((r, i) => (
                <li key={i} className="text-slate-700"><span className="text-xs text-slate-400 tabular-nums">{when(r.at)}</span> <span className="font-medium">{r.lessonTitle || 'A lesson'}</span>: {[...r.tags.map(t => m.reasons.find(x => x.key === t)?.label || t), r.note].filter(Boolean).join('; ')}</li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
