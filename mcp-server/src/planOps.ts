// Small edits to a course plan (a discovery document): each one reads the outline it was given and returns a new one. The same rules the screens use:
// ids stay, links to the real course (moduleId, lessonId) stay, and nothing is removed unless asked. Pure, so every rule is tested.

export type Json = Record<string, any>;
export interface PlanDoc { brief: Json; requirements: Json; modules: Json[]; notes: Json[]; glossary: Json[]; [k: string]: any }

const rnd = () => Math.random().toString(36).slice(2, 10).padEnd(8, '0');
export const newId = (prefix: string) => `${prefix}_${rnd()}`;

export const blankLesson = (title: string, extra: Json = {}): Json => ({ id: newId('les'), title, summary: '', objectives: [], keyPoints: [], mistake: '', example: '', include: '', notes: '', resourceIds: [], ...extra });
export const blankModule = (title: string, extra: Json = {}): Json => ({ id: newId('mod'), title, description: '', objectives: [], lessons: [], ...extra });

export type Op =
  | { op: 'add_module'; title: string; description?: string; objectives?: string[]; at?: number; want_quiz?: boolean }
  | { op: 'update_module'; module: string; title?: string; description?: string; objectives?: string[]; want_quiz?: boolean }
  | { op: 'remove_module'; module: string }
  | { op: 'move_module'; module: string; to: number }
  | { op: 'add_lesson'; module: string; title: string; summary?: string; objectives?: string[]; key_points?: string[]; example?: string; mistake?: string; notes?: string; at?: number; want_video?: boolean; want_assignment?: boolean }
  | { op: 'update_lesson'; lesson: string; title?: string; summary?: string; objectives?: string[]; key_points?: string[]; example?: string; mistake?: string; include?: string; notes?: string; want_video?: boolean; want_assignment?: boolean }
  | { op: 'remove_lesson'; lesson: string }
  | { op: 'move_lesson'; lesson: string; module?: string; to?: number };

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
/** Finds a module by id or, failing that, by exactly its title (case ignored). */
export const findModule = (d: PlanDoc, ref: string) => d.modules.findIndex(m => m.id === ref || m.moduleId === ref) >= 0 ? d.modules.findIndex(m => m.id === ref || m.moduleId === ref) : d.modules.findIndex(m => String(m.title).trim().toLowerCase() === String(ref).trim().toLowerCase());
export function findLesson(d: PlanDoc, ref: string): { mi: number; li: number } | null {
  for (let mi = 0; mi < d.modules.length; mi++) { const li = d.modules[mi].lessons.findIndex((l: Json) => l.id === ref || l.lessonId === ref); if (li >= 0) return { mi, li }; }
  for (let mi = 0; mi < d.modules.length; mi++) { const li = d.modules[mi].lessons.findIndex((l: Json) => String(l.title).trim().toLowerCase() === String(ref).trim().toLowerCase()); if (li >= 0) return { mi, li }; }
  return null;
}
const at = <T,>(arr: T[], item: T, pos?: number) => { const i = pos === undefined ? arr.length : Math.max(0, Math.min(arr.length, Math.round(pos))); arr.splice(i, 0, item); };
const set = (o: Json, k: string, v: unknown) => { if (v !== undefined) o[k] = v; };

/** Applies the edits in order. A bad reference stops everything with a sentence naming it; the input is never changed. */
export function applyOps(doc: PlanDoc, ops: Op[]): { doc: PlanDoc; log: string[] } {
  const d = clone(doc), log: string[] = [];
  for (const [n, o] of ops.entries()) {
    const fail = (m: string): never => { throw new Error(`Edit ${n + 1} (${o.op}): ${m}`); };
    switch (o.op) {
      case 'add_module': { const m = blankModule(o.title, { description: o.description || '', objectives: o.objectives || [], ...(o.want_quiz !== undefined ? { wantQuiz: o.want_quiz } : {}) }); at(d.modules, m, o.at); log.push(`added module "${o.title}"`); break; }
      case 'update_module': {
        const i = findModule(d, o.module); if (i < 0) fail(`there is no module "${o.module}"`);
        const m = d.modules[i]; set(m, 'title', o.title); set(m, 'description', o.description); set(m, 'objectives', o.objectives); set(m, 'wantQuiz', o.want_quiz); log.push(`changed module "${m.title}"`); break;
      }
      case 'remove_module': { const i = findModule(d, o.module); if (i < 0) fail(`there is no module "${o.module}"`); log.push(`removed module "${d.modules[i].title}" and its ${d.modules[i].lessons.length} lessons from the plan`); d.modules.splice(i, 1); break; }
      case 'move_module': { const i = findModule(d, o.module); if (i < 0) fail(`there is no module "${o.module}"`); const [m] = d.modules.splice(i, 1); at(d.modules, m, o.to); log.push(`moved module "${m.title}"`); break; }
      case 'add_lesson': {
        const i = findModule(d, o.module); if (i < 0) fail(`there is no module "${o.module}"`);
        const l = blankLesson(o.title, { summary: o.summary || '', objectives: o.objectives || [], keyPoints: o.key_points || [], example: o.example || '', mistake: o.mistake || '', notes: o.notes || '', ...(o.want_video !== undefined ? { wantVideo: o.want_video } : {}), ...(o.want_assignment !== undefined ? { wantAssignment: o.want_assignment } : {}) });
        at(d.modules[i].lessons, l, o.at); log.push(`added lesson "${o.title}" to "${d.modules[i].title}"`); break;
      }
      case 'update_lesson': {
        const f = findLesson(d, o.lesson); if (!f) fail(`there is no lesson "${o.lesson}"`);
        const l = d.modules[f!.mi].lessons[f!.li];
        set(l, 'title', o.title); set(l, 'summary', o.summary); set(l, 'objectives', o.objectives); set(l, 'keyPoints', o.key_points); set(l, 'example', o.example); set(l, 'mistake', o.mistake); set(l, 'include', o.include); set(l, 'notes', o.notes); set(l, 'wantVideo', o.want_video); set(l, 'wantAssignment', o.want_assignment);
        log.push(`changed lesson "${l.title}"`); break;
      }
      case 'remove_lesson': { const f = findLesson(d, o.lesson); if (!f) fail(`there is no lesson "${o.lesson}"`); const [l] = d.modules[f!.mi].lessons.splice(f!.li, 1); log.push(`removed lesson "${l.title}" from the plan`); break; }
      case 'move_lesson': {
        const f = findLesson(d, o.lesson); if (!f) fail(`there is no lesson "${o.lesson}"`);
        const to = o.module !== undefined ? findModule(d, o.module) : f!.mi; if (to < 0) fail(`there is no module "${o.module}"`);
        const [l] = d.modules[f!.mi].lessons.splice(f!.li, 1); at(d.modules[to].lessons, l, o.to); log.push(`moved lesson "${l.title}"`); break;
      }
    }
  }
  return { doc: d, log };
}

/** What a drafted outline (the engine's proposal) becomes in the plan. Replace keeps the links of a module or lesson with the same title. */
export function applyDraft(doc: PlanDoc, proposal: { modules: Json[]; glossary?: Json[] }, opts: { mode: 'replace' | 'append'; moduleIds?: string[]; addGlossary?: boolean }): PlanDoc {
  const d = clone(doc);
  const picked: Json[] = proposal.modules.filter(m => !opts.moduleIds || opts.moduleIds.includes(m.id)).map((m): Json => ({ ...m, lessons: (m.lessons || []).map(({ minutes: _x, ...l }: Json) => l) }));
  const norm = (t: string) => String(t).trim().toLowerCase().replace(/\s+/g, ' ');
  if (opts.mode === 'append') d.modules = [...d.modules, ...picked];
  else {
    const used = new Set<string>(), byTitle = new Map(d.modules.map(m => [norm(m.title), m]));
    d.modules = picked.map(m => {
      const o = byTitle.get(norm(m.title)), ol = new Map((o?.lessons || []).map((l: Json) => [norm(l.title), l]));
      const lessons = m.lessons.map((l: Json) => { const x: any = ol.get(norm(l.title)); if (!x?.lessonId || used.has(x.lessonId)) return l; used.add(x.lessonId); return { ...l, lessonId: x.lessonId, ...(x.wantVideo !== undefined ? { wantVideo: x.wantVideo } : {}), ...(x.wantAssignment !== undefined ? { wantAssignment: x.wantAssignment } : {}) }; });
      if (!o?.moduleId || used.has(o.moduleId)) return { ...m, lessons };
      used.add(o.moduleId); return { ...m, lessons, moduleId: o.moduleId, ...(o.wantQuiz !== undefined ? { wantQuiz: o.wantQuiz } : {}) };
    });
  }
  if (opts.addGlossary && proposal.glossary?.length) {
    const known = new Set(d.glossary.map(g => norm(g.term)));
    d.glossary = [...d.glossary, ...proposal.glossary.filter(g => !known.has(norm(g.term)))];
  }
  return d;
}
