// The rules behind "Your path", as plain data. Read this file to see why a student is shown the courses they are shown, and edit it
// to change them: nothing here calls a model, and the engine in _pathRules.ts only adds the numbers up.
//
// How a path is made:
//   1. Each live course is tagged with topics by looking for the words in TOPIC_WORDS in its title, category and subtitle.
//   2. Each answer gives points to topics: the role (ROLE_WEIGHTS), the goal (GOAL_WEIGHTS).
//   3. Experience and the optional five-question check decide how hard a first course may be (LEVEL_FIT).
//   4. A course scores the points of its topics plus the level fit, plus a small bonus for a free first course for a beginner.
//   5. Courses are sorted by score (ties: easier first, then cheaper, then title); a course always comes after its own prerequisites.
// The lessons inside each course are never reordered (the 423 rule): the path only orders whole courses.
//
// Change anything that moves a student's order and you must raise PATH_VERSION, so the saved one-line reasons are written again.

export const PATH_VERSION = 1;

export type RoleId = 'contracts' | 'legal' | 'procurement' | 'admin' | 'consultant' | 'newcomer';
export type GoalId = 'basics' | 'run' | 'workflows' | 'certified' | 'rollouts';
export type ExperienceId = 'new' | 'some' | 'experienced';
export type TopicId = 'basics' | 'administration' | 'workflow' | 'implementation' | 'consulting' | 'contracts';
export type LevelId = 'Beginner' | 'Intermediate' | 'Advanced' | 'Expert';

export interface Choice<T extends string> { id: T; label: string; /** Used in the one-line reason: "because you ..." */ because: string }

export const ROLES: Choice<RoleId>[] = [
  { id: 'contracts', label: 'I manage or review contracts', because: 'you manage contracts day to day' },
  { id: 'legal', label: 'I work in a legal team', because: 'you work in a legal team' },
  { id: 'procurement', label: 'I work in procurement or sales operations', because: 'you buy or sell under contract' },
  { id: 'admin', label: 'I run or administer a CLM platform', because: 'you run a CLM platform' },
  { id: 'consultant', label: 'I am a consultant or engineer', because: 'you build or advise on CLM projects' },
  { id: 'newcomer', label: 'I am new to this field', because: 'you are new to contracts and CLM' },
];

export const GOALS: Choice<GoalId>[] = [
  { id: 'basics', label: 'Understand how CLM works', because: 'you want to understand how CLM works' },
  { id: 'run', label: 'Run a platform well', because: 'you want to run a platform well' },
  { id: 'workflows', label: 'Design workflows and automation', because: 'you want to design workflows' },
  { id: 'certified', label: 'Get certified', because: 'you want a certificate' },
  { id: 'rollouts', label: 'Lead CLM projects', because: 'you want to lead CLM projects' },
];

export const EXPERIENCES: Choice<ExperienceId>[] = [
  { id: 'new', label: 'New to CLM', because: 'you are starting out' },
  { id: 'some', label: 'Some experience', because: 'you already know some CLM' },
  { id: 'experienced', label: 'Experienced', because: 'you already know CLM well' },
];

/** The words that tag a course with a topic. Matched against the course title, subtitle and category, lower case. */
export const TOPIC_WORDS: Record<TopicId, string[]> = {
  basics: ['fundamental', 'introduction', 'intro', 'basics', 'getting started', 'essentials', 'foundation'],
  administration: ['admin', 'platform', 'configuration', 'governance', 'security'],
  workflow: ['workflow', 'automation', 'approval', 'integration', 'architect'],
  implementation: ['implementation', 'rollout', 'migration', 'go-live', 'deploy'],
  consulting: ['consulting', 'consultant', 'enterprise', 'advisory', 'strategy', 'mastery'],
  contracts: ['contract', 'clause', 'negotiation', 'legal', 'compliance', 'renewal', 'procurement'],
};

type Weights = Partial<Record<TopicId, number>>;

/** Points each answer gives to each topic. Bigger means "show these courses sooner". */
export const ROLE_WEIGHTS: Record<RoleId, Weights> = {
  contracts: { contracts: 3, basics: 2, workflow: 1 },
  legal: { contracts: 3, basics: 2 },
  procurement: { contracts: 2, basics: 2, workflow: 1 },
  admin: { administration: 3, workflow: 2, basics: 1 },
  consultant: { consulting: 3, implementation: 3, workflow: 2 },
  newcomer: { basics: 4, contracts: 1 },
};

export const GOAL_WEIGHTS: Record<GoalId, Weights> = {
  basics: { basics: 4, contracts: 1 },
  run: { administration: 3, workflow: 1 },
  workflows: { workflow: 4, administration: 1 },
  certified: { workflow: 2, implementation: 2, administration: 1 },
  rollouts: { implementation: 3, consulting: 3, administration: 1 },
};

/**
 * How well a course level fits a student: 0 is a good fit, negative is too easy or too hard.
 * The row is the student's level, from experience and the check: 0 beginner, 1 intermediate, 2 advanced.
 */
export const LEVEL_FIT: Record<number, Record<LevelId, number>> = {
  0: { Beginner: 3, Intermediate: 0, Advanced: -3, Expert: -6 },
  1: { Beginner: 0, Intermediate: 3, Advanced: 1, Expert: -3 },
  2: { Beginner: -2, Intermediate: 1, Advanced: 3, Expert: 2 },
};

/** A free course is a good first step for someone starting out. */
export const FREE_FIRST_BONUS = 3;

/** How many courses the path lists, finished ones included. */
export const PATH_LENGTH = 6;

export interface DiagnosticQuestion { id: string; topic: TopicId; text: string; options: string[]; /** index of the right option */ answer: number }

/** Five questions, each tests one thing. The result only nudges the level (see levelFrom); it never blocks a course. */
export const DIAGNOSTIC: DiagnosticQuestion[] = [
  { id: 'd1', topic: 'basics', text: 'What does CLM stand for?', options: ['Contract lifecycle management', 'Customer loyalty management', 'Central legal monitoring', 'Compliance and liability matrix'], answer: 0 },
  { id: 'd2', topic: 'contracts', text: 'Which of these is a normal stage in a contract’s life?', options: ['Renewal', 'Rendering', 'Rebooting', 'Reselling'], answer: 0 },
  { id: 'd3', topic: 'workflow', text: 'What does an approval workflow in a CLM platform mainly decide?', options: ['Who must sign off, and in what order', 'What colour the contract is', 'Which printer is used', 'How long the file name is'], answer: 0 },
  { id: 'd4', topic: 'contracts', text: 'What is a clause library for?', options: ['Keeping approved wording ready to reuse', 'Storing signed contracts only', 'Counting words in a contract', 'Translating contracts'], answer: 0 },
  { id: 'd5', topic: 'implementation', text: 'In a CLM rollout, which usually happens before go-live?', options: ['Testing with real users and moving existing contracts in', 'Cancelling every open contract', 'Deleting the old system on day one', 'Training only after launch'], answer: 0 },
];

/** Questions right out of five, to a level (0 beginner, 1 intermediate, 2 advanced). Skipping the check leaves experience alone. */
export const DIAGNOSTIC_LEVEL_AT = { intermediate: 3, advanced: 5 };

/** Experience alone, when the check was skipped. */
export const EXPERIENCE_LEVEL: Record<ExperienceId, number> = { new: 0, some: 1, experienced: 2 };
