// Q13, X5: link each quiz question to the learning goals it tests, and see which goals no question in this quiz tests yet.
import { useCallback, useEffect, useState } from 'react';
import { Target } from 'lucide-react';
import { adminFetch } from '../../hooks/useD1Query';
import { toast } from '../../../lib/toast';

export interface GoalLink { lessonId: string; goal: string }
export interface GoalScope { final: boolean; lessons: { lessonId: string; title: string; goals: string[] }[]; links: Record<string, GoalLink[]> }

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').replace(/[.;:!?,\s]+$/, '').trim();
const has = (links: GoalLink[], lessonId: string, goal: string) => links.some(k => k.lessonId === lessonId && norm(k.goal) === norm(goal));

export function useQuizGoals(courseId: string, quizId: string, questionCount: number) {
  const [scope, setScope] = useState<GoalScope | null>(null);
  const load = useCallback(async () => {
    if (!courseId || !quizId) { setScope(null); return; }
    try { setScope(await adminFetch(`/academy/goal-coverage?courseId=${encodeURIComponent(courseId)}&quizId=${encodeURIComponent(quizId)}`) as GoalScope); }
    catch { setScope(null); /* goals are optional: a course without a plan has none */ }
  }, [courseId, quizId]);
  useEffect(() => { load(); }, [load, questionCount]);
  const save = async (questionId: string, links: GoalLink[]) => {
    const before = scope;
    setScope(s => s ? { ...s, links: { ...s.links, [questionId]: links } } : s);
    try { await adminFetch('/academy/goal-coverage', { method: 'POST', body: JSON.stringify({ courseId, questionId, links }) }); }
    catch (e: any) { setScope(before); toast.error(e?.message || 'Could not save the goals'); }
  };
  return { scope, save };
}

/** The goals no question in this quiz tests yet. Shown above the questions. */
export function QuizGoalsSummary({ scope }: { scope: GoalScope | null }) {
  if (!scope || !scope.lessons.length) return null;
  const all = Object.values(scope.links).flat();
  const open = scope.lessons.flatMap(l => l.goals.filter(g => !has(all, l.lessonId, g)).map(g => ({ title: l.title, goal: g })));
  const total = scope.lessons.reduce((n, l) => n + l.goals.length, 0);
  return (
    <div className={`rounded-lg border px-3 py-2 text-xs ${open.length ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
      <div className="flex items-center gap-1.5 font-semibold"><Target size={13} /> {scope.final ? 'Final assessment: ' : ''}{total - open.length} of {total} learning goals tested here</div>
      {open.length > 0 && (
        <ul className="mt-1 list-disc pl-5 space-y-0.5">
          {open.slice(0, 8).map((o, i) => <li key={i}><span className="text-amber-700">{o.title}:</span> {o.goal}</li>)}
          {open.length > 8 && <li>and {open.length - 8} more</li>}
        </ul>
      )}
    </div>
  );
}

/** Under one question: the goals it can test, as switches. */
export function QuestionGoals({ scope, questionId, onSave }: { scope: GoalScope | null; questionId: string; onSave: (questionId: string, links: GoalLink[]) => void }) {
  if (!scope || !scope.lessons.length) return null;
  const mine = scope.links[questionId] || [];
  const toggle = (lessonId: string, goal: string) => onSave(questionId, has(mine, lessonId, goal) ? mine.filter(k => !(k.lessonId === lessonId && norm(k.goal) === norm(goal))) : [...mine, { lessonId, goal }]);
  const many = scope.lessons.length > 1;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1.5 pl-1 text-[11px]" aria-label="Learning goals this question tests">
      <span className="text-slate-400">Tests:</span>
      {scope.lessons.flatMap(l => l.goals.map(g => {
        const on = has(mine, l.lessonId, g);
        return (
          <button key={`${l.lessonId}|${g}`} type="button" onClick={() => toggle(l.lessonId, g)} aria-pressed={on} title={many ? `${l.title}: ${g}` : g}
            className={`max-w-[18rem] truncate rounded-full border px-2 py-0.5 transition-colors ${on ? 'border-indigo-300 bg-indigo-50 text-indigo-700' : 'border-slate-200 text-slate-500 hover:border-slate-300'}`}>
            {many ? `${l.title}: ` : ''}{g}
          </button>
        );
      }))}
    </div>
  );
}
