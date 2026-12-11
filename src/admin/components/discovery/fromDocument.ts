// The outline of a document that numbers its own units and lessons, read in the browser: no AI, no waiting, nothing invented.
import { documentOutline, planFromOutline } from '../../../../oracle-runner/src/discovery/structure.mjs';
import { cleanOptions, newLesson, newModule, type Proposal } from './discoveryApi';

export function proposalFromDocuments(resources: { id: string; name: string; text: string }[]): Proposal | null {
  const outline: any = documentOutline(resources);
  if (!outline?.exact) return null;
  const glossary: Proposal['glossary'] = [];
  const options = cleanOptions({ mode: 'replace' });
  const modules = (planFromOutline(outline).modules as any[]).map(m => ({
    ...newModule(m.title), description: m.description, objectives: m.objectives,
    lessons: m.lessons.map((l: any) => {
      const f = l.doc;
      for (const t of f.terms) if (!glossary.some(g => g.term.toLowerCase() === t.term.toLowerCase())) glossary.push(t);
      return {
        ...newLesson(l.title), summary: f.summary, objectives: f.objectives, keyPoints: f.keyPoints, example: f.example, mistake: f.mistake, include: f.include,
        notes: f.quiz ? `Quiz in the document: ${f.quiz}` : '', resourceIds: l.sources.map((s: any) => s.resource), minutes: options.lessonMinutes,
        ...(/^(mini project|capstone)/i.test(l.title) ? { wantAssignment: true } : {}),
      };
    }),
  }));
  const lessons = modules.flatMap(m => m.lessons);
  return {
    title: '', modules, glossary: glossary.slice(0, 100), questions: [], unusedResources: [], coverage: [],
    weak: lessons.filter(l => !l.summary || !l.objectives.length || l.keyPoints.length < 2 || !l.example).map(l => l.title),
    shape: { modules: modules.length, lessonsPerModule: Math.ceil(lessons.length / modules.length), lessons: lessons.length, minutes: lessons.length * options.lessonMinutes },
    options, stats: { aiCalls: 0, plannedLessons: lessons.length, repaired: 0, addedForCoverage: 0 },
    resources: resources.map(r => ({ id: r.id, name: r.name, analysed: true, summary: '' })),
  };
}
