import { LIMITS, newId, type DiscoveryDoc, type DModule, type DraftModule, type Proposal } from './discoveryApi';

export interface ApplyChoice { mode: 'replace' | 'append'; moduleIds: string[]; addGlossary: boolean; addQuestions: boolean }

/** A proposed module as the document stores it: the extra fields the engine adds (minutes) are dropped, ids kept. */
const asModule = (m: DraftModule): DModule => ({
  id: m.id, title: m.title, description: m.description, objectives: m.objectives,
  lessons: m.lessons.map(({ minutes: _m, ...l }) => ({ ...l })),
});

const norm = (t: string) => t.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Replace swaps the outline but must not cut the plan from the real course: a drafted module or lesson with the same title as an old one
 * keeps the old one's links (moduleId, lessonId) and what the plan expects of it, so the course and the plan stay tied together.
 */
function keepLinks(old: DModule[], next: DModule[]): DModule[] {
  const used = new Set<string>();
  const byTitle = new Map(old.map(m => [norm(m.title), m]));
  return next.map(m => {
    const o = byTitle.get(norm(m.title));
    const ol = new Map((o?.lessons || []).map(l => [norm(l.title), l]));
    const lessons = m.lessons.map(l => {
      const x = ol.get(norm(l.title));
      if (!x?.lessonId || used.has(x.lessonId)) return l;
      used.add(x.lessonId);
      return { ...l, lessonId: x.lessonId, ...(x.wantVideo !== undefined ? { wantVideo: x.wantVideo } : {}), ...(x.wantAssignment !== undefined ? { wantAssignment: x.wantAssignment } : {}) };
    });
    if (!o?.moduleId || used.has(o.moduleId)) return { ...m, lessons };
    used.add(o.moduleId);
    return { ...m, lessons, moduleId: o.moduleId, ...(o.wantQuiz !== undefined ? { wantQuiz: o.wantQuiz } : {}) };
  });
}

/**
 * Puts the accepted part of a drafted outline into the document. Replace swaps the whole outline; append adds the chosen modules after
 * the existing ones. New glossary terms are added once, and what the AI could not find in the documents becomes one note for the creator.
 */
export function applyProposal(doc: DiscoveryDoc, p: Proposal, choice: ApplyChoice): { doc: DiscoveryDoc; modules: number; lessons: number } {
  const picked = p.modules.filter(m => choice.moduleIds.includes(m.id)).map(asModule);
  const keep = choice.mode === 'append' ? doc.modules : [];
  const modules = [...keep, ...(choice.mode === 'replace' ? keepLinks(doc.modules, picked) : picked)].slice(0, LIMITS.modules);
  let notes = doc.notes;
  const pickedTitles = new Set(picked.flatMap(m => m.lessons.map(l => l.title)));
  const qs = choice.addQuestions ? p.questions.filter(q => [...pickedTitles].some(t => q.startsWith(`${t}:`))) : [];
  if (qs.length) notes = [...notes, { id: newId('note'), title: 'Open questions from the outline draft', text: qs.map(q => `- ${q}`).join('\n') }];
  const known = new Set(doc.glossary.map(g => g.term.toLowerCase()));
  const glossary = choice.addGlossary ? [...doc.glossary, ...p.glossary.filter(g => !known.has(g.term.toLowerCase()))] : doc.glossary;
  // what the draft read out of the documents fills only what the creator left blank
  const brief = { ...doc.brief };
  for (const [k, v] of Object.entries(p.brief || {}) as [keyof typeof brief, string][]) if (k === 'level' ? !doc.brief.audience.trim() : !brief[k].trim()) brief[k] = v;
  const must = doc.requirements.must.length ? doc.requirements.must : p.requirements?.must || [];
  const next: DiscoveryDoc = { ...doc, brief, requirements: { ...doc.requirements, must }, modules, notes, glossary: glossary.slice(0, LIMITS.glossary) };
  return { doc: next, modules: picked.length, lessons: picked.reduce((n, m) => n + m.lessons.length, 0) };
}

/** Minutes shown as "3 h 20 min". */
export const hours = (min: number) => (min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}` : `${min} min`);

/** A rough wait for the draft: reading what is not yet read (about 10 s per 14,000 characters), then about a minute per module. */
export function estimateWait(unreadChars: number, modules: number): number {
  return Math.max(2, Math.round((Math.ceil(unreadChars / 14000) * 10 + modules * 60 + 60) / 60));
}
