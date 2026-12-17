// Course discovery: the document a creator builds BEFORE a course exists (brief, requirements, outline, notes, glossary, resources),
// how it is checked, turned into files and read back from files, and turned into the text the video engine receives.
// Pure functions only (no network, no database) so every rule is unit-tested; discovery.ts, discovery-resources.ts and
// discovery-agent.ts apply them and the screens show them.

export const SCHEMA = 1;

// modules has no cap (Infinity): a course has as many modules as its plan needs; the lesson total still bounds the plan's size.
export const LIMITS = {
  title: 200, line: 600, text: 20_000, list: 60,
  modules: Number.POSITIVE_INFINITY, lessonsPerModule: 40, lessons: 300, notes: 50, glossary: 1000,
  resources: 30, resourceText: 300_000, resourceFile: 15 * 1024 * 1024, resourceTotal: 600_000,
} as const;

export const LEVELS = ['Beginner', 'Intermediate', 'Advanced', 'Expert'] as const;

// ---------------------------------------------------------------- the document
export interface DLesson {
  id: string; lessonId?: string;               // lessonId: the real lesson, once the course has been created
  title: string; summary: string; objectives: string[]; keyPoints: string[];
  mistake: string; example: string; include: string; notes: string; resourceIds: string[];
  wantVideo?: boolean; wantAssignment?: boolean;   // what the plan expects this lesson to have (video: yes unless false, assignment: only if true)
  /** A lesson whose video may run past the normal 4 to 6 minutes (Q11): the target, why, and the admin who approved it. Without approvedBy it is only a request. */
  longer?: DLonger;
}
/** Q11: videos normally run 4 to 6 minutes; a lesson runs longer only with a reason and an admin's approval. */
export const NORMAL_MINUTES = { min: 4, max: 6 } as const;
export const LONGER_MINUTES = { min: 7, max: 15 } as const;
export interface DLonger { minutes: number; reason: string; approvedBy?: string; approvedAt?: string }
/** The cleaned longer mark, or undefined when it is missing. A mark without a reason is kept (so it survives an autosave while being typed) but is never approved. */
export function cleanLonger(v: any): DLonger | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const minutes = Math.round(Number(v.minutes));
  const reason = typeof v.reason === 'string' ? v.reason.replace(/\s+/g, ' ').trim().slice(0, 400) : '';
  if (!Number.isFinite(minutes)) return undefined;
  const out: DLonger = { minutes: Math.max(LONGER_MINUTES.min, Math.min(LONGER_MINUTES.max, minutes)), reason };
  if (typeof v.approvedBy === 'string' && v.approvedBy.trim()) { out.approvedBy = v.approvedBy.trim().slice(0, 200); if (typeof v.approvedAt === 'string') out.approvedAt = v.approvedAt.slice(0, 40); }
  return out;
}
/** True when the lesson has a longer mark that an admin approved. */
export const longerApproved = (l: Pick<DLesson, 'longer'>) => !!l.longer?.approvedBy;
/**
 * Who approved each longer mark is decided here, never by what a client sent: an unchanged mark keeps its approval; a new or changed mark is
 * approved by `actor` (the admin who saved it, or who approved the proposal that brought it), or stays a request when actor is null.
 */
export function stampLonger(before: DiscoveryDoc | null, next: DiscoveryDoc, actor: string | null, now: string): DiscoveryDoc {
  const old = new Map<string, DLonger | undefined>();
  if (before) for (const m of before.modules) for (const l of m.lessons) old.set(l.id, l.longer);
  for (const m of next.modules) for (const l of m.lessons) {
    if (!l.longer) continue;
    const was = old.get(l.id);
    const same = !!was && was.minutes === l.longer.minutes && was.reason === l.longer.reason;
    if (same && was!.approvedBy && l.longer.reason) { l.longer = { ...l.longer, approvedBy: was!.approvedBy, approvedAt: was!.approvedAt }; continue; }
    const { approvedBy: _a, approvedAt: _b, ...rest } = l.longer;
    l.longer = actor && rest.reason ? { ...rest, approvedBy: actor, approvedAt: now } : rest;
  }
  return next;
}
export interface DModule { id: string; moduleId?: string; title: string; description: string; objectives: string[]; lessons: DLesson[]; wantQuiz?: boolean }
export interface DNote { id: string; title: string; text: string }
export interface DTerm { term: string; definition: string }
export interface DBrief { topic: string; audience: string; level: string; goal: string; duration: string; tone: string }
export interface DRequirements { must: string[]; avoid: string[]; examples: string[]; facts: string[] }
/** The course's example world, edited as fields (read from "Real examples" when empty): companies, recurring people, the asking character (Lily by default), running examples, a blocklist. */
/** The looks the asking character can have (the same names as oracle-runner/src/stage/lily.mjs; a test keeps them equal). */
export const ASKER_LOOKS = ['lily', 'priya', 'ananya', 'omar', 'mei', 'sam'] as const;
export interface DWorld {
  companies: { name: string; about: string }[]; people: { name: string; role: string; appears: string }[];
  asker: { name: string; role: string; how: string; look: string } | null; running: { fromModule: number; toModule: number; text: string }[]; blocklist: string[];
  /** The course rules as switches (F5): a rule set here decides; a rule left out is read from the plan's "Must avoid" lines and tone. */
  rules?: Partial<Record<RuleKey, boolean>>;
}
/** The course rules the video engine enforces (the same keys as oracle-runner/src/stage/course-rules.mjs RULE_SWITCHES; a test keeps them equal). */
export const RULE_SWITCHES = [
  ['noExclamation', 'No exclamation marks'], ['noMarketing', 'No marketing language'], ['noProductClaims', 'No product or vendor names, rankings or claims'],
  ['noCountryLegal', 'No legal advice for one country'], ['noRealPrices', 'No real prices'], ['noRealDates', 'No real dates'],
  ['noRealCompanies', 'Only the example companies, no real ones'], ['noRealWording', 'No real contract wording'], ['termOrder', 'Use a term only after the lesson that teaches it'],
  ['unbuiltFeatures', 'Never describe platform features that are not built'],
] as const;
export type RuleKey = typeof RULE_SWITCHES[number][0];
const RULE_KEYS = new Set<string>(RULE_SWITCHES.map(r => r[0]));
const lines = (v: unknown) => (Array.isArray(v) ? v : []).map(x => String(x));
/** What the plan's words suggest for each rule, before anyone sets a switch (the same guess as the engine's guessSwitches). */
export function guessRules(doc: Pick<DiscoveryDoc, 'brief' | 'requirements' | 'world'>): Record<RuleKey, boolean> {
  const avoidText = lines(doc.requirements?.avoid).join('\n'), tone = String(doc.brief?.tone || '');
  const has = (re: RegExp) => re.test(avoidText) || tone.split(/[.\n]/).some(sn => re.test(sn) && /\b(no|never|avoid|don'?t|do not|without)\b/i.test(sn));
  const examples = lines(doc.requirements?.examples).join('\n');
  return {
    noExclamation: has(/exclamation/i), noMarketing: has(/marketing|promotional|hype/i),
    noProductClaims: has(/\b(vendor|product)s?\b|ranking/i) && has(/\b(naming|ranking|claims?)\b/i),
    noCountryLegal: has(/legal advice for a specific country|specific country/i), noRealPrices: has(/real prices?/i), noRealDates: has(/real dates?/i),
    noRealCompanies: has(/real compan/i) || (doc.world?.companies?.length || 0) > 0 || /made-up compan|fictional compan/i.test(examples),
    noRealWording: has(/real contract wording|copy(?:ing)? text/i),
    termOrder: has(/before the lesson that teaches|using a term before/i) || /teach each term before/i.test(`${tone}\n${avoidText}`),
    unbuiltFeatures: has(/platform features? that are not built/i),
  };
}
export function cleanRules(v: unknown): Partial<Record<RuleKey, boolean>> | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const out = Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([k, x]) => RULE_KEYS.has(k) && typeof x === 'boolean')) as Partial<Record<RuleKey, boolean>>;
  return Object.keys(out).length ? out : undefined;
}
export interface DiscoveryDoc {
  schema: number; brief: DBrief; requirements: DRequirements; modules: DModule[]; notes: DNote[]; glossary: DTerm[];
  world?: DWorld;
  /** D11: the values of the permanent sections admins added to the discovery template, by the section's key. */
  custom?: Record<string, string>;
}
/** A permanent template section's key (D11): lower case, starts with a letter. */
export const CUSTOM_KEY = /^[a-z][a-z0-9_]{0,39}$/;
export const MAX_CUSTOM = 20;

export interface DResource {
  id: string; kind: 'file' | 'link' | 'text'; name: string; url: string; mime: string; size: number;
  text: string; note: string; extracted?: 'ok' | 'none' | 'failed' | '';
}

export const newId = (prefix: string) => {
  const rnd = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().replace(/-/g, '').slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${rnd}`;
};

export const emptyDoc = (): DiscoveryDoc => ({
  schema: SCHEMA,
  brief: { topic: '', audience: '', level: 'Beginner', goal: '', duration: '', tone: '' },
  requirements: { must: [], avoid: [], examples: [], facts: [] },
  modules: [], notes: [], glossary: [],
});

export const newLesson = (title = 'New lesson'): DLesson => ({ id: newId('les'), title, summary: '', objectives: [], keyPoints: [], mistake: '', example: '', include: '', notes: '', resourceIds: [] });
export const newModule = (title = 'New module'): DModule => ({ id: newId('mod'), title, description: '', objectives: [], lessons: [newLesson()] });

// ---------------------------------------------------------------- cleaning
// eslint-disable-next-line no-control-regex
const CTRL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(CTRL, '').trim().slice(0, max) : '');
const oneLine = (v: unknown, max: number) => str(v, max).replace(/\s*\n\s*/g, ' ');
const list = (v: unknown, max: number = LIMITS.line) => (Array.isArray(v) ? v : [])
  .map(x => oneLine(x, max)).filter(Boolean).slice(0, LIMITS.list);
const ID = /^[\w-]{1,80}$/;

function uniqueId(raw: unknown, prefix: string, seen: Set<string>): string {
  let id = typeof raw === 'string' && ID.test(raw) && !seen.has(raw) ? raw : '';
  while (!id || seen.has(id)) id = newId(prefix);
  seen.add(id);
  return id;
}

export interface CleanResult { doc: DiscoveryDoc; problems: string[] }

/** The cut lengths of the brief and of a lesson's long texts, so a cut can be reported instead of happening silently. */
const BRIEF_MAX = [['audience', 'audience', LIMITS.line * 2], ['goal', 'goal', 1500], ['duration', 'duration', 300], ['tone', 'tone', 600]] as const;
const LESSON_MAX = [['summary', 1500], ['mistake', 1500], ['example', 3000], ['include', 1500], ['notes', 5000]] as const;
/** True when cleaning would cut this text (control characters and outer spaces do not count). */
const cutBy = (v: unknown, max: number) => typeof v === 'string' && v.replace(/\r\n?/g, '\n').replace(CTRL, '').trim().length > max;

/** Makes any input a valid document: unknown fields dropped, text trimmed and cut to its limit, ids unique, limits kept. Never throws. */
export function cleanDoc(raw: unknown): CleanResult {
  const problems: string[] = [];
  const r = (raw && typeof raw === 'object' ? raw : {}) as any;
  const doc = emptyDoc();
  const b = r.brief || {};
  doc.brief = { topic: oneLine(b.topic, LIMITS.title), audience: oneLine(b.audience, LIMITS.line * 2), level: oneLine(b.level, 40) || 'Beginner', goal: str(b.goal, 1500), duration: oneLine(b.duration, 300), tone: oneLine(b.tone, 600) };
  for (const [k, label, max] of BRIEF_MAX) if (cutBy(b[k], max)) problems.push(`The brief's ${label} was cut to ${max} characters.`);
  const q = r.requirements || {};
  doc.requirements = { must: list(q.must), avoid: list(q.avoid), examples: list(q.examples), facts: list(q.facts, 1500) };

  const seen = new Set<string>();
  let lessonCount = 0;
  const mods = Array.isArray(r.modules) ? r.modules : [];
  if (mods.length > LIMITS.modules) problems.push(`Only the first ${LIMITS.modules} modules are kept.`);
  const cutFields: string[] = [];
  for (const [mi, m] of mods.slice(0, LIMITS.modules).entries()) {
    const lessons: DLesson[] = [];
    const ls = Array.isArray(m?.lessons) ? m.lessons : [];
    // A module whose lessons no longer fit is left out whole, not kept as an empty module.
    if (lessonCount >= LIMITS.lessons && ls.length) { problems.push(`A course holds at most ${LIMITS.lessons} lessons, so ${mods.length - mi} modules from "${oneLine(m?.title, 60)}" on were left out.`); break; }
    if (ls.length > LIMITS.lessonsPerModule) problems.push(`Module "${oneLine(m?.title, 60)}" keeps its first ${LIMITS.lessonsPerModule} lessons.`);
    for (const l of ls.slice(0, LIMITS.lessonsPerModule)) {
      if (lessonCount >= LIMITS.lessons) { problems.push(`A course holds at most ${LIMITS.lessons} lessons; the rest of module "${oneLine(m?.title, 60)}" was dropped.`); break; }
      lessonCount++;
      for (const [k, max] of LESSON_MAX) if (cutBy(l?.[k], max)) cutFields.push(`"${oneLine(l?.title, 60)}" (${k})`);
      lessons.push({
        id: uniqueId(l?.id, 'les', seen),
        ...(typeof l?.lessonId === 'string' && ID.test(l.lessonId) ? { lessonId: l.lessonId } : {}),
        title: oneLine(l?.title, LIMITS.title) || 'Untitled lesson',
        summary: str(l?.summary, 1500), objectives: list(l?.objectives), keyPoints: list(l?.keyPoints),
        mistake: str(l?.mistake, 1500), example: str(l?.example, 3000), include: str(l?.include, 1500), notes: str(l?.notes, 5000),
        resourceIds: (Array.isArray(l?.resourceIds) ? l.resourceIds : []).filter((x: unknown) => typeof x === 'string' && ID.test(x)).slice(0, 10),
        ...(typeof l?.wantVideo === 'boolean' ? { wantVideo: l.wantVideo } : {}),
        ...(typeof l?.wantAssignment === 'boolean' ? { wantAssignment: l.wantAssignment } : {}),
        ...(cleanLonger(l?.longer) ? { longer: cleanLonger(l?.longer) } : {}),
      });
    }
    doc.modules.push({
      id: uniqueId(m?.id, 'mod', seen),
      ...(typeof m?.moduleId === 'string' && ID.test(m.moduleId) ? { moduleId: m.moduleId } : {}),
      title: oneLine(m?.title, LIMITS.title) || 'Untitled module', description: str(m?.description, 1500), objectives: list(m?.objectives), lessons,
      ...(typeof m?.wantQuiz === 'boolean' ? { wantQuiz: m.wantQuiz } : {}),
    });
  }
  if (cutFields.length) problems.push(`${cutFields.length} lesson ${cutFields.length === 1 ? 'text was' : 'texts were'} cut to the length limit: ${cutFields.slice(0, 5).join(', ')}${cutFields.length > 5 ? ' and more' : ''}.`);
  const notes = Array.isArray(r.notes) ? r.notes : [];
  if (notes.length > LIMITS.notes) problems.push(`Only the first ${LIMITS.notes} notes are kept.`);
  for (const n of notes.slice(0, LIMITS.notes)) {
    const title = oneLine(n?.title, LIMITS.title), text = str(n?.text, LIMITS.text);
    if (title || text) doc.notes.push({ id: uniqueId(n?.id, 'note', seen), title: title || 'Note', text });
  }
  const termSeen = new Set<string>();
  const terms = Array.isArray(r.glossary) ? r.glossary : [];
  if (terms.length > LIMITS.glossary) problems.push(`Only the first ${LIMITS.glossary} glossary terms are kept; ${terms.length - LIMITS.glossary} were dropped.`);
  for (const g of terms.slice(0, LIMITS.glossary)) {
    const term = oneLine(g?.term, 80), definition = str(g?.definition, 600);
    if (!term || !definition || termSeen.has(term.toLowerCase())) continue;
    termSeen.add(term.toLowerCase()); doc.glossary.push({ term, definition });
  }
  if (r.world && typeof r.world === 'object') {
    const w = r.world, arr = (v: unknown, n: number) => (Array.isArray(v) ? v : []).slice(0, n);
    const world: DWorld = {
      companies: arr(w.companies, 30).map((c: any) => ({ name: oneLine(c?.name, 80), about: oneLine(c?.about, 160) })).filter(c => c.name),
      people: arr(w.people, 30).map((p: any) => ({ name: oneLine(p?.name, 80), role: oneLine(p?.role, 80), appears: oneLine(p?.appears, 200) })).filter(p => p.name),
      asker: w.asker && oneLine(w.asker.name, 40) ? { name: oneLine(w.asker.name, 40), role: oneLine(w.asker.role, 80), how: oneLine(w.asker.how, 200), look: (ASKER_LOOKS as readonly string[]).includes(w.asker.look) ? w.asker.look : 'lily' } : null,
      running: arr(w.running, 12).map((x: any) => ({ fromModule: Math.max(1, Math.min(LIMITS.modules, Math.round(Number(x?.fromModule)) || 1)), toModule: Math.max(1, Math.min(LIMITS.modules, Math.round(Number(x?.toModule)) || 1)), text: oneLine(x?.text, 200) })).filter(x => x.text && x.toModule >= x.fromModule),
      blocklist: arr(w.blocklist, 60).map((x: unknown) => oneLine(x, 60)).filter(Boolean),
      ...(cleanRules(w.rules) ? { rules: cleanRules(w.rules) } : {}),
    };
    doc.world = world;
  }
  if (r.custom && typeof r.custom === 'object' && !Array.isArray(r.custom)) {
    const custom: Record<string, string> = {};
    for (const [k, v] of Object.entries(r.custom).slice(0, MAX_CUSTOM)) { const t = str(v, LIMITS.text); if (CUSTOM_KEY.test(k) && t) custom[k] = t; }
    if (Object.keys(custom).length) doc.custom = custom;
  }
  return { doc, problems };
}

/** Drops resource links that point to a resource which does not exist. */
export function linkResources(doc: DiscoveryDoc, resourceIds: string[]): DiscoveryDoc {
  const ok = new Set(resourceIds);
  return { ...doc, modules: doc.modules.map(m => ({ ...m, lessons: m.lessons.map(l => ({ ...l, resourceIds: l.resourceIds.filter(x => ok.has(x)) })) })) };
}

export const lessonsOf = (doc: DiscoveryDoc) => doc.modules.flatMap(m => m.lessons.map(l => ({ module: m, lesson: l })));

// ---------------------------------------------------------------- readiness for the video engine
export interface LessonReadiness { id: string; title: string; score: number; missing: string[] }
export interface Readiness { score: number; ready: boolean; blocking: string[]; warnings: string[]; lessons: LessonReadiness[] }

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

/**
 * Is there enough detail to hand over? Blocking items stop the course being created; warnings are what the video engine would otherwise have to guess.
 * A lesson scores 100 with a summary, an objective, two key points and an example.
 */
export function readiness(doc: DiscoveryDoc): Readiness {
  const blocking: string[] = [], warnings: string[] = [];
  const b = doc.brief;
  if (words(b.topic) < 2) blocking.push('Name the topic in at least two words.');
  if (words(b.audience) < 3) blocking.push('Describe the audience in a short sentence.');
  if (words(b.goal) < 6) blocking.push('Say what a learner can do after the course, in a full sentence.');
  const all = lessonsOf(doc);
  if (!doc.modules.length || !all.length) blocking.push('Add at least one module with one lesson.');

  const lessons: LessonReadiness[] = all.map(({ lesson: l }) => {
    const missing: string[] = [];
    if (words(l.summary) < 8) missing.push('a summary of what the lesson teaches');
    if (!l.objectives.length) missing.push('a learning objective');
    if (l.keyPoints.length < 2) missing.push('at least two key points');
    if (words(l.example) < 5) missing.push('an example');
    const score = 100 - (words(l.summary) < 8 ? 40 : 0) - (!l.objectives.length ? 20 : 0) - (l.keyPoints.length < 2 ? 25 : 0) - (words(l.example) < 5 ? 15 : 0);
    return { id: l.id, title: l.title, score, missing };
  });
  const noSummary = lessons.filter(l => l.missing.includes('a summary of what the lesson teaches'));
  if (noSummary.length) blocking.push(`${noSummary.length} lesson${noSummary.length === 1 ? ' has' : 's have'} no real summary: ${noSummary.slice(0, 3).map(l => l.title).join(', ')}${noSummary.length > 3 ? ', ...' : ''}.`);
  const thin = lessons.filter(l => l.score < 75 && !noSummary.includes(l));
  if (thin.length) warnings.push(`${thin.length} lesson${thin.length === 1 ? ' is' : 's are'} thin, so the video engine will have to guess: ${thin.slice(0, 3).map(l => l.title).join(', ')}${thin.length > 3 ? ', ...' : ''}.`);
  // Q13: each lesson has 2 or 3 learning goals, which its quizzes then test
  const goalCount = all.filter(({ lesson: l }) => l.objectives.length > 0 && (l.objectives.length < 2 || l.objectives.length > 3)).map(({ lesson: l }) => l.title);
  if (goalCount.length) warnings.push(`Each lesson should have 2 or 3 learning goals; ${goalCount.length === 1 ? 'this one does not' : `these ${goalCount.length} do not`}: ${goalCount.slice(0, 3).join(', ')}${goalCount.length > 3 ? ', ...' : ''}.`);
  if (!doc.requirements.must.length) warnings.push('Nothing is listed under "must cover".');
  if (!b.tone) warnings.push('No tone is set for the teacher.');
  const avg = lessons.length ? Math.round(lessons.reduce((n, l) => n + l.score, 0) / lessons.length) : 0;
  const base = (words(b.topic) >= 2 ? 1 : 0) + (words(b.audience) >= 3 ? 1 : 0) + (words(b.goal) >= 6 ? 1 : 0);
  const score = Math.round(avg * 0.7 + (base / 3) * 20 + (doc.requirements.must.length ? 5 : 0) + (b.tone ? 5 : 0));
  return { score: blocking.length ? Math.min(score, 69) : score, ready: blocking.length === 0, blocking, warnings, lessons };
}

// ---------------------------------------------------------------- files
export const slug = (s: string, fallback = 'item') => {
  const out = s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  return out || fallback;
};
const pad = (n: number) => String(n).padStart(2, '0');
export const ROOT = 'course-discovery';

export const resourceTextPath = (r: Pick<DResource, 'id' | 'name'>) => `resources/${r.id}-${slug(r.name.replace(/\.[^.]+$/, ''), 'resource')}.md`;
export const resourceFilePath = (r: Pick<DResource, 'id' | 'name'>) => {
  const ext = (/\.([A-Za-z0-9]{1,8})$/.exec(r.name)?.[1] || 'bin').toLowerCase();
  return `resources/files/${r.id}-${slug(r.name.replace(/\.[^.]+$/, ''), 'file')}.${ext}`;
};

/** world.md: the example world as readable sections (the same field names as DWorld). One item per line, parts separated by " | ". */
export function worldMarkdown(w: DWorld): string {
  const a = w.asker;
  return `# Example world\n\n${section('Companies', bullets(w.companies.map(c => `${c.name} | ${c.about}`)))}\n${section('People', bullets(w.people.map(p => [p.name, p.role, p.appears].filter((x, i) => i < 2 || x).join(' | '))))}\n`
    + `${section('Asking character', a ? bullets([`Name: ${a.name}`, `Role: ${a.role}`, `How they ask: ${a.how}`, `Look: ${a.look}`]) : '')}\n${section('Running examples', bullets(w.running.map(r => `${r.fromModule}-${r.toModule} | ${r.text}`)))}\n${section('Never use', bullets(w.blocklist))}`
    + (w.rules ? `\n${section('Course rules', bullets(RULE_SWITCHES.filter(([k]) => typeof w.rules![k] === 'boolean').map(([k, label]) => `${label} | ${w.rules![k] ? 'on' : 'off'}`)))}` : '');
}
export function parseWorld(text: string): DWorld {
  const { secs } = sections(text), by = (n: string) => parseList(secs.find(s => s.title.toLowerCase() === n)?.text || '');
  const bar = (s: string) => s.split('|').map(x => x.trim());
  const ask = Object.fromEntries(by('asking character').map(l => { const m = /^([^:]+):\s*(.*)$/.exec(l); return m ? [m[1].trim().toLowerCase(), m[2].trim()] : ['', '']; }));
  return {
    companies: by('companies').map(bar).filter(p => p[0]).map(p => ({ name: p[0], about: p[1] || '' })),
    people: by('people').map(bar).filter(p => p[0]).map(p => ({ name: p[0], role: p[1] || '', appears: p[2] || '' })),
    asker: ask.name ? { name: ask.name, role: ask.role || '', how: ask['how they ask'] || '', look: ask.look || 'lily' } : null,
    running: by('running examples').map(bar).map(p => { const m = /^(\d+)\s*-\s*(\d+)$/.exec(p[0] || ''); return m && p[1] ? { fromModule: Number(m[1]), toModule: Number(m[2]), text: p[1] } : null; }).filter((x): x is DWorld['running'][number] => !!x),
    blocklist: by('never use'),
    ...(() => {
      const rules: Partial<Record<RuleKey, boolean>> = {};
      for (const [label, val] of by('course rules').map(bar)) { const k = RULE_SWITCHES.find(r => r[1].toLowerCase() === String(label).toLowerCase() || r[0].toLowerCase() === String(label).toLowerCase())?.[0]; if (k && /^(on|off)$/i.test(val || '')) rules[k] = /^on$/i.test(val); }
      return Object.keys(rules).length ? { rules } : {};
    })(),
  };
}
const bullets = (items: string[]) => items.length ? items.map(i => `- ${i}`).join('\n') : '';
const section = (title: string, body: string) => `## ${title}\n\n${body.trim()}\n`;

export function lessonMarkdown(l: DLesson, resources: DResource[]): string {
  const linked = l.resourceIds.map(id => resources.find(r => r.id === id)).filter(Boolean) as DResource[];
  return [
    `---\nid: ${l.id}\n---\n`,
    `# ${l.title}\n`,
    section('Summary', l.summary), section('Objectives', bullets(l.objectives)), section('Key points', bullets(l.keyPoints)),
    section('Common mistake', l.mistake), section('Example', l.example), section('Must include or leave out', l.include), section('Notes', l.notes),
    section('Resources', linked.map(r => `- ${r.id} | ${r.name}`).join('\n')),
  ].join('\n');
}

/** The text files of a discovery export, by path inside the zip (without the root folder). Binary resource files are added by the zip builder. */
export function exportFiles(doc: DiscoveryDoc, resources: DResource[], meta: { discoveryId: string; title: string; exportedAt: string; version: number }): Record<string, string> {
  const f: Record<string, string> = {};
  const b = doc.brief;
  f['brief.md'] = `# Course brief\n\n${section('Topic', b.topic)}\n${section('Audience', b.audience)}\n${section('Level', b.level)}\n${section('Goal', b.goal)}\n${section('Duration', b.duration)}\n${section('Tone', b.tone)}`;
  const q = doc.requirements;
  f['requirements.md'] = `# Requirements\n\n${section('Must cover', bullets(q.must))}\n${section('Must avoid', bullets(q.avoid))}\n${section('Real examples', bullets(q.examples))}\n${section('Facts to rely on', bullets(q.facts))}`;
  if (doc.world) f['world.md'] = worldMarkdown(doc.world);
  f['glossary.md'] = `# Glossary\n\n${doc.glossary.map(g => `- **${g.term}**: ${g.definition}`).join('\n')}\n`;
  doc.notes.forEach((n, i) => { f[`notes/${pad(i + 1)}-${slug(n.title, 'note')}.md`] = `---\nid: ${n.id}\n---\n\n# ${n.title}\n\n${n.text}\n`; });
  doc.modules.forEach((m, mi) => {
    const dir = `modules/${pad(mi + 1)}-${slug(m.title, 'module')}`;
    f[`${dir}/module.md`] = `---\nid: ${m.id}\n---\n\n# ${m.title}\n\n${m.description}\n\n${section('Objectives', bullets(m.objectives))}`;
    m.lessons.forEach((l, li) => { f[`${dir}/${pad(li + 1)}-${slug(l.title, 'lesson')}.md`] = lessonMarkdown(l, resources); });
  });
  f['resources/index.md'] = `# Resources\n\nEach line: id | name | kind | where it is | note. Edit the note, or the text file next to it. New text files dropped in this folder are added as resources.\n\n${resources.map(r =>
    `- ${r.id} | ${r.name} | ${r.kind} | ${r.kind === 'link' ? r.url : r.kind === 'file' ? resourceFilePath(r) : '(pasted text)'} | ${r.note.replace(/\s*\n\s*/g, ' ')}`).join('\n')}\n`;
  for (const r of resources) if (r.text.trim()) f[resourceTextPath(r)] = `---\nid: ${r.id}\nname: ${r.name}\n---\n\n${r.text}\n`;
  f['outline.md'] = outlineMarkdown(doc, meta.title);
  f['README.md'] = readme(meta);
  f['AI-INSTRUCTIONS.md'] = AI_INSTRUCTIONS;
  f['manifest.json'] = JSON.stringify({ schema: SCHEMA, discoveryId: meta.discoveryId, title: meta.title, exportedAt: meta.exportedAt, version: meta.version, modules: doc.modules.length, lessons: lessonsOf(doc).length, resources: resources.length }, null, 2) + '\n';
  return f;
}

export function outlineMarkdown(doc: DiscoveryDoc, title: string): string {
  const out = [`# ${title || doc.brief.topic || 'Course outline'}\n`, '_This overview is generated. Edit the files in the other folders; this file is ignored when importing._\n'];
  doc.modules.forEach((m, mi) => {
    out.push(`## ${mi + 1}. ${m.title}\n`);
    if (m.description) out.push(`${m.description}\n`);
    m.lessons.forEach((l, li) => out.push(`${mi + 1}.${li + 1} **${l.title}**${l.summary ? `: ${l.summary}` : ''}`));
    out.push('');
  });
  return out.join('\n') + '\n';
}

const readme = (m: { title: string; exportedAt: string; version: number }) => `# Course discovery: ${m.title}

Exported ${m.exportedAt} (version ${m.version}) from the SpotCLM Academy course discovery.

## What is in this folder

| Path | What it holds | Edit it |
| --- | --- | --- |
| brief.md | Topic, audience, level, goal, duration, tone | yes |
| requirements.md | What to cover, what to avoid, real examples, facts to rely on | yes |
| modules/NN-name/module.md | A module: title, description, objectives | yes |
| modules/NN-name/NN-lesson.md | A lesson: summary, objectives, key points, mistake, example, notes | yes |
| notes/ | Free notes about the requirements | yes |
| world.md | The example world: companies, recurring people, the asking character and its look, running examples, names never to use | yes |
| glossary.md | Terms and their definitions | yes |
| resources/ | The material you attached, with its text, and index.md | text files yes |
| outline.md | A generated overview | no, it is ignored |
| manifest.json | Technical details used for checking | no |

## Improving it with your own AI

Give the whole folder to your AI together with AI-INSTRUCTIONS.md, then import the result in the course discovery screen (Import a zip).
You will see every change before anything is saved.
`;

export const AI_INSTRUCTIONS = `# Instructions for the AI that improves this course discovery

You are helping a course creator improve a course plan. The folder you were given is exported from a course tool and will be imported back.
Improve the content. Keep the structure, so the import can read it.

## Rules that keep the import working

1. Keep every file name, folder and heading exactly as it is. Headings that start with "## " are fields; do not rename or remove them.
2. Keep the "---" block at the top of module, lesson and note files, and never change its "id:" line. The id is how the tool knows which lesson you changed.
3. Lists use "- " at the start of each line. One item per line, one idea per item.
4. To add a lesson, add a new .md file in the module folder with the same layout and no "id:" line (or leave the front block out). To add a module, add a folder with a module.md.
5. To remove something, delete its file. The person importing decides whether removals are applied.
6. Do not edit outline.md or manifest.json. Do not invent facts, numbers or names; if something is missing, write it in the Notes section as a question for the creator.
7. Write plain sentences. No marketing language, no exclamation marks.

## What good looks like

- Every lesson has a clear summary (one or two sentences), at least one objective that starts with a verb, two to five key points, and one concrete example.
- Objectives are things a learner can do, not things the teacher covers.
- Lessons run in a teaching order: nothing uses a term that is explained later.
- requirements.md says what must be covered and what must be avoided. Facts to rely on hold the exact claims the videos may make.
- Terms used in lessons are defined in glossary.md.

## Your task

Read everything, including resources/. Then improve the weakest parts first: lessons with missing summaries, objectives, key points or examples; gaps in the order; terms without a definition; places where the audience and the level do not match. Return the whole folder as a zip with the same layout.
`;

// ---------------------------------------------------------------- reading files back
export interface Fm { id?: string; name?: string; [k: string]: string | undefined }

function frontMatter(text: string): { fm: Fm; body: string } {
  const t = text.replace(/\r\n?/g, '\n').replace(/^﻿/, '');
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(t);
  if (!m) return { fm: {}, body: t };
  const fm: Fm = {};
  for (const line of m[1].split('\n')) { const k = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line.trim()); if (k) fm[k[1]] = k[2].trim(); }
  return { fm, body: t.slice(m[0].length) };
}

/** Splits markdown into the text before the first "## " heading and the "## " sections after it (matched by lowercase title). */
function sections(body: string): { head: string; secs: { title: string; text: string }[] } {
  const lines = body.replace(/\r\n?/g, '\n').split('\n');
  const secs: { title: string; text: string }[] = [];
  const head: string[] = [];
  let cur: { title: string; lines: string[] } | null = null;
  let fence = false;
  for (const line of lines) {
    if (/^```/.test(line)) fence = !fence;
    const h = !fence ? /^##\s+(.+?)\s*#*\s*$/.exec(line) : null;
    if (h && !/^###/.test(line)) { if (cur) secs.push({ title: cur.title, text: cur.lines.join('\n').trim() }); cur = { title: h[1].trim(), lines: [] }; continue; }
    (cur ? cur.lines : head).push(line);
  }
  if (cur) secs.push({ title: cur.title, text: cur.lines.join('\n').trim() });
  return { head: head.join('\n').trim(), secs };
}

/** Bullet or numbered lines to items. A line that does not start a bullet continues the item before it. */
export function parseList(text: string): string[] {
  const items: string[] = [];
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const b = /^(?:[-*+•]|\d+[.)])\s+(.*)$/.exec(line);
    if (b) items.push(b[1].trim());
    else if (items.length) items[items.length - 1] += ` ${line}`;
    else items.push(line);
  }
  return items.map(i => i.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

const KNOWN_LESSON = new Map<string, keyof DLesson | 'resources'>([
  ['summary', 'summary'], ['objectives', 'objectives'], ['learning objectives', 'objectives'], ['key points', 'keyPoints'], ['key takeaways', 'keyPoints'],
  ['common mistake', 'mistake'], ['common mistakes', 'mistake'], ['mistake', 'mistake'], ['mistakes', 'mistake'], ['example', 'example'], ['examples', 'example'],
  ['must include or leave out', 'include'], ['must include', 'include'], ['notes', 'notes'], ['resources', 'resources'],
]);

export interface ParsedLesson { id: string; moduleKey: string; order: number; lesson: DLesson; resourceRefs: string[]; fileId: boolean }
export interface ParsedModule { key: string; id: string; order: number; module: DModule; fileId: boolean }
export interface ParsedImport {
  brief: Partial<DBrief> | null; requirements: Partial<DRequirements> | null; glossary: DTerm[] | null; world: DWorld | null;
  modules: ParsedModule[]; lessons: ParsedLesson[]; notes: (DNote & { fileId: boolean })[];
  resourceTexts: { id: string; name: string; text: string }[]; newResources: { name: string; text: string }[]; resourceNotes: { id: string; note: string }[];
  manifest: { discoveryId?: string; version?: number } | null; issues: string[];
}

const orderOf = (name: string) => { const m = /^(\d+)[-_ ]/.exec(name); return m ? Number(m[1]) : 9999; };
const stripRoot = (p: string) => p.replace(/\\/g, '/').replace(/^\.?\//, '').replace(new RegExp(`^${ROOT}/`), '');

export function parseLesson(text: string, fallbackTitle: string): { id: string; lesson: DLesson; refs: string[] } {
  const { fm, body } = frontMatter(text);
  const { head, secs } = sections(body);
  const t = /^#\s+(.+)$/m.exec(head);
  const l = newLesson(t ? t[1].trim() : fallbackTitle);
  l.id = fm.id && ID.test(fm.id) ? fm.id : l.id;
  let refs: string[] = [];
  const extra: string[] = [];
  for (const s of secs) {
    const key = KNOWN_LESSON.get(s.title.toLowerCase());
    if (!key) { if (s.text) extra.push(`### ${s.title}\n${s.text}`); continue; }
    if (key === 'objectives' || key === 'keyPoints') (l as any)[key] = parseList(s.text);
    else if (key === 'resources') refs = parseList(s.text).map(x => x.split('|')[0].trim()).filter(x => ID.test(x));
    else (l as any)[key] = s.text;
  }
  if (extra.length) l.notes = [l.notes, ...extra].filter(Boolean).join('\n\n');
  return { id: fm.id && ID.test(fm.id) ? fm.id : '', lesson: l, refs };
}

/** Reads an unzipped export (path -> text) back into a document, tolerating what a person or an AI is likely to change. */
export function parseFiles(files: Record<string, string>): ParsedImport {
  const out: ParsedImport = { brief: null, requirements: null, glossary: null, world: null, modules: [], lessons: [], notes: [], resourceTexts: [], newResources: [], resourceNotes: [], manifest: null, issues: [] };
  const norm: Record<string, string> = {};
  for (const [p, t] of Object.entries(files)) norm[stripRoot(p)] = t;

  const get = (name: string) => Object.entries(norm).find(([p]) => p.toLowerCase() === name)?.[1];
  const man = get('manifest.json');
  if (man) { try { const j = JSON.parse(man); out.manifest = { discoveryId: typeof j.discoveryId === 'string' ? j.discoveryId : undefined, version: Number.isInteger(j.version) ? j.version : undefined }; } catch { out.issues.push('manifest.json could not be read, so the file was not checked against its source.'); } }

  const brief = get('brief.md');
  if (brief !== undefined) {
    const { secs } = sections(brief);
    const by = (n: string) => secs.find(s => s.title.toLowerCase() === n)?.text ?? undefined;
    out.brief = {};
    for (const [k, n] of [['topic', 'topic'], ['audience', 'audience'], ['level', 'level'], ['goal', 'goal'], ['duration', 'duration'], ['tone', 'tone']] as const) { const v = by(n); if (v !== undefined) out.brief[k] = v; }
  }
  const req = get('requirements.md');
  if (req !== undefined) {
    const { secs } = sections(req);
    const by = (names: string[]) => { const s = secs.find(x => names.includes(x.title.toLowerCase())); return s ? parseList(s.text) : undefined; };
    out.requirements = {};
    const m = by(['must cover', 'must']), a = by(['must avoid', 'avoid']), e = by(['real examples', 'examples']), f = by(['facts to rely on', 'facts']);
    if (m) out.requirements.must = m; if (a) out.requirements.avoid = a; if (e) out.requirements.examples = e; if (f) out.requirements.facts = f;
  }
  const wd = get('world.md');
  if (wd !== undefined) out.world = parseWorld(wd);
  const gl = get('glossary.md');
  if (gl !== undefined) {
    out.glossary = [];
    for (const item of parseList(gl.replace(/^#.*$/m, ''))) {
      const m = /^\*{0,2}([^*:—–]+?)\*{0,2}\s*(?::|—|–| - )\s*(.+)$/.exec(item);
      if (m) out.glossary.push({ term: m[1].trim(), definition: m[2].trim() }); else out.issues.push(`A glossary line was skipped because it has no "term: definition" shape: "${item.slice(0, 50)}"`);
    }
  }

  // modules and lessons
  const dirs = new Map<string, { name: string; module?: string; lessons: { path: string; text: string }[] }>();
  for (const [p, text] of Object.entries(norm)) {
    const m = /^modules\/([^/]+)\/([^/]+)$/.exec(p);
    if (!m || !/\.md$/i.test(m[2])) continue;
    const d = dirs.get(m[1]) || { name: m[1], lessons: [] };
    if (m[2].toLowerCase() === 'module.md') d.module = text; else d.lessons.push({ path: m[2], text });
    dirs.set(m[1], d);
  }
  for (const d of [...dirs.values()].sort((a, b) => orderOf(a.name) - orderOf(b.name) || a.name.localeCompare(b.name))) {
    const fallbackTitle = d.name.replace(/^\d+[-_ ]/, '').replace(/[-_]+/g, ' ').trim() || 'Module';
    let mod = newModule(fallbackTitle); mod.lessons = []; let fileId = false;
    if (d.module !== undefined) {
      const { fm, body } = frontMatter(d.module);
      const { head, secs } = sections(body);
      const t = /^#\s+(.+)$/m.exec(head);
      if (t) mod.title = t[1].trim();
      mod.description = head.replace(/^#\s+.*$/m, '').trim();
      // A "## Description" (or "## Overview") section is read as the description too, so an edited file does not lose it.
      const ds = secs.find(s => ['description', 'overview', 'about this module'].includes(s.title.toLowerCase()));
      if (ds?.text) mod.description = [mod.description, ds.text].filter(Boolean).join('\n\n');
      const o = secs.find(s => s.title.toLowerCase().startsWith('objective')); if (o) mod.objectives = parseList(o.text);
      if (fm.id && ID.test(fm.id)) { mod.id = fm.id; fileId = true; }
    } else out.issues.push(`The folder "${d.name}" has no module.md; it is read as a new module called "${mod.title}".`);
    out.modules.push({ key: d.name, id: mod.id, order: orderOf(d.name), module: mod, fileId });
    for (const f of d.lessons.sort((a, b) => orderOf(a.path) - orderOf(b.path) || a.path.localeCompare(b.path))) {
      const p = parseLesson(f.text, f.path.replace(/\.md$/i, '').replace(/^\d+[-_ ]/, '').replace(/[-_]+/g, ' '));
      out.lessons.push({ id: p.lesson.id, moduleKey: d.name, order: orderOf(f.path), lesson: p.lesson, resourceRefs: p.refs, fileId: !!p.id });
    }
  }
  if (!dirs.size && (get('brief.md') === undefined)) out.issues.push('No brief.md or modules/ folder was found. Is this a course discovery export?');

  for (const [p, text] of Object.entries(norm)) {
    const n = /^notes\/([^/]+\.md)$/i.exec(p);
    if (!n) continue;
    const { fm, body } = frontMatter(text);
    const t = /^#\s+(.+)$/m.exec(body);
    const title = t ? t[1].trim() : n[1].replace(/\.md$/i, '').replace(/^\d+[-_ ]/, '').replace(/[-_]+/g, ' ');
    out.notes.push({ id: fm.id && ID.test(fm.id) ? fm.id : newId('note'), title, text: body.replace(/^#\s+.*$/m, '').trim(), fileId: !!(fm.id && ID.test(fm.id)) });
  }

  const idx = get('resources/index.md');
  if (idx !== undefined) for (const item of parseList(idx)) {
    const parts = item.split('|').map(x => x.trim());
    if (parts.length >= 2 && ID.test(parts[0])) out.resourceNotes.push({ id: parts[0], note: parts.slice(4).join(' | ') });
  }
  for (const [p, text] of Object.entries(norm)) {
    const r = /^resources\/([^/]+\.(?:md|txt))$/i.exec(p);
    if (!r || /^index\.md$/i.test(r[1])) continue;
    const { fm, body } = frontMatter(text);
    if (fm.id && ID.test(fm.id)) out.resourceTexts.push({ id: fm.id, name: fm.name || r[1], text: body.trim() });
    else out.newResources.push({ name: r[1], text: body.trim() });
  }
  return out;
}

// ---------------------------------------------------------------- differences and merging an import
export interface Change { kind: 'added' | 'changed' | 'removed'; area: 'brief' | 'requirements' | 'world' | 'module' | 'lesson' | 'note' | 'glossary' | 'resource'; label: string; detail?: string }

const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const LESSON_FIELDS: { k: keyof DLesson; label: string }[] = [
  { k: 'title', label: 'title' }, { k: 'summary', label: 'summary' }, { k: 'objectives', label: 'objectives' }, { k: 'keyPoints', label: 'key points' },
  { k: 'mistake', label: 'common mistake' }, { k: 'example', label: 'example' }, { k: 'include', label: 'include or leave out' }, { k: 'notes', label: 'notes' },
];

export interface MergeOptions { applyRemovals: boolean; resourceIds: string[] }
export interface MergeResult { doc: DiscoveryDoc; changes: Change[]; /** What cleaning the result dropped or cut (limits, lengths), so the preview shows it before anything is saved. */ problems: string[]; resourceTextUpdates: { id: string; text: string }[]; resourceNoteUpdates: { id: string; note: string }[]; newResources: { name: string; text: string }[]; unknownResourceLinks: string[] }

/** Applies an import on top of the current document and lists every difference. Removals are only applied when asked; ids and links to real lessons are kept. */
export function mergeImport(current: DiscoveryDoc, p: ParsedImport, opt: MergeOptions, currentResources: DResource[] = []): MergeResult {
  const changes: Change[] = [];
  const doc: DiscoveryDoc = JSON.parse(JSON.stringify(current));

  if (p.brief) for (const [k, v] of Object.entries(p.brief) as [keyof DBrief, string][]) {
    const nv = k === 'level' ? (LEVELS.find(l => l.toLowerCase() === v.toLowerCase()) || v) : v;
    if (doc.brief[k] !== nv) { changes.push({ kind: 'changed', area: 'brief', label: k, detail: nv ? undefined : 'cleared' }); doc.brief[k] = nv; }
  }
  if (p.requirements) for (const k of ['must', 'avoid', 'examples', 'facts'] as const) {
    const v = p.requirements[k];
    if (v && !eq(doc.requirements[k], v)) { changes.push({ kind: 'changed', area: 'requirements', label: k }); doc.requirements[k] = v; }
  }
  if (p.world) {
    const nw = cleanDoc({ world: p.world }).doc.world!;
    if (JSON.stringify(nw) !== JSON.stringify(doc.world || null)) { changes.push({ kind: doc.world ? 'changed' : 'added', area: 'world', label: 'example world' }); doc.world = nw; }
  }
  if (p.glossary) {
    const before = new Map(doc.glossary.map(g => [g.term.toLowerCase(), g]));
    const nowT = new Set<string>();
    const next: DTerm[] = [];
    for (const g of p.glossary) {
      nowT.add(g.term.toLowerCase());
      const old = before.get(g.term.toLowerCase());
      if (!old) changes.push({ kind: 'added', area: 'glossary', label: g.term });
      else if (old.definition !== g.definition) changes.push({ kind: 'changed', area: 'glossary', label: g.term });
      next.push(g);
    }
    for (const g of doc.glossary) if (!nowT.has(g.term.toLowerCase())) {
      if (opt.applyRemovals) changes.push({ kind: 'removed', area: 'glossary', label: g.term }); else next.push(g);
    }
    doc.glossary = next;
  }

  // notes by id, then by title
  const notes: DNote[] = [];
  const usedNotes = new Set<string>();
  for (const n of p.notes) {
    const old = doc.notes.find(x => x.id === n.id) || doc.notes.find(x => !usedNotes.has(x.id) && x.title.toLowerCase() === n.title.toLowerCase());
    if (old) { usedNotes.add(old.id); if (old.title !== n.title || old.text !== n.text) changes.push({ kind: 'changed', area: 'note', label: n.title }); notes.push({ id: old.id, title: n.title, text: n.text }); }
    else { changes.push({ kind: 'added', area: 'note', label: n.title }); notes.push({ id: n.id, title: n.title, text: n.text }); }
  }
  if (p.notes.length || !doc.notes.length) for (const old of doc.notes) if (!usedNotes.has(old.id)) {
    if (opt.applyRemovals) changes.push({ kind: 'removed', area: 'note', label: old.title }); else notes.push(old);
  }
  if (p.notes.length || opt.applyRemovals) doc.notes = notes;

  // modules and lessons
  if (p.modules.length || p.lessons.length) {
    const oldLessons = new Map(lessonsOf(doc).map(x => [x.lesson.id, x]));
    const oldMods = new Map(doc.modules.map(m => [m.id, m]));
    const seenLessons = new Set<string>(), seenMods = new Set<string>();
    const mods: DModule[] = [];
    for (const pm of p.modules) {
      const oldM = (pm.fileId && oldMods.get(pm.id)) || doc.modules.find(m => !seenMods.has(m.id) && m.title.toLowerCase() === pm.module.title.toLowerCase());
      const m: DModule = oldM ? { ...oldM, title: pm.module.title, description: pm.module.description, objectives: pm.module.objectives, lessons: [] } : { ...pm.module, lessons: [] };
      if (oldM) {
        seenMods.add(oldM.id);
        if (oldM.title !== m.title || oldM.description !== m.description || !eq(oldM.objectives, m.objectives)) changes.push({ kind: 'changed', area: 'module', label: m.title });
      } else changes.push({ kind: 'added', area: 'module', label: m.title });
      for (const pl of p.lessons.filter(x => x.moduleKey === pm.key)) {
        const oldL = (pl.fileId && oldLessons.get(pl.lesson.id))?.lesson
          || [...oldLessons.values()].find(x => !seenLessons.has(x.lesson.id) && x.lesson.title.toLowerCase() === pl.lesson.title.toLowerCase())?.lesson;
        const refs = pl.resourceRefs.filter(r => opt.resourceIds.includes(r));
        const unknown = pl.resourceRefs.filter(r => !opt.resourceIds.includes(r));
        const l: DLesson = oldL ? { ...oldL, ...pl.lesson, id: oldL.id, ...(oldL.lessonId ? { lessonId: oldL.lessonId } : {}), resourceIds: pl.resourceRefs.length || !oldL.resourceIds.length ? refs : oldL.resourceIds } : { ...pl.lesson, resourceIds: refs };
        if (unknown.length) changes.push({ kind: 'changed', area: 'lesson', label: l.title, detail: `ignored links to unknown resources: ${unknown.join(', ')}` });
        if (oldL) {
          seenLessons.add(oldL.id);
          const fields = LESSON_FIELDS.filter(f => !eq(oldL[f.k], l[f.k])).map(f => f.label);
          const movedFrom = oldLessons.get(oldL.id)?.module.id;
          if (movedFrom && movedFrom !== m.id) fields.push('module');
          if (!eq([...oldL.resourceIds].sort(), [...l.resourceIds].sort())) fields.push('resources');
          if (fields.length) changes.push({ kind: 'changed', area: 'lesson', label: l.title, detail: fields.join(', ') });
        } else changes.push({ kind: 'added', area: 'lesson', label: l.title });
        m.lessons.push(l);
      }
      mods.push(m);
    }
    // what the import no longer mentions
    for (const old of doc.modules) {
      if (seenMods.has(old.id)) {
        const m = mods.find(x => x.id === old.id)!;
        for (const ol of old.lessons) if (!seenLessons.has(ol.id)) {
          if (opt.applyRemovals) changes.push({ kind: 'removed', area: 'lesson', label: ol.title }); else m.lessons.push(ol);
        }
      } else if (opt.applyRemovals) {
        changes.push({ kind: 'removed', area: 'module', label: old.title });
        old.lessons.forEach(ol => { if (seenLessons.has(ol.id)) { /* moved into another module */ } });
      } else {
        const keep = old.lessons.filter(ol => !seenLessons.has(ol.id));
        if (keep.length) mods.push({ ...old, lessons: keep });
      }
    }
    doc.modules = mods;
  }

  const cleaned = cleanDoc(doc);
  const resourceTextUpdates = p.resourceTexts.filter(rt => {
    const cur = currentResources.find(r => r.id === rt.id);
    if (!cur || cur.text.trim() === rt.text.trim()) return false;
    changes.push({ kind: 'changed', area: 'resource', label: cur.name, detail: 'text' });
    return true;
  }).map(({ id, text }) => ({ id, text }));
  const resourceNoteUpdates = p.resourceNotes.filter(rn => {
    const cur = currentResources.find(r => r.id === rn.id);
    if (!cur || cur.note.trim() === rn.note.trim()) return false;
    changes.push({ kind: 'changed', area: 'resource', label: cur.name, detail: 'note' });
    return true;
  });
  for (const nr of p.newResources) changes.push({ kind: 'added', area: 'resource', label: nr.name });
  return { doc: linkResources(cleaned.doc, opt.resourceIds), changes, problems: cleaned.problems, resourceTextUpdates, resourceNoteUpdates, newResources: p.newResources, unknownResourceLinks: [] };
}

// ---------------------------------------------------------------- what the agent may change
export type Op =
  | { op: 'set_lesson'; lessonId: string; field: 'summary' | 'objectives' | 'keyPoints' | 'mistake' | 'example' | 'include'; value: string | string[] }
  | { op: 'add_lesson'; moduleId: string; title: string; summary: string; afterLessonId?: string }
  | { op: 'rename'; kind: 'module' | 'lesson'; id: string; title: string }
  | { op: 'move_lesson'; lessonId: string; toModuleId: string; index: number }
  | { op: 'add_requirement'; list: 'must' | 'avoid' | 'examples' | 'facts'; text: string }
  | { op: 'add_glossary'; term: string; definition: string }
  | { op: 'set_module'; moduleId: string; field: 'description' | 'objectives'; value: string | string[] };

const LESSON_LISTS = new Set(['objectives', 'keyPoints']);

/** Keeps only the operations that are well formed and point at things that exist in the document. */
export function cleanOps(raw: unknown, doc: DiscoveryDoc): Op[] {
  const lessonIds = new Set(lessonsOf(doc).map(x => x.lesson.id)), moduleIds = new Set(doc.modules.map(m => m.id));
  const out: Op[] = [];
  for (const o of (Array.isArray(raw) ? raw : []).slice(0, 40)) {
    const op = o?.op;
    try {
      if (op === 'set_lesson' && lessonIds.has(o.lessonId) && ['summary', 'objectives', 'keyPoints', 'mistake', 'example', 'include'].includes(o.field)) {
        const value = LESSON_LISTS.has(o.field) ? list(Array.isArray(o.value) ? o.value : parseList(String(o.value ?? ''))) : str(o.value, 3000);
        if (Array.isArray(value) ? value.length : value) out.push({ op, lessonId: o.lessonId, field: o.field, value });
      } else if (op === 'add_lesson' && moduleIds.has(o.moduleId) && oneLine(o.title, LIMITS.title)) {
        out.push({ op, moduleId: o.moduleId, title: oneLine(o.title, LIMITS.title), summary: str(o.summary, 1500), ...(lessonIds.has(o.afterLessonId) ? { afterLessonId: o.afterLessonId } : {}) });
      } else if (op === 'rename' && (o.kind === 'module' ? moduleIds : lessonIds).has(o.id) && (o.kind === 'module' || o.kind === 'lesson') && oneLine(o.title, LIMITS.title)) {
        out.push({ op, kind: o.kind, id: o.id, title: oneLine(o.title, LIMITS.title) });
      } else if (op === 'move_lesson' && lessonIds.has(o.lessonId) && moduleIds.has(o.toModuleId)) {
        out.push({ op, lessonId: o.lessonId, toModuleId: o.toModuleId, index: Math.max(0, Math.min(Number.isInteger(o.index) ? o.index : 999, 999)) });
      } else if (op === 'add_requirement' && ['must', 'avoid', 'examples', 'facts'].includes(o.list) && oneLine(o.text, LIMITS.line)) {
        out.push({ op, list: o.list, text: oneLine(o.text, LIMITS.line) });
      } else if (op === 'add_glossary' && oneLine(o.term, 80) && str(o.definition, 600)) {
        out.push({ op, term: oneLine(o.term, 80), definition: str(o.definition, 600) });
      } else if (op === 'set_module' && moduleIds.has(o.moduleId) && ['description', 'objectives'].includes(o.field)) {
        const value = o.field === 'objectives' ? list(Array.isArray(o.value) ? o.value : parseList(String(o.value ?? ''))) : str(o.value, 1500);
        if (Array.isArray(value) ? value.length : value) out.push({ op, moduleId: o.moduleId, field: o.field, value });
      }
    } catch { /* a malformed operation is dropped */ }
  }
  return out;
}

/** Applies operations one after another; an operation that no longer fits (the target is gone) is skipped. Returns a new document. */
export function applyOps(doc: DiscoveryDoc, ops: Op[]): { doc: DiscoveryDoc; applied: number } {
  const d: DiscoveryDoc = JSON.parse(JSON.stringify(doc));
  let applied = 0;
  const findLesson = (id: string) => { for (const m of d.modules) { const i = m.lessons.findIndex(l => l.id === id); if (i >= 0) return { m, i, l: m.lessons[i] }; } return null; };
  for (const o of ops) {
    if (o.op === 'set_lesson') { const f = findLesson(o.lessonId); if (f) { (f.l as any)[o.field] = o.value; applied++; } }
    else if (o.op === 'set_module') { const m = d.modules.find(x => x.id === o.moduleId); if (m) { (m as any)[o.field] = o.value; applied++; } }
    else if (o.op === 'add_lesson') {
      const m = d.modules.find(x => x.id === o.moduleId);
      if (m && lessonsOf(d).length < LIMITS.lessons && m.lessons.length < LIMITS.lessonsPerModule) {
        const l = newLesson(o.title); l.summary = o.summary;
        const at = o.afterLessonId ? m.lessons.findIndex(x => x.id === o.afterLessonId) : -1;
        m.lessons.splice(at >= 0 ? at + 1 : m.lessons.length, 0, l); applied++;
      }
    } else if (o.op === 'rename') {
      if (o.kind === 'module') { const m = d.modules.find(x => x.id === o.id); if (m) { m.title = o.title; applied++; } }
      else { const f = findLesson(o.id); if (f) { f.l.title = o.title; applied++; } }
    } else if (o.op === 'move_lesson') {
      const f = findLesson(o.lessonId), to = d.modules.find(x => x.id === o.toModuleId);
      if (f && to && (to.id === f.m.id || to.lessons.length < LIMITS.lessonsPerModule)) { f.m.lessons.splice(f.i, 1); to.lessons.splice(Math.min(o.index, to.lessons.length), 0, f.l); applied++; }
    } else if (o.op === 'add_requirement') {
      const arr = d.requirements[o.list];
      if (!arr.some(x => x.toLowerCase() === o.text.toLowerCase()) && arr.length < LIMITS.list) { arr.push(o.text); applied++; }
    } else if (o.op === 'add_glossary') {
      if (!d.glossary.some(g => g.term.toLowerCase() === o.term.toLowerCase()) && d.glossary.length < LIMITS.glossary) { d.glossary.push({ term: o.term, definition: o.definition }); applied++; }
    }
  }
  return { doc: d, applied };
}

export const describeOp = (o: Op, doc: DiscoveryDoc): string => {
  const lt = (id: string) => lessonsOf(doc).find(x => x.lesson.id === id)?.lesson.title || 'a lesson';
  const mt = (id: string) => doc.modules.find(m => m.id === id)?.title || 'a module';
  switch (o.op) {
    case 'set_lesson': return `Set ${o.field === 'keyPoints' ? 'key points' : o.field === 'include' ? 'include or leave out' : o.field} of "${lt(o.lessonId)}"`;
    case 'set_module': return `Set ${o.field} of module "${mt(o.moduleId)}"`;
    case 'add_lesson': return `Add the lesson "${o.title}" to "${mt(o.moduleId)}"`;
    case 'rename': return `Rename ${o.kind} "${o.kind === 'module' ? mt(o.id) : lt(o.id)}" to "${o.title}"`;
    case 'move_lesson': return `Move "${lt(o.lessonId)}" to "${mt(o.toModuleId)}"`;
    case 'add_requirement': return `Add to ${o.list === 'must' ? 'must cover' : o.list === 'avoid' ? 'must avoid' : o.list === 'facts' ? 'facts to rely on' : 'real examples'}: ${o.text}`;
    case 'add_glossary': return `Define "${o.term}"`;
  }
};

// ---------------------------------------------------------------- what the video engine and the agent are given
export const ENGINE_BUDGET = 10_000;
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n).trimEnd()}…` : s);

/**
 * The discovery text for one lesson: its outline entry, the glossary terms it uses and excerpts of its source material. Kept within the budget.
 * The requirements are not repeated here: they were copied into the course brief when the course was created, and the brief is sent as well.
 */
export function discoveryText(doc: DiscoveryDoc, resources: DResource[], lessonId: string, budget = ENGINE_BUDGET): { text: string; chars: number } {
  const hit = lessonsOf(doc).find(x => x.lesson.lessonId === lessonId || x.lesson.id === lessonId);
  const parts: string[] = [];
  if (hit) {
    const { module: m, lesson: l } = hit;
    const lines = [`Module: ${m.title}${m.description ? ` - ${clip(m.description, 300)}` : ''}`];
    if (m.objectives.length) lines.push(`Module objectives:\n${bullets(m.objectives)}`);
    lines.push(`Lesson: ${l.title}`);
    if (l.summary) lines.push(`What it teaches: ${l.summary}`);
    if (l.objectives.length) lines.push(`Learning objectives:\n${bullets(l.objectives)}`);
    if (l.keyPoints.length) lines.push(`Key points to teach:\n${bullets(l.keyPoints)}`);
    if (l.mistake) lines.push(`Common mistake: ${l.mistake}`);
    if (l.example) lines.push(`Example to use: ${l.example}`);
    if (l.include) lines.push(`Include or leave out: ${l.include}`);
    if (l.notes) lines.push(`Creator's notes: ${clip(l.notes, 1200)}`);
    parts.push(`THIS LESSON IN THE CREATOR'S OUTLINE:\n${lines.join('\n')}`);
    const hay = `${l.title} ${l.summary} ${l.keyPoints.join(' ')} ${l.objectives.join(' ')}`.toLowerCase();
    const terms = doc.glossary.filter(g => hay.includes(g.term.toLowerCase()));
    if (terms.length) parts.push(`TERMS (use these definitions):\n${terms.slice(0, 12).map(g => `- ${g.term}: ${clip(g.definition, 240)}`).join('\n')}`);
  }
  const head = parts.join('\n\n');
  const linked = hit ? hit.lesson.resourceIds : [];
  const general = resources.filter(r => r.text.trim() && !doc.modules.some(m => m.lessons.some(l => l.resourceIds.includes(r.id))));
  const pool = [...linked.map(id => resources.find(r => r.id === id)).filter((r): r is DResource => !!r && !!r.text.trim()), ...general];
  const room = Math.max(0, budget - head.length - 60);
  let src = '';
  if (pool.length && room > 300) {
    const per = Math.max(300, Math.floor(room / pool.length) - 40);
    src = `SOURCE MATERIAL (the creator's own resources):\n${pool.map(r => `[${r.name}]\n${clip(r.text.trim(), per)}`).join('\n\n')}`;
  }
  const text = clip([head, src].filter(Boolean).join('\n\n'), budget);
  return { text, chars: text.length };
}

/** A compact plain-text view of the whole discovery for the agent, within a budget. */
export function digest(doc: DiscoveryDoc, resources: DResource[], budget = 16_000): string {
  const b = doc.brief, q = doc.requirements;
  const lines = [`TOPIC: ${b.topic}`, `AUDIENCE: ${b.audience}`, `LEVEL: ${b.level}`, `GOAL: ${b.goal}`, `DURATION: ${b.duration}`, `TONE: ${b.tone}`];
  for (const [k, v] of [['MUST COVER', q.must], ['MUST AVOID', q.avoid], ['REAL EXAMPLES', q.examples], ['FACTS', q.facts]] as const) if (v.length) lines.push(`${k}:\n${bullets(v.map(x => clip(x, 200)))}`);
  doc.modules.forEach((m, mi) => {
    lines.push(`\nMODULE ${mi + 1} [${m.id}]: ${m.title} - ${clip(m.description, 200)}`);
    if (m.objectives.length) lines.push(`  objectives: ${m.objectives.join('; ')}`);
    m.lessons.forEach((l, li) => lines.push(`  LESSON ${mi + 1}.${li + 1} [${l.id}]: ${l.title}\n    summary: ${clip(l.summary, 300)}\n    objectives: ${l.objectives.join('; ')}\n    key points: ${l.keyPoints.join('; ')}\n    mistake: ${clip(l.mistake, 200)}\n    example: ${clip(l.example, 300)}`));
  });
  if (doc.notes.length) lines.push(`\nNOTES:\n${doc.notes.map(n => `- ${n.title}: ${clip(n.text, 600)}`).join('\n')}`);
  if (doc.glossary.length) lines.push(`\nGLOSSARY: ${doc.glossary.map(g => g.term).join(', ')}`);
  let text = lines.join('\n');
  const room = Math.max(0, budget - text.length);
  const withText = resources.filter(r => r.text.trim());
  if (withText.length && room > 400) {
    const per = Math.max(300, Math.floor(room / withText.length) - 30);
    text += `\n\nRESOURCES:\n${withText.map(r => `[${r.id}] ${r.name}${r.note ? ` (${r.note})` : ''}\n${clip(r.text.trim(), per)}`).join('\n\n')}`;
  }
  const names = resources.filter(r => !r.text.trim());
  if (names.length) text += `\n\nRESOURCES WITHOUT READABLE TEXT: ${names.map(r => r.name).join(', ')}`;
  return clip(text, budget);
}

// ---------------------------------------------------------------- creating the course from the discovery
export interface BriefAnswer { lessonId: string; qkey: string; answer: string }

/** The answers the existing course brief expects, so the creator is not asked the same questions again in the video studio. */
export function briefAnswersFrom(doc: DiscoveryDoc, lessonIdByDiscoveryId: Record<string, string>): BriefAnswer[] {
  const b = doc.brief, q = doc.requirements;
  const course: [string, string][] = [
    ['audience', b.audience], ['outcome', b.goal],
    ['level', `${b.level}. ${doc.modules.length ? `The course has ${doc.modules.length} module${doc.modules.length === 1 ? '' : 's'}.` : ''}`.trim()],
    ['tone', b.tone], ['must', bullets(q.must)], ['avoid', bullets(q.avoid)], ['examples', bullets(q.examples)], ['sources', bullets(q.facts)],
  ];
  const out: BriefAnswer[] = course.filter(([, a]) => a.trim()).map(([qkey, answer]) => ({ lessonId: '', qkey, answer }));
  for (const { lesson: l } of lessonsOf(doc)) {
    const id = lessonIdByDiscoveryId[l.id];
    if (!id) continue;
    for (const [qkey, answer] of [['takeaway', bullets(l.keyPoints)], ['mistake', l.mistake], ['example', l.example], ['include', l.include]] as const) if (answer.trim()) out.push({ lessonId: id, qkey, answer });
  }
  return out;
}

/** The first text of a created lesson, from its outline entry. The creator or the AI studio expands it afterwards. */
export function lessonBody(l: DLesson, m: DModule): string {
  const out = [`> ${l.summary || l.title}`];
  if (l.objectives.length) out.push(`## What you will learn\n\n${bullets(l.objectives)}`);
  if (l.keyPoints.length) out.push(`## Key points\n\n${bullets(l.keyPoints)}`);
  if (l.example) out.push(`## Example\n\n${l.example}`);
  if (l.mistake) out.push(`## A common mistake\n\n${l.mistake}`);
  out.push(`*Part of the module "${m.title}". Expand this lesson with the AI studio tab.*`);
  return out.join('\n\n');
}

export function parseJsonLoose(raw: string): any | null {
  try { const m = /\{[\s\S]*\}/.exec(raw); return JSON.parse(m ? m[0] : raw); } catch { return null; }
}

export { str as cleanText, oneLine as cleanLine, list as cleanList };
