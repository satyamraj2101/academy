import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';
import { useIsFetching } from '@tanstack/react-query';
import { getRoutePending, subscribeRoutePending } from '../lib/routeProgress';

/**
 * A thin bar at the very top of the page. It runs from the moment the address changes until the new page's code and its first data
 * are in, so a click never looks dead. It waits 120 ms before showing, so quick background refreshes do not flicker it.
 */
export function RouteProgress() {
  const { pathname } = useLocation();
  const pending = useSyncExternalStore(subscribeRoutePending, getRoutePending, () => 0);
  const fetching = useIsFetching();
  const [navigating, setNavigating] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'run' | 'done'>('idle');
  const first = useRef(true);

  // A page change counts as loading for at least a moment, even when the next page is already in memory.
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    setNavigating(true);
    const t = setTimeout(() => setNavigating(false), 400);
    return () => clearTimeout(t);
  }, [pathname]);

  const busy = navigating || pending > 0 || fetching > 0;

  useEffect(() => {
    if (busy) {
      const t = setTimeout(() => setPhase('run'), 120);
      return () => clearTimeout(t);
    }
    setPhase(p => (p === 'run' ? 'done' : 'idle'));
    const t = setTimeout(() => setPhase('idle'), 300);
    return () => clearTimeout(t);
  }, [busy]);

  return (
    <>
      <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-0 z-[80] h-[3px]">
        <div
          className="h-full bg-sky-500 dark:bg-sky-400"
          style={{
            width: phase === 'run' ? '85%' : phase === 'done' ? '100%' : '0%',
            opacity: phase === 'idle' ? 0 : 1,
            transition: phase === 'run' ? 'width 8s cubic-bezier(0.1, 0.8, 0.2, 1)' : 'width 150ms ease-out, opacity 250ms ease-out 150ms',
          }}
        />
      </div>
      <div role="status" className="sr-only">{phase === 'run' ? 'Loading' : ''}</div>
    </>
  );
}
