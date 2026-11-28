import { Check, Lock } from 'lucide-react';

interface Props {
  /** 0 to 100. */
  percent: number;
  /** Outer size in px. */
  size?: number;
  /** Ring thickness in px. */
  stroke?: number;
  /** Show the number inside the ring (use from about 36px up). A finished ring shows a check instead. */
  showValue?: boolean;
  /** What the ring measures, for screen readers, for example "Lesson progress". */
  label?: string;
  /** Closed lessons show a padlock inside an empty ring. */
  locked?: boolean;
  /** Set when the ring is only decoration next to text that already says the same thing. */
  decorative?: boolean;
  /** "onDark" for use on a navy surface. */
  tone?: 'default' | 'onDark';
  className?: string;
}

/**
 * A radial progress ring: the arc fills clockwise from the top in the brand sky blue, and turns green with a check when the work is
 * done. It is the lesson's "how far along am I" everywhere it appears (player header, lesson list, lesson card).
 */
export function ProgressRing({ percent, size = 28, stroke = 3, showValue = false, label = 'Progress', locked = false, decorative = false, tone = 'default', className = '' }: Props) {
  const p = Math.max(0, Math.min(100, Math.round(Number.isFinite(percent) ? percent : 0)));
  const done = p >= 100;
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  const aria = decorative ? { 'aria-hidden': true as const } : { role: 'progressbar' as const, 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': p, 'aria-valuetext': locked ? 'Locked' : `${p}%` };
  const dark = tone === 'onDark';
  const iconSize = Math.max(10, Math.round(size * 0.46));
  return (
    <span className={`relative inline-flex shrink-0 items-center justify-center ${className}`} style={{ width: size, height: size }} {...aria}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className={dark ? 'stroke-white/20' : done ? 'stroke-emerald-500/25 dark:stroke-emerald-400/25' : 'stroke-slate-200 dark:stroke-slate-700'} />
        {p > 0 && !locked && (
          <circle
            cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} strokeLinecap="round"
            strokeDasharray={c} strokeDashoffset={c * (1 - p / 100)}
            className={`transition-[stroke-dashoffset] duration-700 ease-out ${dark ? (done ? 'stroke-emerald-400' : 'stroke-sky-300') : done ? 'stroke-emerald-500 dark:stroke-emerald-400' : 'stroke-indigo-500 dark:stroke-indigo-400'}`}
          />
        )}
      </svg>
      <span className="absolute inset-0 flex items-center justify-center" aria-hidden="true">
        {locked ? <Lock className="text-slate-400 dark:text-slate-500" style={{ width: iconSize, height: iconSize }} strokeWidth={1.75} />
          : done ? <Check className={dark ? 'text-emerald-300' : 'text-emerald-600 dark:text-emerald-400'} style={{ width: iconSize, height: iconSize }} strokeWidth={2.5} />
          : showValue ? <span className={`font-mono font-medium tabular-nums ${dark ? 'text-white' : 'text-slate-900 dark:text-white'}`} style={{ fontSize: Math.max(9, Math.round(size * 0.3)) }}>{p}</span> : null}
      </span>
    </span>
  );
}
