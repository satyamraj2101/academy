import { useCallback, useEffect, useState } from 'react';
import { discoveryApi, parseError, type PlanCompare } from './discoveryApi';

/** The plan against the real course. Only asked for once a course exists; refresh after a sync or a save that changed the outline. */
export function usePlanStatus(id: string, courseId: string | null) {
  const [plan, setPlan] = useState<PlanCompare | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const refresh = useCallback(async () => {
    if (!courseId) { setPlan(null); return; }
    setLoading(true); setError('');
    try {
      const r = await discoveryApi.compare(id);
      setPlan(r.plan); if (r.error) setError(r.error);
    } catch (e) { setError(parseError(e).message); } finally { setLoading(false); }
  }, [id, courseId]);
  useEffect(() => { void refresh(); }, [refresh]);
  return { plan, loading, error, refresh };
}
