import { useQuery } from '@tanstack/react-query';
import { academyAPI } from '../../academy/api';
import { NO_AIDS, readStudyAids, type StudyAids } from '../../lib/studyAids';

/** The approved study aids of a lesson. A failed or empty answer is "none": every piece hides itself, nothing else is affected. */
export function useStudyAids(lessonId: string | undefined, enabled = true): StudyAids {
  const q = useQuery({
    queryKey: ['studyAids', lessonId],
    queryFn: async () => readStudyAids(await academyAPI.studyAids.get(lessonId!)),
    enabled: !!lessonId && enabled,
    staleTime: 5 * 60_000,
    retry: false,
  });
  return q.data ?? NO_AIDS;
}

/** Private, best-effort: a failed write never gets in the student's way. */
export function recordAidEvent(lessonId: string, aidId: string, event: 'why_open' | 'hint_step' | 'hint_answer' | 'recall_answer', detail?: Record<string, unknown>) {
  void Promise.resolve(academyAPI.studyAids.event({ lessonId, aidId, event, detail })).catch(() => {});
}
