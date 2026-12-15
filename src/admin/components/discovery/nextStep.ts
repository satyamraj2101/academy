import { lessonsOf, type DiscoveryDoc, type Readiness, type ResourceMeta } from './discoveryApi';

export type TabKey = 'overview' | 'outline' | 'notes' | 'resources' | 'agent' | 'export' | 'changes' | 'board' | 'memory' | 'failures' | 'finish';
export interface NextStep { tab: TabKey; title: string; why: string }

/** The one thing to do next, from where the discovery stands. Plain rules, so the creator is never left wondering. */
export function nextStep(doc: DiscoveryDoc, resources: ResourceMeta[], ready: Readiness, busy: boolean, course?: { percent: number; drift: number; extra: number; planned: number } | null): NextStep {
  const b = doc.brief, lessons = lessonsOf(doc).length;
  if (busy) return { tab: 'outline', title: 'The outline is being drafted', why: 'It reads every document in full, so it takes several minutes. You can leave this page.' };
  if (course) {
    const off = course.drift + course.extra + course.planned;
    if (off > 0) return { tab: 'finish', title: 'Bring the plan and the course in line', why: `${course.drift} difference${course.drift === 1 ? '' : 's'}, ${course.planned} planned lesson${course.planned === 1 ? '' : 's'} not in the course yet and ${course.extra} item${course.extra === 1 ? '' : 's'} only in the course. Choose which side is right.` };
    if (course.percent < 100) return { tab: 'finish', title: `${course.percent}% of the lessons are complete`, why: 'The plan and the course match. Open the course to write, review and add a video to the rest.' };
    return { tab: 'finish', title: 'The course is complete', why: 'Every lesson is written, reviewed and has what the plan expects. Publish it from the course.' };
  }
  if (!b.topic.trim() && !resources.length) return { tab: 'overview', title: 'Describe the course', why: 'Fill in the brief, or upload a Markdown or Word file that describes it and let the AI fill the form.' };
  if (!resources.length) return { tab: 'resources', title: 'Add your documents', why: 'The lessons are built from them. Without any, the outline is general. Add API docs, policies, slides or transcripts.' };
  if (!b.audience.trim() || b.goal.trim().split(/\s+/).length < 6) return { tab: 'overview', title: 'Finish the brief', why: 'The audience and the goal decide how every lesson is pitched. Say who it is for and what they can do after.' };
  if (!doc.modules.length) return { tab: 'outline', title: 'Draft the outline', why: 'Say how many modules and how long each lesson is. The AI reads every document and designs the outline.' };
  const thin = ready.lessons.filter(l => l.score < 100);
  if (thin.length) return { tab: 'outline', title: `Complete ${thin.length} of ${lessons} lessons`, why: `${thin[0].title} still needs ${thin[0].missing.join(', ')}. Work through them, or ask the agent to check alignment.` };
  if (!ready.ready) return { tab: 'finish', title: 'Fix what blocks the course', why: ready.blocking[0] || 'Open the last tab to see what is missing.' };
  if (!doc.notes.length && !doc.glossary.length) return { tab: 'agent', title: 'Check that it all lines up', why: 'The agent looks for gaps, wrong order and undefined terms before you create the course.' };
  return { tab: 'finish', title: 'Create the course', why: 'Everything the video engine needs is here. Creating the course also answers the video studio\'s questions.' };
}
