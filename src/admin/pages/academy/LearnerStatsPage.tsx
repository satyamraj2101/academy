// M9: where learners stop watching and which questions they get wrong, per lesson, for the person who made the course.
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BarChart3, Loader2 } from 'lucide-react';
import { adminFetch, useD1Query } from '../../hooks/useD1Query';

interface Checkpoint { id: string; text: string; answered: number; wrong: number; wrongShare: number }
interface Video { videoId: string; title: string; duration: number; viewers: number; finished: number; watchedShare: number; few: boolean; curve: number[]; drop: { at: number; fall: number; chapter: string | null } | null; checkpoints: Checkpoint[] }
interface Lesson { id: string; title: string; completed: number; videos: Video[] }
interface Question { id: string; text: string; answered: number; wrong: number; wrongShare: number; graded: boolean }
interface Quiz { id: string; title: string; final: boolean; takers: number; few: boolean; questions: Question[] }
export interface CourseStats { course: { id: string; title: string }; learners: number; minLearners: number; modules: { id: string; title: string; lessons: Lesson[]; quizzes: Quiz[] }[]; finals: Quiz[] }

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

function Curve({ curve, duration }: { curve: number[]; duration: number }) {
  if (!curve.length) return null;
  return (
    <div className="flex items-end gap-px h-10" role="img" aria-label={`Share of viewers still watching across the video: ${curve[0]}% at the start, ${curve[curve.length - 1]}% at the end (${clock(duration)})`}>
      {curve.map((v, i) => <div key={i} className="flex-1 bg-indigo-400 rounded-sm" style={{ height: `${Math.max(2, v)}%` }} />)}
    </div>
  );
}

function VideoBlock({ v }: { v: Video }) {
  return (
    <div className="rounded-lg border border-slate-200 p-3 space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-medium text-slate-900">{v.title} <span className="text-slate-500 font-normal">({clock(v.duration)})</span></p>
        <p className="text-xs text-slate-600">{v.viewers} watched, {v.finished} finished, {v.watchedShare}% watched on average</p>
      </div>
      {v.viewers === 0 ? <p className="text-xs text-slate-500">Nobody has watched this video yet.</p> : (
        <>
          <Curve curve={v.curve} duration={v.duration} />
          {v.drop
            ? <p className="text-sm text-slate-800">Most viewers stop around {clock(v.drop.at)}{v.drop.chapter ? ` in "${v.drop.chapter}"` : ''}: {v.drop.fall}% fewer watch on from there.</p>
            : <p className="text-xs text-slate-600">No single place where many viewers stop.</p>}
          {v.few && <p className="text-xs text-amber-700">Too few viewers yet for these numbers to mean much.</p>}
        </>
      )}
      {v.checkpoints.some(c => c.answered) && (
        <ul className="text-xs text-slate-700 space-y-0.5">
          {v.checkpoints.map(c => <li key={c.id}>Question in the video, "{c.text}": {c.wrong} of {c.answered} wrong ({c.wrongShare}%)</li>)}
        </ul>
      )}
    </div>
  );
}

function QuizBlock({ q }: { q: Quiz }) {
  const hard = q.questions.filter(x => x.graded && x.answered).slice(0, 5);
  return (
    <div className="rounded-lg border border-slate-200 p-3 space-y-1.5">
      <p className="text-sm font-medium text-slate-900">{q.final ? 'Final assessment' : 'Quiz'}: {q.title} <span className="text-slate-500 font-normal">({q.takers} took it)</span></p>
      {!hard.length ? <p className="text-xs text-slate-500">No first tries to count yet.</p> : (
        <ol className="list-decimal pl-5 text-sm text-slate-800 space-y-0.5">
          {hard.map(x => <li key={x.id}>{x.text} <span className="text-slate-600">{x.wrong} of {x.answered} first tries wrong ({x.wrongShare}%)</span></li>)}
        </ol>
      )}
      {q.few && q.takers > 0 && <p className="text-xs text-amber-700">Too few learners yet for these numbers to mean much.</p>}
    </div>
  );
}

export function CourseStatsView({ s }: { s: CourseStats }) {
  return (
    <div className="space-y-5">
      <p className="text-sm text-slate-700">{s.learners} {s.learners === 1 ? 'learner is' : 'learners are'} enrolled. Quizzes count each learner's first try only. Numbers mean little below {s.minLearners} learners.</p>
      {s.modules.map(m => (
        <section key={m.id} className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 space-y-3">
          <h2 className="text-base font-medium text-slate-900">{m.title}</h2>
          {m.lessons.map(l => (
            <div key={l.id} className="space-y-2">
              <p className="text-sm font-medium text-slate-800">{l.title} <span className="text-xs font-normal text-slate-500">{l.completed} finished the lesson</span></p>
              {l.videos.map(v => <VideoBlock key={v.videoId} v={v} />)}
            </div>
          ))}
          {m.quizzes.map(q => <QuizBlock key={q.id} q={q} />)}
        </section>
      ))}
      {s.finals.map(q => <QuizBlock key={q.id} q={q} />)}
    </div>
  );
}

export default function LearnerStatsPage() {
  const [params, setParams] = useSearchParams();
  const courseId = params.get('course') || '';
  const list = useD1Query<{ courses: { id: string; title: string; learners: number }[] }>('/academy/learner-stats');
  const [stats, setStats] = useState<{ id: string; data: CourseStats | null; error: boolean } | null>(null);
  useEffect(() => {
    if (!courseId) { setStats(null); return; }
    let live = true;
    setStats({ id: courseId, data: null, error: false });
    adminFetch(`/academy/learner-stats?courseId=${encodeURIComponent(courseId)}`)
      .then(d => { if (live) setStats({ id: courseId, data: d as CourseStats, error: false }); })
      .catch(() => { if (live) setStats({ id: courseId, data: null, error: true }); });
    return () => { live = false; };
  }, [courseId]);
  const shown = stats?.id === courseId ? stats.data : null;
  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <div className="flex items-center gap-2"><BarChart3 className="w-5 h-5 text-slate-500" aria-hidden /><h1 className="text-xl font-semibold text-slate-900">Learner stats</h1></div>
      <p className="text-sm text-slate-600">Where learners stop watching each lesson video, and which questions they get wrong. Counts only: no learner is named.</p>
      <label className="block text-sm">Course
        <select className="mt-1 w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2" value={courseId} onChange={e => setParams(e.target.value ? { course: e.target.value } : {})}>
          <option value="">Pick a course</option>
          {(list.data?.courses || []).map(c => <option key={c.id} value={c.id}>{c.title} ({c.learners} {c.learners === 1 ? 'learner' : 'learners'})</option>)}
        </select>
      </label>
      {courseId && !shown && !stats?.error && <p className="flex items-center gap-2 text-sm text-slate-600"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Counting</p>}
      {courseId && stats?.error && <p className="text-sm text-rose-700">The stats could not be loaded.</p>}
      {shown && <CourseStatsView s={shown} />}
    </div>
  );
}
