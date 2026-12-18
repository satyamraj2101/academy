// ST10: course templates, so a new course starts from a working structure. A template is a discovery document with the course-specific detail taken out:
// module and lesson titles and what each module is for, the house rules (must cover, must avoid), the level, tone and length, and the glossary.
// The built-in ones below are starting points; people save their own from a plan that worked. Pure functions; plan-templates.ts stores them.

import { cleanDoc, emptyDoc, newLesson, newModule, type DiscoveryDoc, type DModule } from './_discovery';

export interface PlanTemplate { id: string; name: string; description: string; builtIn: boolean; doc: DiscoveryDoc; createdBy?: string | null; createdAt?: string | null }

/** The skeleton of a plan: everything a new course on another topic can reuse, and nothing that only fits this one course. */
export function skeletonOf(doc: DiscoveryDoc): DiscoveryDoc {
  const d = cleanDoc(doc).doc;
  const out = emptyDoc();
  out.brief = { ...out.brief, level: d.brief.level, tone: d.brief.tone, duration: d.brief.duration, audience: d.brief.audience };
  out.requirements = { must: [...d.requirements.must], avoid: [...d.requirements.avoid], examples: [], facts: [] };
  out.glossary = d.glossary.map(g => ({ ...g }));
  out.modules = d.modules.map(m => ({
    ...newModule(m.title), description: m.description, objectives: [...m.objectives], ...(typeof m.wantQuiz === 'boolean' ? { wantQuiz: m.wantQuiz } : {}),
    lessons: m.lessons.map(l => ({ ...newLesson(l.title), ...(typeof l.wantVideo === 'boolean' ? { wantVideo: l.wantVideo } : {}), ...(typeof l.wantAssignment === 'boolean' ? { wantAssignment: l.wantAssignment } : {}) })),
  }));
  if (d.custom) out.custom = { ...d.custom };
  return out;
}

/** A new plan from a template: fresh ids everywhere, so two courses started from one template never share a module or lesson id, and the topic set. */
export function startFrom(t: Pick<PlanTemplate, 'doc'>, topic: string): DiscoveryDoc {
  const d = skeletonOf(t.doc);
  d.brief.topic = topic.replace(/\s+/g, ' ').trim().slice(0, 200);
  return d;
}

export const templateSummary = (t: PlanTemplate) => ({
  id: t.id, name: t.name, description: t.description, builtIn: t.builtIn, createdBy: t.createdBy ?? null, createdAt: t.createdAt ?? null,
  modules: t.doc.modules.length, lessons: t.doc.modules.reduce((n, m) => n + m.lessons.length, 0), outline: t.doc.modules.map(m => m.title),
});

const mod = (title: string, description: string, lessons: string[], extra: Partial<DModule> = {}): DModule => ({ ...newModule(title), description, lessons: lessons.map(t => newLesson(t)), ...extra });

function built(id: string, name: string, description: string, fill: (d: DiscoveryDoc) => void): PlanTemplate {
  const doc = emptyDoc(); fill(doc);
  return { id, name, description, builtIn: true, doc };
}

/**
 * Built-in templates. Their ids start with "builtin-", which a saved template's id never does. Made on first use, not when the file loads: the items get random ids, and a Worker
 * may not generate random values while its code is loading (the deploy is refused).
 */
let cache: PlanTemplate[] | null = null;
export const builtIn = (): PlanTemplate[] => (cache ??= [
  built('builtin-vendor-tool', 'Vendor tool walkthrough', 'Teaches one CLM tool (DocuSign CLM, Icertis and the like) from first login to daily work and admin.', d => {
    d.brief.level = 'Beginner'; d.brief.tone = 'Practical and calm, showing the real screens';
    d.requirements.must = ['Every screen shown matches the current version of the tool', 'Each task is shown start to finish on a real example contract'];
    d.requirements.avoid = ['Features the learner\'s licence may not include, unless marked as such'];
    d.modules = [
      mod('Why this tool', 'What the tool is for and where it sits in the contract process.', ['What the tool does for a legal team', 'A tour of the main screens']),
      mod('Getting set up', 'From the first login to a working setup.', ['Signing in and your profile', 'Templates and clause libraries', 'Roles and permissions']),
      mod('Daily work', 'The tasks a user does every week.', ['Creating a contract from a template', 'Sending for review and approval', 'Sending for signature', 'Finding and reporting on contracts']),
      mod('Admin and troubleshooting', 'What admins change, and how to fix common problems.', ['Workflows and approvals', 'Common problems and fixes'], { wantQuiz: true }),
    ];
  }),
  built('builtin-clm-concept', 'CLM concept course', 'Teaches one idea in contract management (a clause type, a stage of the lifecycle) with the law kept general and the practice concrete.', d => {
    d.brief.level = 'Intermediate'; d.brief.tone = 'Clear and practical, for in-house teams';
    d.requirements.must = ['Each lesson ends with what to do differently on Monday', 'Examples use realistic but invented contracts'];
    d.requirements.avoid = ['Legal advice for a specific country unless the country is named', 'Real case names unless a person has checked them'];
    d.modules = [
      mod('The basics', 'What the idea is and why it matters.', ['What it is, in plain words', 'Where it shows up in a contract', 'Why it goes wrong']),
      mod('In practice', 'How teams handle it day to day.', ['Reading it in a draft', 'Negotiating it', 'Common mistakes']),
      mod('Putting it together', 'Practice on a full example.', ['A worked example', 'Mini project'], { wantQuiz: true }),
    ];
    d.modules[2].lessons[1].wantAssignment = true;
  }),
  built('builtin-refresher', 'Short refresher', 'A short course of four lessons that brings people up to date on one change.', d => {
    d.brief.level = 'Intermediate'; d.brief.duration = 'About 30 minutes'; d.brief.tone = 'Brief and direct';
    d.modules = [mod('What changed', 'The change and what it means for the learner.', ['What changed and why', 'What you do differently now', 'Questions people ask', 'Check yourself'], { wantQuiz: true })];
  }),
]);

export const MAX_SAVED = 100;
