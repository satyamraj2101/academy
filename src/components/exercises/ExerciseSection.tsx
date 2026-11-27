import { useCallback, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { academyAPI } from '../../academy/api';
import { toast } from '../../lib/toast';
import { gradeExercise, parseExercise, type ExerciseProgress, type Grade } from '../../../functions/api/academy/_exercises';
import { ExerciseFrame } from './ExerciseFrame';
import { OrderExercise } from './OrderExercise';
import { RedFlagExercise } from './RedFlagExercise';
import { MatchExercise } from './MatchExercise';
import { LeakCalculator } from './LeakCalculator';

export const EXERCISE_PROGRESS_KEY = (lessonId: string) => ['exercise-progress', lessonId];
export type SavedExercise = ExerciseProgress & { required: boolean; lastAnswer: unknown };
export type ExerciseProgressData = { tracking: boolean; exercises: SavedExercise[] };

/**
 * One interactive exercise in a lesson. Answers are checked on the spot for instant feedback and, for an enrolled student,
 * also sent to the server, which re-grades them and keeps the progress. With `preview` (the admin builder) nothing is saved.
 */
export function ExerciseSection({ content, lessonId, preview = false }: { content: string; lessonId: string; preview?: boolean }) {
  const ex = useMemo(() => parseExercise(content), [content]);
  const queryClient = useQueryClient();
  const tracked = !preview && !!lessonId && !!ex;
  const { data, isLoading } = useQuery({
    queryKey: EXERCISE_PROGRESS_KEY(lessonId),
    queryFn: () => academyAPI.lessons.exerciseProgress.get(lessonId) as Promise<ExerciseProgressData>,
    enabled: tracked,
  });
  const [localTries, setLocalTries] = useState(0);
  const [localDone, setLocalDone] = useState(false);

  const save = useMutation({
    mutationFn: (answer: unknown) => academyAPI.lessons.exerciseProgress.save({ lessonId, exerciseId: ex!.exerciseId, answer }) as Promise<{ progress: SavedExercise }>,
    onSuccess: (res) => {
      queryClient.setQueryData<ExerciseProgressData>(EXERCISE_PROGRESS_KEY(lessonId), (old) => ({
        tracking: true,
        exercises: [...(old?.exercises || []).filter(e => e.exerciseId !== res.progress.exerciseId), res.progress],
      }));
    },
    onError: () => toast.error('Your result could not be saved', 'Check your connection and try again.'),
  });

  const progress = data?.exercises.find(e => e.exerciseId === ex?.exerciseId);
  const tracking = tracked && !!data?.tracking;

  const check = useCallback((answer: unknown): Grade | null => {
    if (!ex) return null;
    const g = gradeExercise(ex, answer);
    if (!g.ok) { toast.error('That answer could not be checked', g.error); return null; }
    setLocalTries(t => t + 1);
    if (g.grade.passed) setLocalDone(true);
    if (tracking) save.mutate(answer);
    return g.grade;
  }, [ex, tracking, save]);

  if (!ex) return <p className="text-sm text-slate-500">This exercise could not be loaded.</p>;
  if (tracked && isLoading) return <div className="h-40 rounded-card bg-slate-100 dark:bg-slate-900 flex items-center justify-center"><Loader2 className="w-5 h-5 animate-spin text-slate-500" aria-label="Loading the exercise" /></div>;

  const completed = !!progress?.completed || localDone;
  const attempts = Math.max(progress?.attempts ?? 0, localTries);
  const saved = progress?.lastAnswer ?? null;

  return (
    <ExerciseFrame kind={ex.kind} title={ex.title} prompt={ex.prompt} required={ex.required} completed={completed} attempts={attempts}>
      {ex.kind === 'order' && <OrderExercise key={ex.exerciseId} ex={ex} saved={saved} check={check} />}
      {ex.kind === 'redflag' && <RedFlagExercise key={ex.exerciseId} ex={ex} saved={saved} check={check} />}
      {ex.kind === 'match' && <MatchExercise key={ex.exerciseId} ex={ex} saved={saved} check={check} />}
      {ex.kind === 'leak' && <LeakCalculator key={ex.exerciseId} ex={ex} saved={saved} check={check} />}
    </ExerciseFrame>
  );
}
