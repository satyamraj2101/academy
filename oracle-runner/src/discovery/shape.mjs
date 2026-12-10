// How big a drafted outline should be, from what the creator said they want. No AI here: pure arithmetic, so it can be shown on the
// screen before the draft starts and checked in tests. The same rules are mirrored in functions/api/admin/academy/_discoveryDraft.ts
// (a test compares the two on a table of cases, so they cannot drift apart).

export const LIMITS = { modules: 12, lessonsPerModule: 15, lessons: 80 };
export const DEPTHS = ['overview', 'standard', 'deep'];
export const APPROACHES = ['concepts', 'hands-on', 'cases'];
export const MODES = ['replace', 'append'];
const DEPTH_FACTOR = { overview: 0.6, standard: 1, deep: 1.5 };

const num = (v, lo, hi, fallback) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : fallback; };
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

/** Cleans what the screen sent. Unknown values fall back to the defaults; 0 means "decide for me". */
export function cleanOptions(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    modules: num(r.modules, 0, LIMITS.modules, 0),
    lessonsPerModule: num(r.lessonsPerModule, 0, LIMITS.lessonsPerModule, 0),
    lessonMinutes: num(r.lessonMinutes, 3, 30, 8),
    totalHours: Math.min(100, Math.max(0, Math.round((Number(r.totalHours) || 0) * 2) / 2)),
    depth: DEPTHS.includes(r.depth) ? r.depth : 'standard',
    approach: APPROACHES.includes(r.approach) ? r.approach : 'concepts',
    mode: MODES.includes(r.mode) ? r.mode : 'replace',
    guidance: typeof r.guidance === 'string' ? r.guidance.replace(/\s+/g, ' ').trim().slice(0, 1500) : '',
    resourceIds: (Array.isArray(r.resourceIds) ? r.resourceIds : []).filter(x => typeof x === 'string' && /^[\w-]{1,80}$/.test(x)).slice(0, 30),
  };
}

/**
 * The size of the outline: how many modules, lessons in each, and the teaching time. `topicCount` is how many separate topics the analysed
 * material holds (0 when nothing was analysed). What the creator fixed is kept; the rest is worked out from the time, then from the material.
 */
export function targetShape(options, topicCount = 0) {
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
