// Course memory (M1-M7): what the AI is told before it writes or reviews a lesson, so it knows what was rejected and what the course always follows.
// Pure functions only; course-memory.ts and lesson-record.ts collect the rows. The text built here reaches the script writer and the reviewers (N6).

export const REASONS = [
  { key: 'wrong_facts', label: 'Wrong or invented facts', rule: 'State only facts that are in the lesson material. Never invent facts, numbers, names or examples.' },
  { key: 'legal_advice', label: 'Sounds like legal advice', rule: 'Never state law as advice or as certain fact, and never invent a case, a clause or a statute. Say what a clause usually does, not what the law requires.' },
  { key: 'unclear', label: 'Hard to follow', rule: 'Use plain words and short sentences, one idea at a time, and explain every term the first time it appears.' },
  { key: 'repeats', label: 'Repeats itself', rule: 'Do not repeat an idea or an opening that an earlier scene already used.' },
  { key: 'off_topic', label: 'Off the lesson', rule: 'Stay on what the lesson plan says. Do not add topics the plan does not list.' },
  { key: 'too_long', label: 'Too long', rule: 'Keep scenes short and the whole video near the planned length.' },
  { key: 'too_thin', label: 'Too thin', rule: 'Teach every key point of the lesson plan in enough detail for a beginner to use it.' },
  { key: 'order', label: 'Wrong order', rule: 'Never use or ask about a term before it has been taught.' },
  { key: 'quiz', label: 'Quiz problem', rule: 'A quiz question must test only what the video taught, and must not give away the answer.' },
  { key: 'tone', label: 'Tone is off', rule: 'Keep the tone warm and practical, with no hype and no sales talk.' },
] as const;
export type ReasonKey = typeof REASONS[number]['key'];
const KEYS = new Set<string>(REASONS.map(r => r.key));
export const reasonLabel = (k: string) => REASONS.find(r => r.key === k)?.label || k;

/** Reason keys from a request: known keys only, no repeats, at most 4. */
export function cleanTags(v: unknown): ReasonKey[] {
  return [...new Set((Array.isArray(v) ? v : []).filter((x): x is ReasonKey => typeof x === 'string' && KEYS.has(x)))].slice(0, 4);
}

export interface Rejection { id?: string; lessonId: string; lessonTitle?: string; draftId?: string | null; tags: string[]; note: string; by?: string | null; at: string }
export interface Rule { id: string; text: string; tag: string; source: string; status: string }

/** M3: the same reason given for two different lessons becomes a suggested rule. A person decides; nothing is added by itself (M5). */
export function suggestRules(rejections: Rejection[], rules: Pick<Rule, 'tag' | 'status'>[]): { tag: string; label: string; text: string; lessons: string[]; times: number }[] {
  const covered = new Set(rules.filter(r => r.status === 'active' && r.tag).map(r => r.tag));
  const by = new Map<string, Set<string>>(), times = new Map<string, number>();
  for (const r of rejections) for (const t of r.tags) {
    if (!KEYS.has(t) || covered.has(t)) continue;
    (by.get(t) || by.set(t, new Set()).get(t)!).add(r.lessonTitle || r.lessonId);
    times.set(t, (times.get(t) || 0) + 1);
  }
  return REASONS.filter(r => (by.get(r.key)?.size || 0) >= 2).map(r => ({ tag: r.key, label: r.label, text: r.rule, lessons: [...by.get(r.key)!].slice(0, 6), times: times.get(r.key) || 0 }));
}

export interface MemoryPack { text: string; rules: string[]; rejections: string[]; place: string }

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
export const BUDGET = { place: 400, rules: 1600, rejections: 1600 };

/**
 * M4: the context the writer and the reviewers get, in priority order and within a size limit: where the lesson sits in the plan, the course rules,
 * then what was rejected for THIS lesson before (newest first). The brief and the lesson material are added by the writer itself.
 */
export function memoryPack(opts: { rules: Pick<Rule, 'text' | 'status'>[]; rejections: Rejection[]; place?: { module?: string; before?: string; after?: string } }): MemoryPack {
  const place = opts.place ? clip([opts.place.module && `Module: ${opts.place.module}.`, opts.place.before && `The lesson before it is "${opts.place.before}".`, opts.place.after && `The lesson after it is "${opts.place.after}".`].filter(Boolean).join(' '), BUDGET.place) : '';
  const rules: string[] = []; let used = 0;
  for (const r of opts.rules.filter(x => x.status === 'active')) { const t = clip(r.text.trim(), 300); if (!t || used + t.length > BUDGET.rules) continue; rules.push(t); used += t.length; }
  const rejections: string[] = []; used = 0;
  for (const r of [...opts.rejections].sort((a, b) => b.at.localeCompare(a.at))) {
    const why = [...r.tags.map(reasonLabel), r.note.trim() && `"${clip(r.note.trim().replace(/\s+/g, ' '), 300)}"`].filter(Boolean).join('; ');
    if (!why) continue;
    const line = `An earlier script for this lesson was rejected: ${why}.`;
    if (used + line.length > BUDGET.rejections) break;
    rejections.push(line); used += line.length;
  }
  const parts: string[] = [];
  if (rules.length) parts.push(`COURSE RULES (always follow):\n${rules.map(r => `- ${r}`).join('\n')}`);
  if (rejections.length) parts.push(`DO NOT REPEAT THESE MISTAKES (people rejected earlier scripts for this lesson):\n${rejections.map(r => `- ${r}`).join('\n')}`);
  if (place) parts.push(`PLACE IN THE COURSE: ${place}`);
  return { text: parts.join('\n\n'), rules, rejections, place };
}

/** M1: one readable timeline per lesson from many sources, newest first. */
export interface TimelineEvent { at: string; kind: 'plan' | 'text' | 'script' | 'video' | 'review' | 'feedback' | 'rejection' | 'override'; who: string; what: string; why?: string }
export function mergeTimeline(events: TimelineEvent[], limit = 80): TimelineEvent[] {
  return [...events].filter(e => e.at).sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}

/** M7: learner feedback that says something is wrong or unclear opens a rework item. */
export const REWORK_CATEGORIES = new Set(['wrong', 'unclear', 'typo', 'audio_video']);
export const needsRework = (category: string, status: string) => REWORK_CATEGORIES.has(category) && status === 'new';
