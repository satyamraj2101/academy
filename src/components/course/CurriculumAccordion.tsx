import { useState } from 'react';
import { ChevronDown, Lock, PlayCircle, FileText, Layers, CheckCircle2, Eye } from 'lucide-react';
import { lessonAccess, lessonKind, lessonLength, pluralise, stripModulePrefix, totalMinutes, type CurriculumModule, type CurriculumLesson } from '../../lib/courseMeta';

const KIND_ICON = { video: PlayCircle, reading: FileText, interactive: Layers };

/**
 * The curriculum as an accordion: one panel per module, a row per lesson with its type icon, length and state. A lesson that is closed
 * says why ("Finish lesson 2 to unlock", "Enroll to unlock"), so a lock is never a mystery. Free previews and (for enrolled students)
 * open lessons are buttons; locked rows are plain text.
 */
export function CurriculumAccordion({ modules, enrolled, onOpenLesson }: { modules: CurriculumModule[]; enrolled: boolean; onOpenLesson: (lesson: CurriculumLesson, kind: 'preview' | 'learn') => void }) {
  const [open, setOpen] = useState<Set<string>>(() => new Set(modules[0] ? [modules[0].id] : []));
  const access = lessonAccess(modules, enrolled);
  const allOpen = modules.length > 0 && open.size === modules.length;
  const toggle = (id: string) => setOpen(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  let number = 0;

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3 text-sm text-muted">
        <span>{pluralise(modules.length, 'module')} · {pluralise(modules.reduce((n, m) => n + (m.lessons?.length || 0), 0), 'lesson')}</span>
        <button type="button" onClick={() => setOpen(allOpen ? new Set() : new Set(modules.map(m => m.id)))} className="font-medium text-link hover:underline">{allOpen ? 'Collapse all' : 'Expand all'}</button>
      </div>
      <div className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
        {modules.map((mod, mi) => {
          const lessons = mod.lessons || [];
          const isOpen = open.has(mod.id);
          const mins = totalMinutes(lessons);
          return (
            <section key={mod.id}>
              <h3>
                <button type="button" aria-expanded={isOpen} aria-controls={`mod-${mod.id}`} onClick={() => toggle(mod.id)} className="flex min-h-[56px] w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2 sm:px-5">
                  <ChevronDown className={`h-4 w-4 shrink-0 text-muted transition-transform motion-reduce:transition-none ${isOpen ? 'rotate-180' : ''}`} strokeWidth={1.5} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs text-muted">Module {mi + 1}</span>
                    <span className="block font-medium text-ink">{stripModulePrefix(mod.title)}</span>
                  </span>
                  <span className="tabular shrink-0 text-xs text-muted">{pluralise(lessons.length, 'lesson')}{mins > 0 ? ` · ${lessonLength(mins)}` : ''}</span>
                </button>
              </h3>
              <div id={`mod-${mod.id}`} hidden={!isOpen} className="border-t border-line">
                {lessons.length === 0 && <p className="px-5 py-4 text-sm text-muted">Lessons coming soon.</p>}
                <ul>
                  {lessons.map(lesson => {
                    number += 1;
                    const a = access.get(lesson.id)!;
                    const { kind, label } = lessonKind(lesson);
                    const Icon = KIND_ICON[kind];
                    const len = lessonLength(lesson.video_duration_minutes);
                    const clickable = a.state === 'preview' || a.state === 'open' || a.state === 'done';
                    const body = (
                      <>
                        <Icon className="mt-0.5 h-5 w-5 shrink-0 text-muted" strokeWidth={1.5} aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className={`block text-sm ${a.state === 'locked' ? 'text-body' : 'font-medium text-ink'}`}>
                            <span className="tabular mr-1.5 text-muted">{number}.</span>{lesson.title}
                          </span>
                          <span className="block text-xs text-muted">
                            {label}{len ? ` · ${len}` : ''}
                            {a.state === 'locked' && <> · <span>{a.reason}</span></>}
                            {a.state === 'open' && a.note && <> · <span className="text-link">{a.note}</span></>}
                          </span>
                        </span>
                        {a.state === 'done' && <CheckCircle2 role="img" aria-label="Completed" className="mt-0.5 h-5 w-5 shrink-0 text-success" strokeWidth={1.5} />}
                        {a.state === 'locked' && <Lock role="img" aria-label={a.reason} className="mt-0.5 h-4 w-4 shrink-0 text-muted" strokeWidth={1.5} />}
                        {a.state === 'preview' && <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-full border border-line px-2.5 py-0.5 text-xs font-medium text-link"><Eye className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />Free preview</span>}
                      </>
                    );
                    return (
                      <li key={lesson.id} className="border-b border-line last:border-b-0">
                        {clickable ? (
                          <button type="button" onClick={() => onOpenLesson(lesson, a.state === 'preview' ? 'preview' : 'learn')} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-surface-2 sm:px-5">{body}</button>
                        ) : (
                          <div className="flex items-start gap-3 px-4 py-3 sm:px-5">{body}</div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
