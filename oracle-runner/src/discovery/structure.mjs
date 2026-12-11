// The document's OWN structure: its modules (or chapters, units, parts) and the lessons inside them, read from headings. A course made from a
// document that is already organised should have that organisation, not a size worked out from a topic count. No AI here.
import { LIMITS } from './shape.mjs';
import { lessonFields, numberedUnits } from './units.mjs';

const MD = /^(#{1,5})\s+(.+?)\s*#*$/;
const NAMED = /^(module|unit|chapter|part|week|section|lesson|topic)\s+(\d{1,2}|[ivxl]{1,5})\b\s*[:.\-–—)]?\s*(.*)$/i;
const NUMBERED = /^(\d{1,2}(?:\.\d{1,2}){1,2})\.?\s+([A-Z].{2,90}?)$/;
const SKIP = /^(table of contents|contents|index|references|bibliography|glossary|appendix.*|about (this|the) (document|author)|revision history|copyright.*)$/i;
const tidy = (s) => String(s).replace(/[*_`]/g, '').replace(/\.{3,}\s*\d+\s*$/, '').replace(/\s+/g, ' ').trim().slice(0, 160);

/** The headings of one text as [{ level, title }], in order, each once. */
export function headingsOf(text) {
  const found = [];
  for (const raw of String(text || '').split('\n')) {
    const s = raw.trim();
    if (!s || s.length > 140) continue;
    const md = MD.exec(s);
    const body = md ? md[2] : s.replace(/^\*\*(.+)\*\*$/, '$1');
    const named = NAMED.exec(body), num = NUMBERED.exec(body);
    let level, kind;
    if (named) { kind = 'named'; level = /^(lesson|topic)$/i.test(named[1]) ? 2 : 1; }
    else if (num && !/[.;,:]$/.test(num[2])) { kind = 'num'; level = num[1].split('.').length; }
    else if (md) { kind = 'md'; level = md[1].length; }
    else continue;
    const title = tidy(named ? named[3] || body : num ? num[2] : body);
    if (title && !SKIP.test(title)) found.push({ level, kind, title });
  }
  // a table of contents repeats every heading: keep each one once, at its first place
  const seen = new Set();
  return found.filter(h => { const k = `${h.level}|${h.title.toLowerCase()}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

/** One document as modules with lessons, or null when it has no usable structure. */
export function outlineFrom(text) {
  let hs = headingsOf(text);
  // "Module 2" and "2.1 Title" say more about the course than the file's heading sizes do
  const explicit = hs.filter(h => h.kind !== 'md');
  if (explicit.length >= 3) hs = explicit;
  if (hs.length < 3) return null;
  const levels = [...new Set(hs.map(h => h.level))].sort();
  // the top level that actually repeats is the module level (a single "# Title" above everything is the document's name)
  const top = levels.find(l => hs.filter(h => h.level === l).length >= 2);
  if (top === undefined) return null;
  const below = levels.find(l => l > top && hs.some(h => h.level === l));
  const modules = [];
  for (const h of hs) {
    if (h.level === top) modules.push({ title: h.title, lessons: [] });
    else if (h.level === below && modules.length) modules[modules.length - 1].lessons.push(h.title);
  }
  // one level only: these are the lessons; modules are grouped later
  if (below === undefined) return { modules: [], lessons: modules.map(m => m.title) };
  return { modules: modules.filter(m => m.lessons.length), lessons: modules.flatMap(m => m.lessons) };
}

/** The structure of all the documents together, or null. */
export function documentOutline(resources) {
  // a document that numbers its units is followed exactly; the others are read from their headings and guide the planner
  const numbered = resources.flatMap(r => (numberedUnits(r.text) || []).map(u => ({ ...u, from: r.name, resourceId: r.id })));
  if (numbered.length) {
    return {
      exact: true,
      modules: numbered.map(u => ({ title: u.title, description: u.description, objectives: u.objectives, from: u.from, resourceId: u.resourceId, items: u.lessons, lessons: u.lessons.map(l => l.title) })),
      lessons: numbered.flatMap(u => u.lessons.map(l => l.title)),
    };
  }
  const all = resources.map(r => ({ name: r.name, o: outlineFrom(r.text) })).filter(x => x.o && x.o.lessons.length >= 3);
  if (!all.length) return null;
  return { modules: all.flatMap(x => x.o.modules.map(m => ({ ...m, from: x.name }))), lessons: all.flatMap(x => x.o.lessons) };
}

/**
 * The size of the course when the creator fixed no size: the document's own. A deep course is never smaller than the plain estimate;
 * an overview is meant to be shorter than the document, so it keeps the estimate.
 */
export function shapeFromDocument(base, outline, options) {
  if (!outline || options.modules || options.lessonsPerModule || options.totalHours || options.depth === 'overview') return base;
  let lessons = Math.min(LIMITS.lessons, outline.lessons.length);
  if (options.depth === 'deep' && !outline.exact) lessons = Math.max(lessons, base.lessons);
  const modules = Math.max(1, Math.min(LIMITS.modules, outline.modules.length || Math.round(lessons / 4) || 1));
  lessons = Math.min(Math.max(lessons, modules), modules * LIMITS.lessonsPerModule);
  return { modules, lessonsPerModule: Math.ceil(lessons / modules), lessons, minutes: lessons * options.lessonMinutes, fromDocument: true };
}

/** An exactly numbered document as the plan itself: no model decides how many modules or lessons there are. */
export function planFromOutline(outline) {
  return {
    title: '',
    modules: outline.modules.slice(0, LIMITS.modules).map(m => ({
      title: m.title, description: m.description || '', objectives: m.objectives || [],
      lessons: m.items.slice(0, LIMITS.lessonsPerModule).map(l => ({
        title: l.title, summary: l.fields.summary, minutes: 0, covers: [], gap: '',
        sources: m.resourceId ? [{ resource: m.resourceId, section: `${l.number} ${l.title}` }] : [],
        doc: l.fields, source: l.source,
      })),
    })),
  };
}

/** The structure as lines for the planner. */
export function outlineText(outline, budget = 6000) {
  if (!outline) return '';
  const t = outline.modules.length
    ? outline.modules.map((m, i) => `${i + 1}. ${m.title}\n${m.lessons.map(l => `   - ${l}`).join('\n')}`).join('\n')
    : outline.lessons.map(l => `- ${l}`).join('\n');
  return t.slice(0, budget);
}
