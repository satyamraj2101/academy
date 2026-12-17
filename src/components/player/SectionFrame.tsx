import type { ReactNode } from 'react';
import { MonitorPlay, FileText, ListChecks, ClipboardList, Dumbbell, Image as ImageIcon, Presentation } from 'lucide-react';
import { SECTION_LABEL, minutesLabel, type SectionKind } from '../../lib/playerPrefs';

const ICON = { video: MonitorPlay, reading: FileText, quiz: ListChecks, assignment: ClipboardList, exercise: Dumbbell, image: ImageIcon, slides: Presentation, check: ListChecks } as const;

/** The one frame every kind of section sits in: a type chip, the title and the estimated minutes. */
export function SectionFrame({ kind, title, minutes = 0, id, children, bare = false }: { kind: SectionKind; title?: string; minutes?: number; id?: string; children: ReactNode; bare?: boolean }) {
  const Icon = ICON[kind];
  const label = SECTION_LABEL[kind];
  return (
    <section id={id} data-section={kind} aria-label={title ? `${label}: ${title}` : label} className="scroll-mt-20">
      <header className="mb-3 flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1">
        <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-slate-100 px-2.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
          <Icon className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />{label}
        </span>
        {title ? <h2 className="min-w-0 flex-1 truncate text-base font-medium text-slate-900 dark:text-white">{title}</h2> : <span className="flex-1" />}
        {minutes > 0 && <span className="tabular shrink-0 text-xs text-slate-500">{minutesLabel(minutes)}</span>}
      </header>
      {bare ? children : <div>{children}</div>}
    </section>
  );
}
