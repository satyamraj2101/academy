/**
 * What the course wizard tells the admin about each option and feature.
 * Kept as plain data so the wording can be checked in one place, and so the numbers
 * (modules, lessons, quiz length) match what the course writer actually produces.
 */

export interface FieldInfo {
  title: string;
  /** What the option is. */
  what: string;
  /** What it changes in the finished course. */
  effect?: string;
  example?: string;
  tip?: string;
}

export type FieldKey =
  | 'topic' | 'audience' | 'goal' | 'level' | 'modules' | 'duration' | 'tone' | 'model'
  | 'source' | 'videos' | 'priceUsd' | 'priceInr' | 'banner' | 'thumbnail' | 'quiz' | 'assignment';

export const FIELD_INFO: Record<FieldKey, FieldInfo> = {
  topic: {
    title: 'Topic',
    what: 'The subject of the course, in a few words.',
    effect: 'It becomes the basis of the course title and decides what every module covers.',
    example: 'Contract redlining fundamentals',
    tip: 'Name one subject. Two subjects in one course give thin coverage of both.',
  },
  audience: {
    title: 'Target audience',
    what: 'Who will take the course: their job and what they already know.',
    effect: 'Sets the vocabulary, the examples and how much background the lessons assume.',
    example: 'In-house legal counsel who are new to contract management tools',
    tip: 'Say what they already know. "Beginners" alone tells the writer very little.',
  },
  goal: {
    title: 'Primary goal',
    what: 'What a learner can do after finishing the course.',
    effect: 'Modules, quizzes and assignments are written to check this outcome.',
    example: 'Identify and negotiate the ten riskiest clauses in a vendor contract',
    tip: 'Start with an action verb such as identify, build, review or explain, so the result can be tested.',
  },
  level: {
    title: 'Level',
    what: 'Where the course starts: Beginner, Intermediate, Advanced or Expert.',
    effect: 'Changes the starting assumptions and how hard the quiz questions are.',
    tip: 'Match it to the audience. A beginner audience on an Advanced course will stall at lesson one.',
  },
  modules: {
    title: 'Number of modules',
    what: 'How many modules the course has, from 2 to 10.',
    effect: 'Each module gets 1 to 3 lessons, a short quiz of 3 to 5 questions and one graded assignment.',
    tip: 'Four to six modules suit most courses. More than eight is better split into two courses.',
  },
  duration: {
    title: 'Approximate duration',
    what: 'How long the course should take, in your own words.',
    effect: 'Shown on the course page and given to the writer as a guide to how deep each lesson goes.',
    example: '4 weeks',
  },
  tone: {
    title: 'Tone and style',
    what: 'The voice the lessons and video narration are written in.',
    effect: 'Changes word choice and how formal the examples are. It does not change what is covered.',
    tip: 'Practical and example-driven works well for work skills. Rigorous suits exam preparation.',
  },
  model: {
    title: 'Gemini model',
    what: 'The model that drafts the outline in the outline-first path.',
    effect: 'The full cloud build chooses its own models, so this setting does not apply to it.',
    tip: 'Leave the default unless a model is unavailable.',
  },
  source: {
    title: 'Start from',
    what: 'Where the course content comes from: the topic alone, a document you provide, or a transcript.',
    effect: 'With a document or transcript the lessons are written from your material instead of general knowledge. The topic becomes its focus.',
    tip: 'Accepted files: PDF, DOCX, PPTX, TXT, MD, SRT and VTT. You can paste the text instead of uploading.',
  },
  videos: {
    title: 'Plan a video for each lesson',
    what: 'Opens the video studio once the course is written. No video is made automatically.',
    effect: 'You answer a few questions about the course, review a written script for each lesson, comment on scenes, and approve it. Only then is the video rendered.',
    tip: 'A script takes about 4 minutes to write and a render 10 to 25 minutes. Each render uses roughly 60 cents of cloud compute.',
  },
  priceUsd: {
    title: 'Price in USD',
    what: 'What international learners pay. Zero makes the course free.',
    effect: 'Saved on the course. You can change it later in the course builder.',
  },
  priceInr: {
    title: 'Price in INR',
    what: 'What learners in India pay. Zero makes the course free.',
    effect: 'Saved on the course. You can change it later in the course builder.',
  },
  banner: {
    title: 'Banner image',
    what: 'The wide image at the top of the course page.',
    effect: 'Optional. Without it the course page uses a plain header.',
    tip: 'Paste an image address, or add it later in the course builder.',
  },
  thumbnail: {
    title: 'Thumbnail image',
    what: 'The small image on the course card in the catalogue.',
    effect: 'Optional. Without it the card shows a plain tile.',
    tip: 'Paste an image address, or add it later in the course builder.',
  },
  quiz: {
    title: 'Module quiz',
    what: 'A short multiple-choice quiz at the end of the module, with a 70 percent pass mark and 3 attempts.',
    effect: 'Learners reach it after the last lesson of the module. Turn it off to skip the quiz for this module.',
  },
  assignment: {
    title: 'Module assignment',
    what: 'One graded task for the module, submitted as text, a file or both.',
    effect: 'Submissions appear in the grading desk. Turn it off to skip the assignment for this module.',
  },
};

export type PathKey = 'outline' | 'cloud';

export interface PathInfo {
  key: PathKey;
  name: string;
  summary: string;
  time: string;
  youGet: string[];
  youDo: string;
  bestFor: string;
}

export const PATHS: Record<PathKey, PathInfo> = {
  outline: {
    key: 'outline',
    name: 'Outline first',
    summary: 'The AI proposes the modules and lesson titles. You edit them before anything is saved.',
    time: 'Under a minute',
    youGet: [
      'Modules with lesson titles and one-line summaries',
      'A quiz and an assignment for each module, which you can switch off',
      'A draft course with each lesson started as a summary',
    ],
    youDo: 'Fill each lesson in later with the AI studio, or write it yourself.',
    bestFor: 'You want to control the structure before any writing happens.',
  },
  cloud: {
    key: 'cloud',
    name: 'Full course in the cloud',
    summary: 'The AI writes every lesson, quiz and assignment, and a second model checks each lesson.',
    time: '10 to 30 minutes, in the background',
    youGet: [
      'Complete lessons with quizzes and assignments',
      'A draft course in your course list, ready to review',
      'Optionally, a video plan for each lesson once you answer the course questions',
    ],
    youDo: 'Review the draft. You can leave this page while it runs.',
    bestFor: 'You want a complete first draft, or you have a document or transcript to turn into a course.',
  },
};

export interface GuideItem { id: string; title: string; body: string; where: string }

/** Every feature of course creation, in the order an admin meets it. */
export const GUIDE: GuideItem[] = [
  { id: 'brief', title: 'The brief', body: 'Topic, audience and goal are the three answers the writer depends on most. A specific brief gives specific lessons. The strength meter shows what is missing.', where: 'This page' },
  { id: 'improver', title: 'Improve my brief', body: 'Suggests a clearer version of your brief and shows what it changed. Nothing is replaced until you click apply, and applying can be undone.', where: 'Under the goal box' },
  { id: 'paths', title: 'Two ways to build', body: 'Outline first is quick and lets you edit the structure. The full cloud build writes everything and takes longer. Both save a draft that learners cannot see.', where: 'Choose a way to build' },
  { id: 'sources', title: 'Your own material', body: 'The cloud build can write from a PDF, a Word or PowerPoint file, plain text, or a video transcript, so the course follows your content.', where: 'Full course in the cloud' },
  { id: 'quizzes', title: 'Quizzes and assignments', body: 'Each module has a short quiz and a graded assignment. In the outline you can switch either off per module. Quizzes are checked so every question has a correct answer among its options.', where: 'Outline review' },
  { id: 'edit', title: 'Editing the structure', body: 'Rename modules and lessons, remove what you do not need, and add a lesson to any module before the course is created.', where: 'Outline review' },
  { id: 'pricing', title: 'Pricing and images', body: 'Set the USD and INR price and the banner and thumbnail now, or leave them for the course builder. A price of zero makes the course free.', where: 'Outline review' },
  { id: 'videos', title: 'Lesson videos', body: 'Videos are planned, not generated automatically. You answer course questions, review each written script, comment on scenes, and approve it. The video is rendered only after you approve.', where: 'Video studio, in the course builder' },
  { id: 'feedback', title: 'Learner feedback', body: 'Learners can send feedback from the course viewer. It arrives in the feedback inbox, and one click turns it into comments on the script so the lesson can be rewritten.', where: 'Video studio, feedback tab' },
  { id: 'publish', title: 'Review and publish', body: 'Every new course is a draft. The publish checklist in the course builder lists what is still missing before learners can see it.', where: 'Course builder' },
  { id: 'recent', title: 'Recent builds', body: 'Cloud builds keep running if you close the page. Open one again from the list of recent builds to see its progress or open the finished course.', where: 'Under the brief' },
];

export interface CourseEstimate { modules: number; lessonsMin: number; lessonsMax: number; quizzes: number; assignments: number }

/** What the course writer produces for a number of modules: 1 to 3 lessons, one quiz and one assignment each. */
export function estimateCourse(numModules: number): CourseEstimate {
  const modules = Math.min(Math.max(Math.round(Number(numModules)) || 4, 2), 10);
  return { modules, lessonsMin: modules, lessonsMax: modules * 3, quizzes: modules, assignments: modules };
}

export interface BriefFields { topic: string; audience: string; goal: string }
export interface BriefStrength { score: number; label: 'Needs more detail' | 'Good' | 'Strong'; tips: string[] }

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const ACTION = /\b(identify|build|write|explain|apply|negotiate|use|create|review|draft|spot|compare|analy[sz]e|manage|run|set up|configure|evaluate|decide|prepare|design|resolve|measure|plan|track|automate|choose|summari[sz]e|present|handle|reduce|improve)\b/i;

/** How complete a brief is: four checks of 25 points each, with a tip for every one that fails. */
export function briefStrength(f: BriefFields): BriefStrength {
  const tips: string[] = [];
  let score = 0;
  if (words(f.topic) >= 2) score += 25; else tips.push('Name the subject in at least two words.');
  if (words(f.audience) >= 3) score += 25; else tips.push('Say who the course is for and what they already know.');
  if (words(f.goal) >= 8) score += 25; else tips.push('Describe the outcome in a full sentence of about eight words or more.');
  if (ACTION.test(f.goal)) score += 25; else tips.push('Say what learners can do afterwards, using a verb like identify, build or review.');
  return { score, tips, label: score >= 100 ? 'Strong' : score >= 50 ? 'Good' : 'Needs more detail' };
}

export const DRAFT_KEY = 'academy:course-wizard:draft';

export interface WizardDraft {
  topic: string; audience: string; goal: string; level: string; numModules: number; duration: string; tone: string;
  path: PathKey; source: 'topic' | 'document' | 'transcript'; withVideos: boolean;
}

export function loadDraft(storage: Pick<Storage, 'getItem'> | undefined = safeStorage()): Partial<WizardDraft> | null {
  try {
    const raw = storage?.getItem(DRAFT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    return d && typeof d === 'object' ? d : null;
  } catch { return null; }
}

export function saveDraft(d: WizardDraft, storage: Pick<Storage, 'setItem' | 'removeItem'> | undefined = safeStorage()) {
  try {
    const empty = !d.topic.trim() && !d.audience.trim() && !d.goal.trim();
    if (empty) storage?.removeItem(DRAFT_KEY); else storage?.setItem(DRAFT_KEY, JSON.stringify(d));
  } catch { /* storage may be full or blocked; the draft is a convenience */ }
}

export function clearDraft(storage: Pick<Storage, 'removeItem'> | undefined = safeStorage()) {
  try { storage?.removeItem(DRAFT_KEY); } catch { /* ignore */ }
}

function safeStorage(): Storage | undefined {
  try { return typeof localStorage === 'undefined' ? undefined : localStorage; } catch { return undefined; }
}
