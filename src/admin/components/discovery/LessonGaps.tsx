import { useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import { discoveryApi, parseError, type DLesson } from './discoveryApi';
import { toast } from '../../../lib/toast';
import { BTN_QUIET, INPUT } from './ui';

type Field = 'summary' | 'objectives' | 'keyPoints' | 'example' | 'mistake';
const QUESTIONS: Record<Field, { q: (title: string) => string; list?: boolean }> = {
  summary: { q: t => `In a sentence or two, what does "${t}" teach?` },
  objectives: { q: () => 'What should a learner be able to do afterwards? One per line.', list: true },
  keyPoints: { q: () => 'What must they remember? Two to five points, one per line.', list: true },
  example: { q: () => 'What real example or situation shows it?' },
  mistake: { q: () => 'What do people most often get wrong here?' },
};
const lines = (s: string) => s.split('\n').map(x => x.replace(/^[-*]\s*/, '').trim()).filter(Boolean);

export const gapsOf = (l: DLesson): Field[] => (Object.keys(QUESTIONS) as Field[]).filter(k => (k === 'keyPoints' ? l.keyPoints.length < 2 : !l[k].length));

/** Asks about what a lesson still lacks. Answers go straight in; the AI can fill the rest from the documents and says what it could not find. */
export function LessonGaps({ discoveryId, lesson, onChange }: { discoveryId?: string; lesson: DLesson; onChange: (patch: Partial<DLesson>) => void }) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [asked, setAsked] = useState<string[]>([]);       // what the AI still wants to know
  const [busy, setBusy] = useState(false);
  const gaps = gapsOf(lesson);
  if (!gaps.length && !asked.length) return null;

  const mine = (): Partial<DLesson> => Object.fromEntries(gaps.filter(k => answers[k]?.trim()).map(k => [k, QUESTIONS[k].list ? [...(lesson[k] as string[]), ...lines(answers[k])] : answers[k].trim()]));

  const ask = async () => {
    setBusy(true);
    try {
      const said = [...gaps.map(k => ({ q: QUESTIONS[k].q(lesson.title), a: answers[k] || '' })), ...asked.map(q => ({ q, a: answers[q] || '' }))].filter(x => x.a.trim());
      const own = mine();
      const r = await discoveryApi.fillLesson(discoveryId!, { ...lesson, ...own }, said);
      const patch: Record<string, unknown> = { ...own };
      const now = { ...lesson, ...own };
      for (const k of [...gapsOf(now), 'include' as const]) if (r.fields[k]?.length && (k === 'keyPoints' || !now[k].length)) patch[k] = r.fields[k];
      onChange(patch as Partial<DLesson>);
      setAsked(r.questions); setAnswers({});
      toast.success('Filled what the material supports', r.questions.length ? 'There are questions left for you below.' : 'Read it through before you use it.');
    } catch (e) { toast.error(parseError(e).message); } finally { setBusy(false); }
  };

  return (
    <section className="rounded-lg border border-amber-200 bg-amber-50 p-3 space-y-3" aria-label="Questions about this lesson">
      <p className="text-sm font-medium text-amber-950">This lesson still needs something. Answer what you know.</p>
      {gaps.map(k => (
        <label key={k} className="block"><span className="text-xs text-slate-700">{QUESTIONS[k].q(lesson.title)}</span>
          <textarea rows={QUESTIONS[k].list ? 3 : 2} className={INPUT} value={answers[k] || ''} onChange={e => setAnswers(a => ({ ...a, [k]: e.target.value }))} /></label>
      ))}
      {asked.map(q => (
        <label key={q} className="block"><span className="text-xs text-slate-700">{q}</span>
          <textarea rows={2} className={INPUT} value={answers[q] || ''} onChange={e => setAnswers(a => ({ ...a, [q]: e.target.value }))} /></label>
      ))}
      <div className="flex flex-wrap gap-2">
        {discoveryId && <button type="button" className={BTN_QUIET} disabled={busy} onClick={() => void ask()}>{busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Sparkles className="w-4 h-4" aria-hidden />} Fill the rest with AI</button>}
        <button type="button" className={BTN_QUIET} disabled={busy || !Object.keys(mine()).length} onClick={() => { onChange(mine()); setAnswers({}); }}>Use my answers</button>
      </div>
    </section>
  );
}
