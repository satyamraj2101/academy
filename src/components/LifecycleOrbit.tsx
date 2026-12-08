import { useEffect, useState } from 'react';
import { GraduationCap } from 'lucide-react';
import { useReducedMotion } from 'motion/react';

// The five stops of a contract's life, drawn as an orbit around the graduation cap: the thing the academy teaches, with the
// learner at the centre. One stop is lit at a time and the ring fills up to it, the same lit-stops idea the course covers use.
const STAGES = ['Request', 'Draft', 'Review', 'Sign', 'Renew'];
const NAVY = '#0a255c';
const SKY = '#38bdf8';
const C = 240;          // centre of the 480 x 480 drawing
const R = 172;          // radius of the ring the stops sit on
const LABEL_R = 138;    // labels sit just inside the ring
const CIRC = 2 * Math.PI * R;

const at = (i: number, r: number) => {
  const a = ((-90 + (360 / STAGES.length) * i) * Math.PI) / 180;
  return { x: C + r * Math.cos(a), y: C + r * Math.sin(a) };
};

export function LifecycleOrbit({ className = '' }: { className?: string }) {
  const reduce = useReducedMotion();
  const [current, setCurrent] = useState(2);

  useEffect(() => {
    if (reduce) return;
    const timer = setInterval(() => setCurrent(n => (n + 1) % STAGES.length), 2000);
    return () => clearInterval(timer);
  }, [reduce]);

  return (
    <div className={`relative mx-auto aspect-square w-full max-w-[520px] rounded-full shadow-floating ${className}`}>
      <svg
        viewBox="0 0 480 480"
        role="img"
        aria-label="A contract moves through five stops: request, draft, review, sign and renew"
        className="absolute inset-0 h-full w-full"
      >
        <circle cx={C} cy={C} r="238" fill={NAVY} />
        <circle cx={C} cy={C} r="238" fill="none" stroke="#fff" strokeOpacity="0.12" />
        <circle cx={C} cy={C} r="92" fill="none" stroke="#fff" strokeOpacity="0.12" />
        <circle cx={C} cy={C} r={R} fill="none" stroke="#fff" strokeOpacity="0.22" strokeWidth="1.5" />
        <circle
          cx={C} cy={C} r={R} fill="none" stroke={SKY} strokeWidth="2"
          transform={`rotate(-90 ${C} ${C})`}
          strokeDasharray={`${(CIRC * current) / STAGES.length} ${CIRC}`}
          style={{ transition: reduce ? 'none' : 'stroke-dasharray 600ms cubic-bezier(0.22, 1, 0.36, 1)' }}
        />
        {STAGES.map((name, i) => {
          const node = at(i, R);
          const label = at(i, LABEL_R);
          const lit = i <= current;
          return (
            <g key={name}>
              {i === current && <circle cx={node.x} cy={node.y} r="17" fill={SKY} fillOpacity="0.25" />}
              <circle
                cx={node.x} cy={node.y} r={i === current ? 9 : 7}
                fill={lit ? SKY : NAVY} stroke={lit ? SKY : '#fff'} strokeOpacity={lit ? 1 : 0.5} strokeWidth="1.5"
              />
              <text
                x={label.x} y={label.y} dy="5" textAnchor="middle" fontSize="16"
                fill="#fff" fillOpacity={lit ? 1 : 0.6} fontWeight={i === current ? 600 : 400}
              >
                {name}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="absolute left-1/2 top-1/2 flex aspect-square w-[24%] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white shadow-raised">
        <GraduationCap className="h-[46%] w-[46%] text-[#0a255c]" strokeWidth={1.5} aria-hidden="true" />
      </div>
    </div>
  );
}
