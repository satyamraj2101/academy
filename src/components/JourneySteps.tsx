import type { LucideIcon } from 'lucide-react';

export interface JourneyStep { icon: LucideIcon; title: string; desc: string }

/** Numbered stops joined by one line: how a learner gets from the first click to a certificate. */
export function JourneySteps({ steps }: { steps: JourneyStep[] }) {
  const cols = steps.length === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-4';
  return (
    <ol className={`relative grid grid-cols-1 gap-10 sm:grid-cols-2 lg:gap-6 ${cols}`}>
      <div aria-hidden="true" className="absolute left-[12.5%] right-[12.5%] top-8 hidden h-px bg-slate-300 dark:bg-slate-700 lg:block" style={steps.length === 3 ? { left: '16.7%', right: '16.7%' } : undefined} />
      {steps.map((step, i) => {
        const Icon = step.icon;
        return (
          <li key={step.title} className="relative flex flex-col items-center text-center">
            <div className="relative z-10 mb-5 flex h-16 w-16 items-center justify-center rounded-full border border-[#0a255c]/30 bg-white shadow-raised dark:border-sky-400/40 dark:bg-surface-900">
              <Icon className="h-6 w-6 text-[#0a255c] dark:text-sky-300" strokeWidth={1.5} aria-hidden="true" />
              <span className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-[#0a255c] font-mono text-[11px] text-white ring-2 ring-white dark:bg-sky-400 dark:text-[#0a255c] dark:ring-surface-950">
                {i + 1}
              </span>
            </div>
            <h3 className="font-medium text-slate-900 dark:text-white">{step.title}</h3>
            <p className="mt-2 max-w-[26ch] text-sm leading-relaxed text-slate-600 dark:text-slate-400">{step.desc}</p>
          </li>
        );
      })}
    </ol>
  );
}
