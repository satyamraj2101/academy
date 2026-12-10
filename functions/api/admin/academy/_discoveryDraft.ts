// The "draft the outline" request of a course discovery: what the creator may ask for, and how big the outline will be.
// The same rules run in the worker (oracle-runner/src/discovery/shape.mjs); src/test/discoveryDraft.test.ts compares the two on a table of cases.
export const DISCOVERY_JOB = 'discovery_draft';

export const LIMITS = { modules: 12, lessonsPerModule: 15, lessons: 80 } as const;
export const DEPTHS = ['overview', 'standard', 'deep'] as const;
export const APPROACHES = ['concepts', 'hands-on', 'cases'] as const;
export const MODES = ['replace', 'append'] as const;

export interface DraftOptions {
  modules: number; lessonsPerModule: number; lessonMinutes: number; totalHours: number;
  depth: typeof DEPTHS[number]; approach: typeof APPROACHES[number]; mode: typeof MODES[number]; guidance: string; resourceIds: string[];
}
export interface Shape { modules: number; lessonsPerModule: number; lessons: number; minutes: number }

const DEPTH_FACTOR = { overview: 0.6, standard: 1, deep: 1.5 } as const;
const num = (v: unknown, lo: number, hi: number, fallback: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : fallback; };
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Cleans what the screen sent. Unknown values fall back to the defaults; 0 means "decide for me". */
export function cleanOptions(raw: unknown): DraftOptions {
  const r = (raw && typeof raw === 'object' ? raw : {}) as any;
  return {
    modules: num(r.modules, 0, LIMITS.modules, 0),
    lessonsPerModule: num(r.lessonsPerModule, 0, LIMITS.lessonsPerModule, 0),
    lessonMinutes: num(r.lessonMinutes, 3, 30, 8),
    totalHours: Math.min(100, Math.max(0, Math.round((Number(r.totalHours) || 0) * 2) / 2)),
    depth: (DEPTHS as readonly string[]).includes(r.depth) ? r.depth : 'standard',
    approach: (APPROACHES as readonly string[]).includes(r.approach) ? r.approach : 'concepts',
    mode: (MODES as readonly string[]).includes(r.mode) ? r.mode : 'replace',
    guidance: typeof r.guidance === 'string' ? r.guidance.replace(/\s+/g, ' ').trim().slice(0, 1500) : '',
    resourceIds: (Array.isArray(r.resourceIds) ? r.resourceIds : []).filter((x: unknown) => typeof x === 'string' && /^[\w-]{1,80}$/.test(x)).slice(0, 30),
  };
}

/** How many modules and lessons the draft will have. `topicCount` is how many topics the analysed material holds (0 when nothing was analysed). */
export function targetShape(options: unknown, topicCount = 0): Shape {
  const o = cleanOptions(options);
  let modules = o.modules, lpm = o.lessonsPerModule;
  const estimate = () => {
    if (o.totalHours > 0) return clamp(Math.round(o.totalHours * 60 / o.lessonMinutes), 2, LIMITS.lessons);
    const base = topicCount > 0 ? clamp(Math.round(topicCount * 0.9), 3, 60) : 12;
    return clamp(Math.round(base * DEPTH_FACTOR[o.depth]), topicCount > 0 ? 3 : 4, LIMITS.lessons);
  };
  if (modules && lpm) { /* both fixed */ }
  else if (modules) lpm = clamp(Math.ceil(estimate() / modules), 1, LIMITS.lessonsPerModule);
  else if (lpm) modules = clamp(Math.ceil(estimate() / lpm), 1, LIMITS.modules);
  else {
    const total = estimate();
    modules = clamp(Math.round(total / 4), 2, LIMITS.modules);
    lpm = clamp(Math.ceil(total / modules), 1, LIMITS.lessonsPerModule);
  }
  while (modules * lpm > LIMITS.lessons && lpm > 1) lpm--;
  while (modules * lpm > LIMITS.lessons && modules > 1) modules--;
  return { modules, lessonsPerModule: lpm, lessons: modules * lpm, minutes: modules * lpm * o.lessonMinutes };
}
