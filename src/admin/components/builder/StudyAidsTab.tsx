import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Loader2, Pencil, Sparkles, X } from 'lucide-react';
import { adminFetch } from '../../hooks/useD1Query';
import { toast } from '../../../lib/toast';
import { errorText } from './videoWorkflowApi';
import { AI_LABEL } from '../../../../functions/api/academy/_studyAids';

// The AI study aids of a course: write them (a job that makes DRAFTS), read them next to the part of the lesson they came from, edit, approve or
// reject. Students only ever see approved items, and every one is labelled as AI-written.

export interface AidItem {
  id: string; lesson_id: string; lesson_title: string | null; kind: 'explanation' | 'recap' | 'recall' | 'hint'; ref_id: string;
  body: any; source_excerpt: string; status: 'draft' | 'approved' | 'rejected'; edited: boolean; model: string;
}
interface Lesson { id: string; title: string }
interface JobRow { id: string; status: string; progress?: { step?: string; done?: number; total?: number } | null; error?: string | null; result?: { saved?: number } | null }

export const KIND_LABEL: Record<AidItem['kind'], string> = { explanation: 'Why? (quiz answer)', recap: 'Recap (3 points)', recall: 'Recall question', hint: 'Checkpoint hint' };
const STATUS_TONE: Record<AidItem['status'], string> = { draft: 'bg-amber-50 text-amber-800 ring-amber-200', approved: 'bg-emerald-50 text-emerald-800 ring-emerald-200', rejected: 'bg-slate-100 text-slate-600 ring-slate-200' };

/** The words an author edits, as one text box (recap and hints are lines; a recall question keeps its options in the same box). */
export function toEditable(it: Pick<AidItem, 'kind' | 'body'>): string {
  const b = it.body || {};
  if (it.kind === 'explanation') return b.text || '';
  if (it.kind === 'recap') return (b.points || []).join('\n');
  if (it.kind === 'hint') return (b.steps || []).join('\n');
  return [b.question, ...(b.options || []).map((o: string, i: number) => `${i === b.answer ? '*' : '-'} ${o}`), b.why ? `Why: ${b.why}` : ''].filter(Boolean).join('\n');
}
/** The reverse of toEditable. Returns null when the text cannot be read back (the server checks the rest). */
export function fromEditable(kind: AidItem['kind'], text: string, prev: any): any {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  if (kind === 'explanation') return { text: lines.join(' '), ...(prev?.section ? { section: prev.section } : {}) };
  if (kind === 'recap') return { points: lines };
  if (kind === 'hint') return { steps: lines };
  const question = lines[0] || '';
  const opts = lines.filter(l => /^[*-]\s/.test(l));
  const why = (lines.find(l => /^why:/i.test(l)) || '').replace(/^why:\s*/i, '');
  return { question, options: opts.map(l => l.replace(/^[*-]\s/, '')), answer: opts.findIndex(l => l.startsWith('*')), why };
}

export function StudyAidsTab({ courseId }: { courseId: string }) {
  const [items, setItems] = useState<AidItem[] | null>(null);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [filter, setFilter] = useState<'draft' | 'approved' | 'rejected' | 'all'>('draft');
  const [job, setJob] = useState<JobRow | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [missing, setMissing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [aids, st] = await Promise.all([
        adminFetch(`/academy/study-aids?courseId=${encodeURIComponent(courseId)}`) as Promise<{ items: AidItem[]; missingTable?: boolean }>,
        adminFetch(`/academy/courses/${encodeURIComponent(courseId)}/structure`) as Promise<{ structure: { lessons: Lesson[] }[] }>,
      ]);
      setItems(aids.items); setMissing(!!aids.missingTable);
      setLessons((st.structure || []).flatMap(m => m.lessons || []));
      setError('');
    } catch (e) { setError(errorText(e, 'The study aids could not be loaded.')); }
  }, [courseId]);
  useEffect(() => { void load(); }, [load]);

  // follow a running job
  useEffect(() => {
    if (!job || job.status === 'done' || job.status === 'failed') return;
    const t = setInterval(async () => {
      try {
        const j = await adminFetch(`/academy/ai-jobs?id=${encodeURIComponent(job.id)}`) as JobRow;
        setJob(j);
        if (j.status === 'done') { void load(); toast.success(`Study aids written: ${j.result?.saved ?? 0} drafts to review.`); }
        if (j.status === 'failed') toast.error(j.error || 'The study aids job failed.');
      } catch { /* next poll */ }
    }, 4000);
    return () => clearInterval(t);
  }, [job, load]);

  const generate = async (lessonId?: string) => {
    const what = lessonId ? 'this lesson' : 'every lesson of this course';
    if (!window.confirm(`Write study aids for ${what}? This uses the free AI limits (no paid model). The result is saved as drafts; nothing reaches students until you approve it.`)) return;
    setBusy(lessonId || 'all');
    try {
      const r = await adminFetch('/academy/ai-jobs', { method: 'POST', body: JSON.stringify({ type: 'lesson_study_aids', payload: { courseId, ...(lessonId ? { lessonId } : {}) } }) }) as { id: string };
      setJob({ id: r.id, status: 'queued' });
      toast.success('Queued. The drafts appear here when it is done.');
    } catch (e) { toast.error(errorText(e, 'Could not start it.')); } finally { setBusy(''); }
  };

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); toast.success(ok); await load(); } catch (e) { toast.error(errorText(e, 'That did not work.')); }
  };
  const setStatus = (id: string, status: AidItem['status']) => act(() => adminFetch('/academy/study-aids', { method: 'PATCH', body: JSON.stringify({ id, status }) }), status === 'approved' ? 'Approved. Students can see it now.' : status === 'rejected' ? 'Rejected.' : 'Back to draft.');
  const saveEdit = (it: AidItem) => act(async () => {
    await adminFetch('/academy/study-aids', { method: 'PATCH', body: JSON.stringify({ id: it.id, body: fromEditable(it.kind, editing!.text, it.body) }) });
    setEditing(null);
  }, 'Saved as a draft. Approve it when you are happy.');
  const approveAll = (lessonId?: string) => {
    if (!window.confirm(`Approve every draft${lessonId ? ' of this lesson' : ' of this course'}? Students will see them. Read them first.`)) return;
    void act(() => adminFetch('/academy/study-aids', { method: 'POST', body: JSON.stringify({ action: 'approve_all', courseId, ...(lessonId ? { lessonId } : {}) }) }), 'Approved.');
  };

  const counts = useMemo(() => { const c = { draft: 0, approved: 0, rejected: 0 }; for (const i of items || []) c[i.status]++; return c; }, [items]);
  const shown = useMemo(() => (items || []).filter(i => filter === 'all' || i.status === filter), [items, filter]);
  const byLesson = useMemo(() => {
    const m = new Map<string, AidItem[]>();
    for (const i of shown) m.set(i.lesson_id, [...(m.get(i.lesson_id) || []), i]);
    return lessons.filter(l => m.has(l.id)).map(l => ({ lesson: l, items: m.get(l.id)! }));
  }, [shown, lessons]);
  const running = !!job && job.status !== 'done' && job.status !== 'failed';

  return (
    <div className="space-y-5">
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
        <p className="font-medium text-slate-900">Study aids written by AI</p>
        <p className="mt-1">For each lesson the AI drafts a "Why?" for every quiz question, a three-point recap with two recall questions, and a two-step hint for every video checkpoint. They are saved as drafts. <b>Students only see what you approve</b>, and each one is labelled "{AI_LABEL}". The AI never writes certificate or grading text.</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button onClick={() => generate()} disabled={running || !!busy} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50">
            {running || busy === 'all' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}Write for the whole course
          </button>
          {running && <span className="text-sm text-slate-600" role="status">{job?.progress?.step || 'Queued'}{job?.progress?.total ? ` (${job.progress.done || 0} of ${job.progress.total})` : ''}</span>}
          {job?.status === 'failed' && <span className="text-sm text-red-700" role="alert">{job.error}</span>}
        </div>
      </div>

      {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
      {missing && <p className="text-sm text-amber-800">The study aids table is not in this database yet (migration 0062 has not been applied).</p>}

      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Show">
        {(['draft', 'approved', 'rejected', 'all'] as const).map(f => (
          <button key={f} role="tab" aria-selected={filter === f} onClick={() => setFilter(f)} className={`rounded-full px-3 py-1 text-sm ring-1 ring-inset ${filter === f ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}>
            {f === 'all' ? 'All' : f.charAt(0).toUpperCase() + f.slice(1)}{f !== 'all' ? ` (${counts[f]})` : ''}
          </button>
        ))}
        {counts.draft > 0 && <button onClick={() => approveAll()} className="ml-auto rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-sm font-medium text-emerald-800 hover:bg-emerald-100">Approve all {counts.draft} drafts</button>}
      </div>

      {items === null && !error && <p className="text-sm text-slate-500"><Loader2 className="mr-1 inline h-4 w-4 animate-spin" aria-hidden="true" />Loading…</p>}
      {items && byLesson.length === 0 && <p className="py-10 text-center text-sm text-slate-500">{items.length === 0 ? 'Nothing written yet. Use "Write for the whole course" above, or write for one lesson below.' : 'Nothing in this list.'}</p>}

      {byLesson.map(({ lesson, items: its }) => (
        <section key={lesson.id} className="rounded-lg border border-slate-200">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
            <h4 className="font-medium text-slate-900">{lesson.title}</h4>
            <div className="flex gap-2 text-sm">
              <button onClick={() => generate(lesson.id)} disabled={running || !!busy} className="text-indigo-700 hover:underline disabled:opacity-50">Write again for this lesson</button>
              {its.some(i => i.status === 'draft') && <button onClick={() => approveAll(lesson.id)} className="text-emerald-700 hover:underline">Approve this lesson's drafts</button>}
            </div>
          </header>
          <ul className="divide-y divide-slate-100">
            {its.map(it => (
              <li key={it.id} className="grid gap-3 p-4 lg:grid-cols-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium uppercase tracking-wide text-slate-500">{KIND_LABEL[it.kind]}</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs ring-1 ring-inset ${STATUS_TONE[it.status]}`}>{it.status}{it.edited ? ', edited' : ''}</span>
                  </div>
                  {editing?.id === it.id ? (
                    <>
                      <textarea value={editing.text} onChange={e => setEditing({ id: it.id, text: e.target.value })} rows={Math.min(10, editing.text.split('\n').length + 2)} aria-label="Edit the text" className="mt-2 w-full rounded-lg border border-slate-300 p-2 text-sm" />
                      {it.kind === 'recall' && <p className="mt-1 text-xs text-slate-500">First line is the question. One option per line, starting "- ", and "* " for the right one. A line "Why: …" is the short reason.</p>}
                      {it.kind === 'hint' && <p className="mt-1 text-xs text-slate-500">Two lines: step 1 and step 2. A hint must not give the answer.</p>}
                      <div className="mt-2 flex gap-2">
                        <button onClick={() => saveEdit(it)} className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm text-white">Save</button>
                        <button onClick={() => setEditing(null)} className="rounded-lg px-3 py-1.5 text-sm text-slate-700 ring-1 ring-inset ring-slate-300">Cancel</button>
                      </div>
                    </>
                  ) : (
                    <div className="mt-2 whitespace-pre-line text-sm text-slate-900">{toEditable(it)}</div>
                  )}
                  {it.body?.section && <p className="mt-1 text-xs text-slate-500">Cites the section "{it.body.section}".</p>}
                  {editing?.id !== it.id && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {it.status !== 'approved' && <button onClick={() => setStatus(it.id, 'approved')} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-sm text-white hover:bg-emerald-700"><Check className="h-4 w-4" aria-hidden="true" />Approve</button>}
                      {it.status !== 'rejected' && <button onClick={() => setStatus(it.id, 'rejected')} className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-sm text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50"><X className="h-4 w-4" aria-hidden="true" />Reject</button>}
                      {it.status !== 'draft' && <button onClick={() => setStatus(it.id, 'draft')} className="rounded-lg px-3 py-1.5 text-sm text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">Back to draft</button>}
                      <button onClick={() => setEditing({ id: it.id, text: toEditable(it) })} className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-sm text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50"><Pencil className="h-4 w-4" aria-hidden="true" />Edit</button>
                    </div>
                  )}
                </div>
                <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                  <p className="mb-1 font-medium text-slate-700">Written from</p>
                  <p className="whitespace-pre-line">{it.source_excerpt || 'No source saved.'}</p>
                  {it.model && <p className="mt-2 text-slate-500">Model: {it.model}</p>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {lessons.length > 0 && (
        <details className="rounded-lg border border-slate-200 p-4 text-sm">
          <summary className="cursor-pointer font-medium text-slate-800">Write for one lesson</summary>
          <ul className="mt-3 space-y-1">
            {lessons.map(l => (
              <li key={l.id} className="flex items-center justify-between gap-3">
                <span className="text-slate-700">{l.title}</span>
                <button onClick={() => generate(l.id)} disabled={running || !!busy} className="text-indigo-700 hover:underline disabled:opacity-50">Write</button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
