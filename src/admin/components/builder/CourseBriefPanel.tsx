import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ChevronDown, Loader2, Plus, Save, Sparkles, TriangleAlert } from 'lucide-react';
import { adminFetch } from '../../hooks/useD1Query';
import { toast } from '../../../lib/toast';
import { BRIEF_BUDGET, MAX_ANSWER, errorText, post, type BriefData, type BriefRowDto } from './videoWorkflowApi';

const key = (lessonId: string, qkey: string) => `${lessonId}|${qkey}`;
const filled = (v: string | null | undefined) => !!(v && v.trim());

/**
 * The questions the creator answers BEFORE any script is written. The more is answered, the less the AI has to guess.
 * Answers can be long (paste a source document); the meter shows how much of it the AI reads for each lesson.
 */
export function CourseBriefPanel({ courseId, onProgress, focusLessonId }: { courseId: string; onProgress?: (p: BriefData['progress']) => void; focusLessonId?: string }) {
  const [data, setData] = useState<BriefData | null>(null);
  const [error, setError] = useState('');
  const [edits, setEdits] = useState<Record<string, string>>({});      // unsaved text, by lesson|question
  const [skips, setSkips] = useState<Record<string, boolean>>({});     // unsaved "not relevant"
  const [open, setOpen] = useState<string | null>(focusLessonId || null);
  const [saving, setSaving] = useState(false);
  const [suggesting, setSuggesting] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ lessonId: string; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await adminFetch(`/academy/course-brief?courseId=${encodeURIComponent(courseId)}`) as BriefData;
      setData(d); setError(''); onProgress?.(d.progress);
    } catch (e) { setError(errorText(e, 'The questions could not be loaded.')); }
  }, [courseId, onProgress]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (focusLessonId) setOpen(focusLessonId); }, [focusLessonId]);

  const dirty = Object.keys(edits).length + Object.keys(skips).length;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const byLesson = useMemo(() => {
    const m = new Map<string, BriefRowDto[]>();
    for (const r of data?.rows || []) m.set(r.lesson_id, [...(m.get(r.lesson_id) || []), r]);
    return m;
  }, [data]);

  const valueOf = (r: BriefRowDto) => edits[key(r.lesson_id, r.qkey)] ?? r.answer ?? '';
  const skippedOf = (r: BriefRowDto) => (key(r.lesson_id, r.qkey) in skips ? skips[key(r.lesson_id, r.qkey)] : !!r.skipped);
  const answeredIn = (rows: BriefRowDto[]) => rows.filter(r => filled(valueOf(r)) || (skippedOf(r) && !r.required)).length;

  const save = async () => {
    if (!dirty || !data) return;
    const touched = new Set([...Object.keys(edits), ...Object.keys(skips)]);
    const answers = data.rows.filter(r => touched.has(key(r.lesson_id, r.qkey))).map(r => ({
      lessonId: r.lesson_id, qkey: r.qkey, answer: valueOf(r), skipped: skippedOf(r) && !filled(valueOf(r)),
    }));
    setSaving(true);
    try {
      for (let i = 0; i < answers.length; i += 150) await post('/academy/course-brief', { courseId, answers: answers.slice(i, i + 150) }, 'PUT');
      setEdits({}); setSkips({});
      await load();
      toast.success('Answers saved', `${answers.length} answer${answers.length === 1 ? '' : 's'} will be used the next time a script is written.`);
    } catch (e) { toast.error('Not saved', errorText(e)); } finally { setSaving(false); }
  };

  const suggest = async (lessonId: string) => {
    setSuggesting(lessonId);
    try {
      const r = await post<{ added: number }>('/academy/course-brief', { courseId, lessonId, action: 'suggest' });
      await load(); setOpen(lessonId);
      toast.success(`${r.added} question${r.added === 1 ? '' : 's'} added`, 'Based on what this lesson says and what it leaves out.');
    } catch (e) { toast.error('No suggestions', errorText(e)); } finally { setSuggesting(null); }
  };

  const addOwn = async () => {
    if (!adding || adding.text.trim().length < 8) return;
    try {
      await post('/academy/course-brief', { courseId, answers: [{ lessonId: adding.lessonId, qkey: `own-${Date.now().toString(36)}`, question: adding.text.trim(), answer: '' }] }, 'PUT');
      setAdding(null); await load(); setOpen(adding.lessonId);
    } catch (e) { toast.error('Question not added', errorText(e)); }
  };

  if (error) return <p className="p-6 text-sm text-rose-700" role="alert">{error}</p>;
  if (!data) return <div className="p-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-slate-400" aria-label="Loading" /></div>;

  const course = byLesson.get('') || [];
  const requiredMissing = course.filter(r => r.required && !filled(valueOf(r))).length;

  // a plain function, not a component: a component defined here would be rebuilt on every keystroke and the box would lose focus
  const question = (r: BriefRowDto) => {
    const v = valueOf(r), skipped = skippedOf(r) && !r.required && !filled(v);
    const id = `q-${r.lesson_id || 'course'}-${r.qkey}`;
    return (
      <div className="py-3">
        <div className="flex items-start justify-between gap-3">
          <label htmlFor={id} className="text-sm font-medium text-slate-900">{r.question}{r.required && <span className="ml-1.5 text-xs font-medium text-rose-700">Required</span>}{r.source === 'ai' && <span className="ml-1.5 text-xs font-normal text-indigo-700">Suggested by the AI</span>}</label>
          {!r.required && (
            <button type="button" onClick={() => setSkips(s => ({ ...s, [key(r.lesson_id, r.qkey)]: !skippedOf(r) }))} aria-pressed={skipped}
              className={`shrink-0 text-xs px-2 py-1 rounded-md ${skipped ? 'bg-slate-200 text-slate-800' : 'text-slate-500 hover:text-slate-800'}`}>{skipped ? 'Marked not relevant' : 'Not relevant'}</button>
          )}
        </div>
        {!skipped && (
          <>
            <textarea id={id} value={v} rows={v.length > 400 ? 8 : 3} maxLength={MAX_ANSWER}
              onChange={e => { const t = e.target.value; setEdits(x => ({ ...x, [key(r.lesson_id, r.qkey)]: t })); if (t.trim()) setSkips(s => { const n = { ...s }; delete n[key(r.lesson_id, r.qkey)]; return n; }); }}
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus:outline-none focus:border-indigo-600" />
            {v.length > 1000 && <p className="text-right text-[11px] text-slate-400 tabular-nums">{v.length.toLocaleString('en-US')} / {MAX_ANSWER.toLocaleString('en-US')}</p>}
          </>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="px-4 sm:px-6 py-4 border-b border-slate-200 bg-slate-50">
        <p className="text-sm text-slate-700 max-w-3xl">Nothing is written until the required questions are answered. Every answer below is given to the AI as your confirmed material, so names, numbers and examples you write here can appear in the videos. Skip what does not apply.</p>
        <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
          <span className="text-slate-900 font-medium tabular-nums">{data.progress.answered} of {data.progress.total} questions answered</span>
          {data.progress.missingRequired.length
            ? <span className="inline-flex items-center gap-1 text-amber-800"><TriangleAlert className="w-4 h-4" aria-hidden="true" /> {data.progress.missingRequired.length} required question{data.progress.missingRequired.length === 1 ? '' : 's'} still open</span>
            : <span className="inline-flex items-center gap-1 text-emerald-800"><CheckCircle2 className="w-4 h-4" aria-hidden="true" /> The required questions are answered. Scripts can be written.</span>}
        </div>
        <div className="mt-2 h-1.5 w-full max-w-sm rounded-full bg-slate-200" role="progressbar" aria-label="Questions answered" aria-valuemin={0} aria-valuemax={data.progress.total} aria-valuenow={data.progress.answered}><div className="h-full rounded-full bg-indigo-600" style={{ width: `${Math.round((data.progress.answered / Math.max(1, data.progress.total)) * 100)}%` }} /></div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4">
        <section className="rounded-xl border border-slate-200 bg-white">
          <header className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">About the whole course</h3>
            <span className="text-xs text-slate-500 tabular-nums">{answeredIn(course)} of {course.length}{requiredMissing ? ` · ${requiredMissing} required open` : ''}</span>
          </header>
          <div className="px-4 divide-y divide-slate-100">{course.map(r => <div key={r.qkey}>{question(r)}</div>)}</div>
          <div className="px-4 py-3 border-t border-slate-100">
            {adding?.lessonId === '' ? (
              <div className="flex flex-col sm:flex-row gap-2">
                <input autoFocus value={adding.text} onChange={e => setAdding({ lessonId: '', text: e.target.value })} maxLength={400} aria-label="Your own question" placeholder="Type a question you want to answer for the whole course" className="flex-1 min-h-[40px] rounded-lg border border-slate-200 px-3 text-sm focus:outline-none focus:border-indigo-600" />
                <button type="button" onClick={addOwn} className="min-h-[40px] px-3 rounded-lg bg-indigo-600 text-white text-sm font-medium">Add question</button>
                <button type="button" onClick={() => setAdding(null)} className="min-h-[40px] px-3 text-sm text-slate-600">Cancel</button>
              </div>
            ) : <button type="button" onClick={() => setAdding({ lessonId: '', text: '' })} className="inline-flex items-center gap-1.5 text-sm text-indigo-700 font-medium"><Plus className="w-4 h-4" aria-hidden="true" /> Add my own question</button>}
          </div>
        </section>

        <div>
          <h3 className="text-sm font-semibold text-slate-900 mb-2">About each lesson</h3>
          <ul className="space-y-2">
            {data.lessons.map(l => {
              const rows = byLesson.get(l.id) || [];
              const m = data.meter[l.id] || { chars: 0, cut: false };
              const shown = open === l.id;
              const typed = rows.reduce((n, r) => n + valueOf(r).trim().length, 0);
              const pct = Math.min(100, Math.round((m.chars / BRIEF_BUDGET) * 100));
              return (
                <li key={l.id} className="rounded-xl border border-slate-200 bg-white">
                  <button type="button" onClick={() => setOpen(shown ? null : l.id)} aria-expanded={shown} className="w-full flex items-center gap-3 px-4 py-3 min-h-[52px] text-left">
                    <ChevronDown className={`w-4 h-4 text-slate-500 shrink-0 transition-transform ${shown ? '' : '-rotate-90'}`} aria-hidden="true" />
                    <span className="min-w-0 flex-1"><span className="block text-sm font-medium text-slate-900 truncate">{l.title}</span><span className="block text-xs text-slate-500 truncate">{l.module}{l.chars < 120 ? ' · too little lesson text for a video yet' : ''}{l.hasVideo ? ' · has a video' : ''}</span></span>
                    <span className="text-xs text-slate-500 tabular-nums shrink-0">{answeredIn(rows)} of {rows.length}</span>
                  </button>
                  {shown && (
                    <div className="px-4 pb-3 border-t border-slate-100">
                      <div className="divide-y divide-slate-100">{rows.map(r => <div key={r.qkey}>{question(r)}</div>)}</div>
                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
                        <button type="button" onClick={() => suggest(l.id)} disabled={suggesting === l.id || l.chars < 80} className="inline-flex items-center gap-1.5 min-h-[36px] text-sm text-indigo-700 font-medium disabled:opacity-50" title={l.chars < 80 ? 'Write the lesson text first' : undefined}>
                          {suggesting === l.id ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Sparkles className="w-4 h-4" aria-hidden="true" />} Ask me better questions for this lesson
                        </button>
                        {adding?.lessonId === l.id ? (
                          <span className="flex flex-1 min-w-[260px] gap-2">
                            <input autoFocus value={adding.text} onChange={e => setAdding({ lessonId: l.id, text: e.target.value })} maxLength={400} aria-label="Your own question" placeholder="Your question" className="flex-1 min-h-[36px] rounded-lg border border-slate-200 px-3 text-sm focus:outline-none focus:border-indigo-600" />
                            <button type="button" onClick={addOwn} className="min-h-[36px] px-3 rounded-lg bg-indigo-600 text-white text-sm">Add</button>
                            <button type="button" onClick={() => setAdding(null)} className="min-h-[36px] px-2 text-sm text-slate-600">Cancel</button>
                          </span>
                        ) : <button type="button" onClick={() => setAdding({ lessonId: l.id, text: '' })} className="inline-flex items-center gap-1.5 min-h-[36px] text-sm text-slate-700"><Plus className="w-4 h-4" aria-hidden="true" /> Add my own question</button>}
                      </div>
                      <p className="mt-2 text-xs text-slate-500">The AI reads {m.chars.toLocaleString('en-US')} of {BRIEF_BUDGET.toLocaleString('en-US')} characters from the saved answers{typed !== m.chars && dirty ? ' (save to update this)' : ''}.{m.cut ? ' Your answers are longer than that, so each one is shortened evenly. Keep the most important facts near the start of each answer.' : ''}</p>
                      <div className="mt-1 h-1 w-48 rounded-full bg-slate-200" aria-hidden="true"><div className={`h-full rounded-full ${m.cut ? 'bg-amber-500' : 'bg-indigo-600'}`} style={{ width: `${pct}%` }} /></div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <div className="px-4 sm:px-6 py-3 border-t border-slate-200 bg-white flex items-center justify-between gap-3">
        <p className="text-sm text-slate-600" aria-live="polite">{dirty ? `${dirty} change${dirty === 1 ? '' : 's'} not saved yet` : 'All answers are saved'}</p>
        <button type="button" onClick={save} disabled={!dirty || saving} className="min-h-[44px] inline-flex items-center gap-2 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium disabled:opacity-50">
          {saving ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Save className="w-4 h-4" aria-hidden="true" />} Save answers
        </button>
      </div>
    </div>
  );
}
