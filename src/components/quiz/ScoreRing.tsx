import { useEffect, useState } from 'react';
import { countUpValue, ringOffset } from '../../lib/quizFlow';

const R = 52, C = 2 * Math.PI * R;

/** A score ring that counts up over about 600 ms. With reduced motion it simply shows the final score. */
export function ScoreRing({ score, passed, duration = 600 }: { score: number; passed: boolean; duration?: number }) {
  const reduced = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const [shown, setShown] = useState(reduced ? score : 0);
  useEffect(() => {
    if (reduced) { setShown(score); return; }
    let raf = 0; const t0 = performance.now();
    const tick = (now: number) => { setShown(countUpValue(score, now - t0, duration)); if (now - t0 < duration) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [score, duration, reduced]);
  return (
    <div className="relative mx-auto h-40 w-40" role="img" aria-label={`Score ${score} percent, ${passed ? 'passed' : 'not passed yet'}`}>
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="60" cy="60" r={R} fill="none" strokeWidth="10" className="stroke-line" />
        <circle cx="60" cy="60" r={R} fill="none" strokeWidth="10" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={ringOffset(shown, C)} className={passed ? 'stroke-success' : 'stroke-warning'} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center" aria-hidden="true">
        <span className="tabular text-4xl font-semibold text-ink">{shown}%</span>
        <span className="text-xs font-medium text-muted">{passed ? 'Passed' : 'Not yet'}</span>
      </div>
    </div>
  );
}
