import { LIMITS, newId, type DiscoveryDoc, type DModule, type DraftModule, type Proposal } from './discoveryApi';

export interface ApplyChoice { mode: 'replace' | 'append'; moduleIds: string[]; addGlossary: boolean; addQuestions: boolean }

/** A proposed module as the document stores it: the extra fields the engine adds (minutes) are dropped, ids kept. */
const asModule = (m: DraftModule): DModule => ({
  id: m.id, title: m.title, description: m.description, objectives: m.objectives,
  lessons: m.lessons.map(({ minutes: _m, ...l }) => ({ ...l })),
});

/**
 * Puts the accepted part of a drafted outline into the document. Replace swaps the whole outline; append adds the chosen modules after
 * the existing ones. New glossary terms are added once, and what the AI could not find in the documents becomes one note for the creator.
 */
export function applyProposal(doc: DiscoveryDoc, p: Proposal, choice: ApplyChoice): { doc: DiscoveryDoc; modules: number; lessons: number } {
  const picked = p.modules.filter(m => choice.moduleIds.includes(m.id)).map(asModule);
  const keep = choice.mode === 'append' ? doc.modules : [];
  const modules = [...keep, ...picked].slice(0, LIMITS.modules);
  let notes = doc.notes;
  const pickedTitles = new Set(picked.flatMap(m => m.lessons.map(l => l.title)));
  const qs = choice.addQuestions ? p.questions.filter(q => [...pickedTitles].some(t => q.startsWith(`${t}:`))) : [];
  if (qs.length) notes = [...notes, { id: newId('note'), title: 'Open questions from the outline draft', text: qs.map(q => `- ${q}`).join('\n') }];
  const known = new Set(doc.glossary.map(g => g.term.toLowerCase()));
  const glossary = choice.addGlossary ? [...doc.glossary, ...p.glossary.filter(g => !known.has(g.term.toLowerCase()))] : doc.glossary;
  const next: DiscoveryDoc = { ...doc, modules, notes, glossary: glossary.slice(0, LIMITS.glossary) };
  return { doc: next, modules: picked.length, lessons: picked.reduce((n, m) => n + m.lessons.length, 0) };
}

/** Minutes shown as "3 h 20 min". */
export const hours = (min: number) => (min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}` : `${min} min`);

/** A rough wait for the draft: reading what is not yet read (about 10 s per 14,000 characters), then about a minute per module. */
export function estimateWait(unreadChars: number, modules: number): number {
  return Math.max(2, Math.round((Math.ceil(unreadChars / 14000) * 10 + modules * 60 + 60) / 60));
}
