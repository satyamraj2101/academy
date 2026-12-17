import { useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useQuery } from '@tanstack/react-query';
import { academyAPI } from '../../academy/api';
import { Loader2 } from 'lucide-react';
import { formatNumber } from '../../lib/format';

interface LeaderboardEntry { rank: number; name: string; points: number; isMe: boolean }
interface Board { period: 'all' | 'week'; leaderboard: LeaderboardEntry[]; myPoints: number; myRank: number; pointRules: { label: string; points: number }[] }

export function LeaderboardComponent() {
  const [period, setPeriod] = useState<'all' | 'week'>('week');

  const { data, isLoading } = useQuery({
    queryKey: ['academy', 'gamification', 'leaderboard', period],
    queryFn: () => academyAPI.gamification.leaderboard(period) as Promise<Board>,
  });

  const leaderboard = data?.leaderboard || [];

  return (
    <div className="pt-24 pb-16 min-h-screen bg-surface-50 dark:bg-surface-950">
      <Helmet>
        <title>Leaderboard | SpotCLM Academy</title>
      </Helmet>
      <div className="page-frame mx-auto max-w-3xl">
        <h1 className="text-3xl font-medium text-slate-900 dark:text-white">Leaderboard</h1>
        <p className="mt-1 text-slate-600 dark:text-slate-400">Learners ranked by points. Other learners appear as first name and last initial only.</p>

        <details className="mt-4 rounded-card border border-slate-200 bg-white p-4 text-sm dark:border-slate-800 dark:bg-slate-900">
          <summary className="cursor-pointer font-medium text-slate-900 dark:text-white">How do points work?</summary>
          <ul className="mt-3 space-y-1.5 text-slate-600 dark:text-slate-400">
            {(data?.pointRules || [{ label: 'Finish a lesson', points: 10 }, { label: 'Pass a quiz (first pass)', points: 25 }, { label: 'Finish a whole course', points: 50 }]).map(r => <li key={r.label} className="flex justify-between"><span>{r.label}</span><span className="tabular text-slate-900 dark:text-white">+{r.points}</span></li>)}
          </ul>
          <p className="mt-3 text-xs text-slate-500">Points are not money and never change your progress. "This week" counts lessons and quizzes from the last 7 days.</p>
        </details>

        <div role="group" aria-label="Time range" className="mt-6 inline-flex rounded-control border border-slate-200 p-0.5 dark:border-slate-700">
          {([['week', 'This week'], ['all', 'All time']] as const).map(([k, label]) => (
            <button key={k} onClick={() => setPeriod(k)} aria-pressed={period === k} className={`min-h-[40px] rounded-control px-4 text-sm font-medium transition-colors ${period === k ? 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-white' : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'}`}>{label}</button>
          ))}
        </div>

        {data && (
          <div className="mt-4 mb-6 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-card p-4 flex items-center justify-between">
            <span className="text-sm text-slate-600 dark:text-slate-400">Your rank <span className="tabular text-slate-900 dark:text-white">{data.myRank ? `#${data.myRank}` : 'not ranked yet'}</span></span>
            <span className="tabular text-sm text-slate-900 dark:text-white">{formatNumber(data.myPoints)} points</span>
          </div>
        )}

        {isLoading ? (
          <div className="flex justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-slate-500" aria-label="Loading" /></div>
        ) : leaderboard.length === 0 ? (
          <p className="text-center text-slate-500 py-16">{period === 'week' ? 'No one has earned points this week yet. Finish a lesson to be first.' : 'No one has earned points yet.'}</p>
        ) : (
          <ol className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-card divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden shadow-sm">
            {leaderboard.map(entry => (
              <li key={entry.rank} className={`flex items-center gap-4 px-5 py-4 ${entry.isMe ? 'bg-slate-100 dark:bg-slate-800' : ''}`}>
                <span className={`tabular w-7 text-center text-sm ${entry.rank <= 3 ? 'text-slate-900 dark:text-white' : 'text-slate-500'}`}>{entry.rank}</span>
                <div aria-hidden="true" className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-300 font-medium text-sm shrink-0">{entry.name.charAt(0)}</div>
                <span className="flex-1 font-medium text-slate-900 dark:text-white truncate">{entry.name}{entry.isMe && <span className="ml-2 text-xs font-normal text-slate-500">(you)</span>}</span>
                <span className="tabular text-slate-900 dark:text-white">{formatNumber(entry.points)} points</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
