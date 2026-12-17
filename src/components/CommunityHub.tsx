import { useEffect, useRef, useState } from 'react';
import { Award, Pause, Play, GraduationCap, MessagesSquare, Sparkles, Trophy, UsersRound } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useReducedMotion } from 'motion/react';

// What a learner joins, drawn as a hub: the person at the centre and the five things the academy gives them around it.
// Every spoke is a feature that exists on the site. One spoke is lit at a time, which is the only motion. It plays once through when the
// diagram scrolls into view, never loops, can be paused, and does not start at all when the visitor asked for reduced motion (WCAG 2.2.2).
interface Spoke { icon: LucideIcon; title: string; line: string; x: number; y: number }

const SPOKES: Spoke[] = [
  { icon: MessagesSquare, title: 'Discussions', line: 'Ask on any lesson, read what others asked', x: 50, y: 8 },
  { icon: UsersRound, title: 'Peer reviews', line: 'Review a classmate, get your work reviewed', x: 82, y: 36 },
  { icon: Trophy, title: 'Leaderboard', line: 'Earn points as you learn', x: 70, y: 89 },
  { icon: Sparkles, title: 'Study assistant', line: 'Ask questions while you study', x: 30, y: 89 },
  { icon: Award, title: 'Certificates', line: 'Credentials anyone can verify', x: 18, y: 36 },
];

const SKY = '#38bdf8';

function Chip({ spoke, lit }: { spoke: Spoke; lit: boolean }) {
  const Icon = spoke.icon;
  return (
    <div className={`flex w-[196px] items-start gap-3 rounded-card border bg-white p-3 shadow-raised transition-colors duration-300 dark:bg-surface-900 ${lit ? 'border-sky-400' : 'border-slate-200 dark:border-slate-700'}`}>
      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-control transition-colors duration-300 ${lit ? 'bg-[#0a255c] text-white dark:bg-sky-400 dark:text-[#0a255c]' : 'bg-slate-100 text-[#0a255c] dark:bg-slate-800 dark:text-sky-300'}`}>
        <Icon className="h-[18px] w-[18px]" strokeWidth={1.5} aria-hidden="true" />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-medium leading-tight text-slate-900 dark:text-white">{spoke.title}</span>
        <span className="mt-1 block text-xs leading-snug text-slate-600 dark:text-slate-400">{spoke.line}</span>
      </span>
    </div>
  );
}

export const SPOKE_STEP_MS = 2400;

/** Walks the lit spoke once around while `playing`, then stops on the last one. */
export function useSpokeTour(count: number, playing: boolean) {
  const [current, setCurrent] = useState(0);
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!playing || done) return;
    const timer = setTimeout(() => {
      if (current >= count - 1) setDone(true);
      else setCurrent(current + 1);
    }, SPOKE_STEP_MS);
    return () => clearTimeout(timer);
  }, [playing, done, current, count]);
  const replay = () => { setCurrent(0); setDone(false); };
  return { current, done, replay };
}

export function CommunityHub({ className = '' }: { className?: string }) {
  const reduce = useReducedMotion();
  const rootRef = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setInView(true); return; }
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { threshold: 0.4 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const { current, done, replay } = useSpokeTour(SPOKES.length, !reduce && inView && !paused);

  return (
    <div ref={rootRef} className={`mx-auto w-full max-w-[560px] ${className}`}>
      <div className="relative mx-auto aspect-square w-full max-w-[460px] md:max-w-none">
        <svg viewBox="0 0 100 100" role="img" aria-label="A learner at the centre of the academy: discussions, peer reviews, a leaderboard, a study assistant and certificates" className="absolute inset-0 h-full w-full overflow-visible text-[#0a255c] dark:text-sky-100">
          <circle cx="50" cy="50" r="42" className="fill-white stroke-slate-200 dark:fill-surface-900 dark:stroke-slate-700" strokeWidth="0.3" />
          <circle cx="50" cy="50" r="31" fill="none" stroke="currentColor" strokeOpacity="0.1" strokeWidth="0.3" />
          <circle cx="50" cy="50" r="20" fill="none" stroke="currentColor" strokeOpacity="0.1" strokeWidth="0.3" />
          {SPOKES.map((s, i) => {
            const dx = s.x - 50, dy = s.y - 50, len = Math.hypot(dx, dy);
            const from = { x: 50 + (dx / len) * 17, y: 50 + (dy / len) * 17 };
            const ring = { x: 50 + (dx / len) * 42, y: 50 + (dy / len) * 42 };
            const on = i === current;
            return (
              <g key={s.title}>
                <line x1={from.x} y1={from.y} x2={s.x} y2={s.y} stroke={on ? SKY : 'currentColor'} strokeOpacity={on ? 1 : 0.18} strokeWidth={on ? 0.6 : 0.35} style={{ transition: 'stroke 300ms, stroke-opacity 300ms' }} />
                <circle cx={ring.x} cy={ring.y} r={on ? 1.6 : 1.1} fill={on ? SKY : 'currentColor'} fillOpacity={on ? 1 : 0.35} style={{ transition: 'fill 300ms' }} />
              </g>
            );
          })}
        </svg>

        <div className="absolute left-1/2 top-1/2 flex aspect-square w-[20%] -translate-x-1/2 -translate-y-[66%] items-center justify-center rounded-full bg-[#0a255c] shadow-raised dark:bg-sky-400">
          <GraduationCap className="h-[50%] w-[50%] text-white dark:text-[#0a255c]" strokeWidth={1.5} aria-hidden="true" />
        </div>
        <p className="absolute left-1/2 top-[57%] w-[28%] -translate-x-1/2 text-center text-[13px] font-medium leading-tight text-[#0a255c] dark:text-white">
          SpotCLM <span className="block text-sky-700 dark:text-sky-300">community</span>
        </p>

        {/* Spokes as cards, on the hub from tablet width up */}
        {SPOKES.map((s, i) => (
          <div key={s.title} className="absolute hidden -translate-x-1/2 -translate-y-1/2 md:block" style={{ left: `${s.x}%`, top: `${s.y}%` }}>
            <Chip spoke={s} lit={i === current} />
          </div>
        ))}
      </div>

      {!reduce && (
        <div className="mt-3 flex justify-center">
          <button
            type="button"
            onClick={() => (done ? replay() : setPaused(p => !p))}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-control px-3 text-sm text-slate-600 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
          >
            {done || paused ? <Play className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" /> : <Pause className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />}
            {done ? 'Replay highlights' : paused ? 'Resume highlights' : 'Pause highlights'}
          </button>
        </div>
      )}

      {/* On a phone the same five things sit under the hub as a list */}
      <ul className="mt-6 grid gap-3 sm:grid-cols-2 md:hidden">
        {SPOKES.map((s, i) => (
          <li key={s.title}><div className="[&>div]:w-full"><Chip spoke={s} lit={i === current} /></div></li>
        ))}
      </ul>
    </div>
  );
}
