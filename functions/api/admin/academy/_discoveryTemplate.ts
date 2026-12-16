// The discovery template (D1 to D14): one versioned markdown file that an outside AI (ChatGPT, Gemini, an MCP client) can fill in, the schema that says
// what every field holds, and the way a filled copy comes back: checked field by field, shown as a preview, and turned into a proposal (never written
// straight into the plan). Sections a filling AI adds that have no field yet wait in a pending tray with a fit report until an admin decides.
// Pure functions only (no database, no network): discovery-template.ts stores and serves them, the screens and the MCP tools show them.
import { LEVELS, LIMITS, CUSTOM_KEY, MAX_CUSTOM, cleanDoc, newId, parseList, type DiscoveryDoc, type DLesson, type DModule } from './_discovery';

/** The template's first version. Every permanent section an admin adds raises it by one (D11), so the current version is BASE + sections. */
export const TEMPLATE_BASE = 1;
export const MARKER = 'spotclm-academy discovery template';

/** A permanent section an admin added (D11). Its value lives in the plan under its key. */
export interface TemplateSection { key: string; title: string; help: string; version: number }
export const templateVersion = (sections: TemplateSection[]) => TEMPLATE_BASE + sections.length;

// ---------------------------------------------------------------- the schema (D1)
type FieldSpec = { type: 'text' | 'line' | 'list' | 'yesno' | 'choice'; label: string; help: string; required?: boolean; values?: readonly string[] };
export const BRIEF_SPEC: Record<string, FieldSpec> = {
  topic: { type: 'line', label: 'Topic', help: 'What the course is about, at least two words.', required: true },
  audience: { type: 'line', label: 'Audience', help: 'Who it is for, in a short sentence.', required: true },
  level: { type: 'choice', label: 'Level', help: 'One of the allowed values.', required: true, values: LEVELS },
  goal: { type: 'text', label: 'Goal', help: 'What a learner can do after the course, in at least six words.', required: true },
  duration: { type: 'line', label: 'Duration', help: 'For example "4 weeks".' },
  tone: { type: 'line', label: 'Tone', help: 'How the course speaks, in a few words.' },
};
export const REQ_SPEC: Record<string, FieldSpec> = {
  must: { type: 'list', label: 'Must include', help: 'Things the course must cover, one per line.' },
  avoid: { type: 'list', label: 'Must avoid', help: 'Things to keep out, one per line.' },
  examples: { type: 'list', label: 'Real examples', help: 'Examples to use, one per line.' },
  facts: { type: 'list', label: 'Facts to rely on', help: 'Facts, names and numbers the course may use. Nothing else is invented.' },
};
export const MODULE_SPEC: Record<string, FieldSpec> = {
  description: { type: 'text', label: 'Description', help: 'What the module covers.' },
  objectives: { type: 'list', label: 'Objectives', help: 'What a learner can do after the module, one per line, each starting with a verb.' },
  wantQuiz: { type: 'yesno', label: 'Quiz', help: 'yes or no: the module ends with a quiz.' },
};
export const LESSON_SPEC: Record<string, FieldSpec> = {
  summary: { type: 'text', label: 'Summary', help: 'One or two sentences.', required: true },
  objectives: { type: 'list', label: 'Objectives', help: 'One per line, each starting with a verb.', required: true },
  keyPoints: { type: 'list', label: 'Key points', help: 'Two to five, one per line.', required: true },
  mistake: { type: 'text', label: 'Common mistake', help: 'The mistake learners make most often.' },
  example: { type: 'text', label: 'Example', help: 'One concrete example.' },
  include: { type: 'text', label: 'Must include or leave out', help: 'Anything this lesson must or must not say.' },
  notes: { type: 'text', label: 'Notes', help: 'Notes for the writer, such as "New terms: ...".' },
  wantVideo: { type: 'yesno', label: 'Video', help: 'yes or no: the lesson gets a video.' },
  wantAssignment: { type: 'yesno', label: 'Assignment', help: 'yes or no: the lesson gets an assignment.' },
};

/** A "max" entry only for a real limit: modules have none (Infinity would turn into null in JSON). */
const maxOf = (n: number) => (Number.isFinite(n) ? { max: n } : {});

/** The schema as JSON (D1, D2): every field, its type and its allowed values, with the template's version and the permanent sections. */
export function templateSchema(sections: TemplateSection[]) {
  const spec = (o: Record<string, FieldSpec>) => Object.fromEntries(Object.entries(o).map(([k, f]) => [k, { heading: f.label, type: f.type, help: f.help, required: !!f.required, ...(f.values ? { values: [...f.values] } : {}) }]));
  return {
    name: MARKER, version: templateVersion(sections),
    layout: 'One markdown file. "## " headings are parts, "### " headings are fields or lessons, "#### " headings are lesson fields. A module or lesson starts with an "id:" line; leave it out for a new one.',
    types: { line: 'one line of text', text: 'one or more paragraphs', list: 'one item per line, each starting with "- "', yesno: 'yes or no', choice: 'one of the listed values' },
    brief: spec(BRIEF_SPEC), requirements: spec(REQ_SPEC),
    module: { heading: '## Module: <title>', idLine: 'id: <module id>', fields: spec(MODULE_SPEC), ...maxOf(LIMITS.modules) },
    lesson: { heading: '### Lesson: <title>', idLine: 'id: <lesson id>', fields: spec(LESSON_SPEC), maxPerModule: LIMITS.lessonsPerModule, max: LIMITS.lessons },
    note: { heading: '## Note: <title>', idLine: 'id: <note id>', body: 'text' },
    glossary: { heading: '## Glossary', item: '- <term>: <definition>', max: LIMITS.glossary },
    sections: sections.map(s => ({ heading: `## Section: ${s.title}`, idLine: `key: ${s.key}`, type: 'text', help: s.help, addedInVersion: s.version })),
    extras: { heading: '## Extra sections', item: '### Extra: <name>', lines: { 'Reason:': 'why this section is needed, in one line', 'Fit:': 'optional: what in the course site it could map to' }, body: 'the content' },
  };
}

// ---------------------------------------------------------------- writing it out (D2, D3, D7)
/** Lines inside a text field that start with "#" would read as a heading, so they are written with a backslash in front and read back without it. */
const esc = (t: string) => t.split('\n').map(l => (/^\s*(#|\\|id:|key:|Reason:|Fit:|```|<!--)/i.test(l) ? `\\${l}` : l)).join('\n');
const unesc = (t: string) => t.split('\n').map(l => l.replace(/^\\/, '')).join('\n');
const yn = (v: boolean) => (v ? 'yes' : 'no');
const listOut = (a: string[]) => a.map(x => `- ${x}`).join('\n');

export const FILL_INSTRUCTIONS = `> How to fill this in (for a person or an AI). Keep every heading exactly as written: "## " parts, "### " fields and lessons, "#### " lesson fields.
> Never change an "id:" or "key:" line. To add a module or lesson, copy its block and leave the id line out. To remove one, delete its block (the person importing decides whether removals are applied).
> Lists take one item per line, starting with "- ". Level is one of: ${LEVELS.join(', ')}. Yes-or-no fields take yes or no.
> Do not invent facts, numbers or names. A question for the course creator goes in a note.
> If something important has no heading here, add it under "## Extra sections" as "### Extra: <name>" with a "Reason:" line. Any other new heading is not read.
> Write plain sentences: no marketing language, no exclamation marks.`;

export interface TemplateMeta { title: string; discoveryId: string; exportedAt: string; planVersion: number | null }

/** The plan as one template file (D7: brought straight back in, it shows no changes), or a blank copy when doc is null (D3). */
export function templateMarkdown(doc: DiscoveryDoc | null, sections: TemplateSection[], meta: TemplateMeta): string {
  const d = doc || cleanDoc({ modules: [{ title: 'Module title', lessons: [{ title: 'Lesson title' }] }] }).doc;
  const blank = !doc;
  const out: string[] = [`<!-- ${MARKER} -->`, `# ${meta.title || 'Course plan'}`, '', `Template version: ${templateVersion(sections)}`];
  if (!blank) out.push(`Plan: ${meta.discoveryId}`, `Plan version: ${meta.planVersion ?? ''}`);
  out.push(`Exported: ${meta.exportedAt}`, '', FILL_INSTRUCTIONS, '');
  const field = (lvl: string, label: string, body: string) => { out.push(`${lvl} ${label}`, body, ''); };

  out.push('## Brief', '');
  for (const [k, f] of Object.entries(BRIEF_SPEC)) field('###', f.label, esc(String((d.brief as any)[k] || '')) || (blank && f.values ? f.values[0] : ''));
  out.push('## Requirements', '');
  for (const [k, f] of Object.entries(REQ_SPEC)) field('###', f.label, listOut((d.requirements as any)[k] || []));

  for (const m of d.modules) {
    out.push(`## Module: ${m.title}`);
    if (!blank) out.push(`id: ${m.id}`);
    out.push('');
    field('###', MODULE_SPEC.description.label, esc(m.description));
    field('###', MODULE_SPEC.objectives.label, listOut(m.objectives));
    field('###', MODULE_SPEC.wantQuiz.label, yn(m.wantQuiz !== false));
    for (const l of m.lessons) {
      out.push(`### Lesson: ${l.title}`);
      if (!blank) out.push(`id: ${l.id}`);
      out.push('');
      for (const [k, f] of Object.entries(LESSON_SPEC)) {
        const v = (l as any)[k];
        field('####', f.label, f.type === 'list' ? listOut(v || []) : k === 'wantVideo' ? yn(v !== false) : k === 'wantAssignment' ? yn(v === true) : esc(String(v || '')));
      }
    }
  }
  for (const n of d.notes) { out.push(`## Note: ${n.title}`, `id: ${n.id}`, '', esc(n.text), ''); }
  out.push('## Glossary', listOut(d.glossary.map(g => `${g.term}: ${g.definition.replace(/\s*\n\s*/g, ' ')}`)), '');
  for (const s of sections) out.push(`## Section: ${s.title}`, `key: ${s.key}`, '', blank ? '' : esc(d.custom?.[s.key] || ''), '');
  out.push('## Extra sections', '', '<!-- Add "### Extra: <name>" blocks here, each with a "Reason:" line, an optional "Fit:" line, then the content. -->', '');
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

// ---------------------------------------------------------------- reading a filled copy (D5, D8, D9, D12)
export interface Extra { name: string; reason: string; fit: string; content: string }
export interface Problem { where: string; why: string }
export interface ParsedTemplate {
  version: number | null;
  /** Refused before anything is read (D8): a newer or unknown version, or not a template at all. */
  refused?: string;
  notes: string[];
  missing: string[];
  invalid: Problem[];
  extras: Extra[];
  /** What the file says, by part. A field left out entirely is undefined (it keeps the plan's value); a field that is there but empty clears it. */
  brief: Record<string, string | undefined>;
  requirements: Record<string, string[] | undefined>;
  modules: { id: string | null; title: string; fields: Record<string, unknown>; lessons: { id: string | null; title: string; fields: Record<string, unknown> }[] }[];
  notesItems: { id: string | null; title: string; text: string }[];
  glossary: { term: string; definition: string }[] | undefined;
  custom: Record<string, string>;
  planId: string | null;
}

interface Block { level: number; title: string; lines: string[] }
function blocks(text: string): { head: string[]; list: Block[] } {
  const list: Block[] = []; const head: string[] = [];
  let cur: Block | null = null, fence = false, comment = false;
  for (const raw of text.replace(/\r\n?/g, '\n').replace(/^﻿/, '').split('\n')) {
    if (/^```/.test(raw)) fence = !fence;
    if (!fence && /^\s*<!--/.test(raw) && !/-->/.test(raw)) { comment = true; continue; }
    if (comment) { if (/-->/.test(raw)) comment = false; continue; }
    if (!fence && /^\s*<!--.*-->\s*$/.test(raw)) continue;
    // a heading is short; a very long line is text (and the pattern below is not run on it, so a huge line cannot stall the parser)
    const h = !fence && raw.length <= 300 && raw.startsWith('#') ? /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(raw) : null;
    if (h) { if (cur) list.push(cur); cur = { level: h[1].length, title: h[2].trim(), lines: [] }; continue; }
    (cur ? cur.lines : head).push(raw);
  }
  if (cur) list.push(cur);
  return { head, list };
}
const body = (b: Block) => unesc(b.lines.join('\n')).trim();
const idLine = (b: Block, name = 'id') => { const i = b.lines.findIndex(l => new RegExp(`^\\s*${name}:\\s*`, 'i').test(l)); if (i < 0) return { id: null as string | null, rest: b }; const id = b.lines[i].replace(new RegExp(`^\\s*${name}:\\s*`, 'i'), '').trim(); return { id: id || null, rest: { ...b, lines: b.lines.filter((_, j) => j !== i) } }; };
const byLabel = (spec: Record<string, FieldSpec>) => new Map(Object.entries(spec).map(([k, f]) => [f.label.toLowerCase(), k]));
const ID = /^[\w-]{1,80}$/;

function readField(f: FieldSpec, text: string, where: string, invalid: Problem[]): unknown {
  if (f.type === 'list') return parseList(text);
  if (f.type === 'yesno') { if (!text) return undefined; const v = text.trim().toLowerCase(); if (v === 'yes' || v === 'no') return v === 'yes'; invalid.push({ where, why: `must be yes or no, not "${text.slice(0, 40)}"` }); return undefined; }
  if (f.type === 'choice') {
    const v = text.trim(); if (!v) return '';
    const hit = f.values!.find(x => x.toLowerCase() === v.toLowerCase());
    if (!hit) { invalid.push({ where, why: `must be one of ${f.values!.join(', ')}, not "${v.slice(0, 40)}"` }); return undefined; }
    return hit;
  }
  return f.type === 'line' ? text.replace(/\s*\n\s*/g, ' ') : text;
}

/** Reads a filled copy. Nothing here knows the plan: ids are only collected, and mergeTemplate decides what is new. */
export function parseTemplate(text: string, sections: TemplateSection[]): ParsedTemplate {
  const p: ParsedTemplate = { version: null, notes: [], missing: [], invalid: [], extras: [], brief: {}, requirements: {}, modules: [], notesItems: [], glossary: undefined, custom: {}, planId: null };
  const { head, list } = blocks(text);
  const all = [...head, ...(list[0]?.lines || [])].join('\n');
  const vm = /^\s*Template version:\s*(\S+)/im.exec(all);
  const current = templateVersion(sections);
  if (!text.includes(MARKER) && !vm) { p.refused = 'This is not a discovery template. Download a blank or filled copy and fill that in.'; return p; }
  const v = vm ? Number(vm[1]) : NaN;
  if (!Number.isInteger(v) || v < 1) { p.refused = `The template version "${vm ? vm[1] : '(missing)'}" is not one this site knows. Download a new copy.`; return p; }
  if (v > current) { p.refused = `This copy is template version ${v}, newer than this site's version ${current}. Download a new copy from this site.`; return p; }
  p.version = v;
  if (v < current) p.notes.push(`This copy is template version ${v}; the site is at version ${current}. Sections added since then are not in it, so they stay as they are in the plan.`);
  const pm = /^\s*Plan:\s*([\w-]+)/im.exec(all); p.planId = pm ? pm[1] : null;

  const briefL = byLabel(BRIEF_SPEC), reqL = byLabel(REQ_SPEC), modL = byLabel(MODULE_SPEC), lesL = byLabel(LESSON_SPEC);
  const sectionByKey = new Map(sections.map(s => [s.key, s]));
  let part: 'none' | 'brief' | 'requirements' | 'module' | 'extras' | 'skip' = 'none';
  let mod: ParsedTemplate['modules'][number] | null = null;
  let les: ParsedTemplate['modules'][number]['lessons'][number] | null = null;
  const unknown = (b: Block, inside = '') => p.invalid.push({ where: `"${'#'.repeat(b.level)} ${b.title}"${inside ? ` in ${inside}` : ''}`, why: 'this heading is not part of the template, so it is not read. Put new content under "## Extra sections".' });

  for (const b of list) {
    if (b.level === 1) continue;
    if (b.level === 2) {
      mod = null; les = null;
      const t = b.title, low = t.toLowerCase();
      if (low === 'brief') { part = 'brief'; continue; }
      if (low === 'requirements') { part = 'requirements'; continue; }
      if (low === 'glossary') {
        part = 'skip';
        p.glossary = [];
        for (const item of parseList(body(b))) {
          const m = /^(.+?):\s+(.+)$/.exec(item);
          if (!m) { p.invalid.push({ where: `Glossary item "${item.slice(0, 40)}"`, why: 'write it as "term: definition"' }); continue; }
          p.glossary.push({ term: m[1].trim(), definition: m[2].trim() });
        }
        continue;
      }
      if (low === 'extra sections') { part = 'extras'; continue; }
      const mm = /^module:\s*(.*)$/i.exec(t);
      if (mm) {
        part = 'module';
        const { id, rest } = idLine(b);
        mod = { id, title: mm[1].trim(), fields: {}, lessons: [] }; p.modules.push(mod);
        if (!mod.title) p.missing.push(`A module title (module ${p.modules.length})`);
        if (body(rest)) p.invalid.push({ where: `Module "${mod.title}"`, why: 'text right under the module heading is not read; put it under "### Description"' });
        continue;
      }
      const nm = /^note:\s*(.*)$/i.exec(t);
      if (nm) { part = 'skip'; const { id, rest } = idLine(b); p.notesItems.push({ id, title: nm[1].trim() || 'Note', text: body(rest) }); continue; }
      const sm = /^section:\s*(.*)$/i.exec(t);
      if (sm) {
        part = 'skip';
        const { id: key, rest } = idLine(b, 'key');
        const s = key ? sectionByKey.get(key) : sections.find(x => x.title.toLowerCase() === sm[1].trim().toLowerCase());
        if (!s) { p.invalid.push({ where: `"## ${t}"`, why: 'this section is not one of the template\'s permanent sections. Put new content under "## Extra sections".' }); continue; }
        p.custom[s.key] = body(rest);
        continue;
      }
      part = 'skip'; unknown(b); continue;
    }
    if (part === 'brief' && b.level === 3) { const k = briefL.get(b.title.toLowerCase()); if (!k) { unknown(b, 'the brief'); continue; } p.brief[k] = readField(BRIEF_SPEC[k], body(b), `Brief: ${b.title}`, p.invalid) as string | undefined; continue; }
    if (part === 'requirements' && b.level === 3) { const k = reqL.get(b.title.toLowerCase()); if (!k) { unknown(b, 'the requirements'); continue; } p.requirements[k] = parseList(body(b)); continue; }
    if (part === 'module' && mod) {
      if (b.level === 3) {
        const lm = /^lesson:\s*(.*)$/i.exec(b.title);
        if (lm) {
          const { id, rest } = idLine(b);
          les = { id, title: lm[1].trim(), fields: {} }; mod.lessons.push(les);
          if (!les.title) p.missing.push(`A lesson title in module "${mod.title}"`);
          if (body(rest)) p.invalid.push({ where: `Lesson "${les.title}"`, why: 'text right under the lesson heading is not read; put it under "#### Summary"' });
          continue;
        }
        les = null;
        const k = modL.get(b.title.toLowerCase()); if (!k) { unknown(b, `module "${mod.title}"`); continue; }
        const v = readField(MODULE_SPEC[k], body(b), `Module "${mod.title}": ${b.title}`, p.invalid); if (v !== undefined) mod.fields[k] = v; continue;
      }
      if (b.level === 4 && les) {
        const k = lesL.get(b.title.toLowerCase()); if (!k) { unknown(b, `lesson "${les.title}"`); continue; }
        const v = readField(LESSON_SPEC[k], body(b), `Lesson "${les.title}": ${b.title}`, p.invalid); if (v !== undefined) les.fields[k] = v; continue;
      }
      unknown(b, `module "${mod.title}"`); continue;
    }
    if (part === 'extras' && b.level === 3) {
      const em = /^extra:\s*(.*)$/i.exec(b.title);
      if (!em) { unknown(b, 'the extra sections'); continue; }
      let reason = '', fit = ''; const lines: string[] = [];
      for (const l of b.lines) { const r = /^\s*Reason:\s*(.*)$/i.exec(l), f = /^\s*Fit:\s*(.*)$/i.exec(l); if (r && !reason) reason = r[1].trim(); else if (f && !fit) fit = f[1].trim(); else lines.push(l); }
      const name = em[1].trim(), content = unesc(lines.join('\n')).trim();
      if (!name) { p.missing.push('A name for an extra section'); continue; }
      if (!reason) { p.missing.push(`The "Reason:" line of the extra section "${name}"`); continue; }
      if (!content) { p.missing.push(`The content of the extra section "${name}"`); continue; }
      p.extras.push({ name: name.slice(0, 120), reason: reason.slice(0, 300), fit: fit.slice(0, 600), content: content.slice(0, LIMITS.text) });
      continue;
    }
    unknown(b);
  }

  // required fields (D5): only for what the file holds, so an older copy is not blamed for sections it never had
  for (const [k, f] of Object.entries(BRIEF_SPEC)) if (f.required && p.brief[k] === '') p.missing.push(`Brief: ${f.label}`);
  if (!Object.keys(p.brief).length && !p.modules.length) p.missing.push('The brief and the modules: nothing in this copy could be read');
  for (const m of p.modules) for (const l of m.lessons) for (const [k, f] of Object.entries(LESSON_SPEC)) {
    const v = l.fields[k];
    if (f.required && (v === '' || (Array.isArray(v) && !v.length))) p.missing.push(`Lesson "${l.title}": ${f.label}`);
  }
  if (p.extras.length > 10) { p.invalid.push({ where: 'Extra sections', why: `at most 10 are read; ${p.extras.length - 10} were left out` }); p.extras = p.extras.slice(0, 10); }
  return p;
}

// ---------------------------------------------------------------- merging into the plan (D6, D7, D9)
export interface MergeResult { doc: DiscoveryDoc; notes: string[] }

/**
 * The plan as the filled copy would make it. Matching is by id; an id that is not in this plan is a new item (D9). A field the copy leaves out keeps
 * the plan's value. Without applyRemovals, modules, lessons and notes the copy does not mention are kept (and listed).
 */
export function mergeTemplate(current: DiscoveryDoc, p: ParsedTemplate, opt: { applyRemovals: boolean }): MergeResult {
  const notes: string[] = [];
  const doc: DiscoveryDoc = JSON.parse(JSON.stringify(current));
  for (const [k, v] of Object.entries(p.brief)) if (v !== undefined) (doc.brief as any)[k] = v;
  for (const [k, v] of Object.entries(p.requirements)) if (v !== undefined) (doc.requirements as any)[k] = v;

  const oldMods = new Map(current.modules.map(m => [m.id, m]));
  const oldLessons = new Map<string, DLesson>(); for (const m of current.modules) for (const l of m.lessons) oldLessons.set(l.id, l);
  const usedM = new Set<string>(), usedL = new Set<string>();
  const effective = (k: string, v: unknown, was: any) => {
    // a yes that only says what the plan already means (video: yes unless false) keeps the plan's own value, so an export brought back is unchanged (D7)
    if (k === 'wantVideo' || k === 'wantQuiz') return v === true && was?.[k] === undefined ? undefined : v;
    if (k === 'wantAssignment') return v === false && was?.[k] === undefined ? undefined : v;
    return v;
  };
  const setFields = (target: any, fields: Record<string, unknown>, was: any) => { for (const [k, v] of Object.entries(fields)) { const e = effective(k, v, was); if (e === undefined) delete target[k]; else target[k] = e; } };

  if (p.modules.length) {
    const mods: DModule[] = [];
    for (const pm of p.modules) {
      let base = pm.id && ID.test(pm.id) && oldMods.has(pm.id) && !usedM.has(pm.id) ? oldMods.get(pm.id)! : null;
      if (pm.id && !base) notes.push(`The module id "${pm.id}" is not in this plan, so "${pm.title}" is added as a new module.`);
      const m: DModule = base ? { ...JSON.parse(JSON.stringify(base)), lessons: [] } : { id: newId('mod'), title: '', description: '', objectives: [], lessons: [] };
      if (base) usedM.add(base.id);
      if (pm.title) m.title = pm.title;
      setFields(m, pm.fields, base);
      for (const pl of pm.lessons) {
        const lb = pl.id && ID.test(pl.id) && oldLessons.has(pl.id) && !usedL.has(pl.id) ? oldLessons.get(pl.id)! : null;
        if (pl.id && !lb) notes.push(`The lesson id "${pl.id}" is not in this plan, so "${pl.title}" is added as a new lesson.`);
        const l: DLesson = lb ? JSON.parse(JSON.stringify(lb)) : { id: newId('les'), title: '', summary: '', objectives: [], keyPoints: [], mistake: '', example: '', include: '', notes: '', resourceIds: [] };
        if (lb) usedL.add(lb.id);
        if (pl.title) l.title = pl.title;
        setFields(l, pl.fields, lb);
        m.lessons.push(l);
      }
      mods.push(m);
    }
    const removedNotKept: string[] = [];
    if (!opt.applyRemovals) {
      // keep what the copy leaves out: a lesson in its own module when that module is still there, otherwise at the end of the last module
      for (const om of current.modules) {
        if (!usedM.has(om.id)) { const keepLessons = om.lessons.filter(l => !usedL.has(l.id)); if (keepLessons.length || !om.lessons.length) { mods.push({ ...JSON.parse(JSON.stringify(om)), lessons: JSON.parse(JSON.stringify(keepLessons)) }); keepLessons.forEach(l => usedL.add(l.id)); removedNotKept.push(`the module "${om.title}"`); } usedM.add(om.id); continue; }
        const home = mods.find(m => m.id === om.id)!;
        for (const l of om.lessons) if (!usedL.has(l.id)) { home.lessons.push(JSON.parse(JSON.stringify(l))); usedL.add(l.id); removedNotKept.push(l.title); }
      }
    }
    doc.modules = mods;
    if (removedNotKept.length) notes.push(`Not in this copy, kept: ${removedNotKept.slice(0, 6).join(', ')}${removedNotKept.length > 6 ? ' …' : ''}. Tick "apply removals" to remove them.`);
  }

  if (p.notesItems.length || opt.applyRemovals) {
    const oldNotes = new Map(current.notes.map(n => [n.id, n]));
    const kept = new Set<string>();
    const next = p.notesItems.map(n => { const ok = n.id && oldNotes.has(n.id) && !kept.has(n.id); if (n.id && !ok) notes.push(`The note id "${n.id}" is not in this plan, so "${n.title}" is added as a new note.`); const id = ok ? n.id! : newId('note'); kept.add(id); return { id, title: n.title, text: n.text }; });
    if (!opt.applyRemovals) for (const n of current.notes) if (!kept.has(n.id)) next.push(n);
    doc.notes = next;
  }
  if (p.glossary) {
    if (opt.applyRemovals) doc.glossary = p.glossary;
    else { const have = new Map(p.glossary.map(g => [g.term.toLowerCase(), g])); doc.glossary = [...p.glossary, ...current.glossary.filter(g => !have.has(g.term.toLowerCase()))]; }
  }
  if (Object.keys(p.custom).length) { doc.custom = { ...(current.custom || {}) }; for (const [k, v] of Object.entries(p.custom)) { if (v) doc.custom[k] = v; else delete doc.custom[k]; } if (!Object.keys(doc.custom).length) delete doc.custom; }

  const cleaned = cleanDoc(doc);
  notes.push(...cleaned.problems);
  return { doc: cleaned.doc, notes };
}

// ---------------------------------------------------------------- the pending tray (D13, D14)
export type ExtraChoice = 'map' | 'note' | 'link' | 'section' | 'dismiss';
/** Plan fields an extra section can be mapped to, and how its content is read into them. */
export const MAP_FIELDS = {
  'requirements.must': { label: 'Requirements: must include', kind: 'list' },
  'requirements.avoid': { label: 'Requirements: must avoid', kind: 'list' },
  'requirements.examples': { label: 'Requirements: real examples', kind: 'list' },
  'requirements.facts': { label: 'Requirements: facts to rely on', kind: 'list' },
  glossary: { label: 'Glossary', kind: 'glossary' },
  'brief.goal': { label: 'Brief: goal', kind: 'text' },
  'brief.audience': { label: 'Brief: audience', kind: 'line' },
} as const;
export type MapField = keyof typeof MAP_FIELDS;

const SIGNS: { re: RegExp; field?: MapField; handles: string }[] = [
  { re: /\b(glossary|terms?|definitions?|vocabulary|jargon|acronyms?)\b/i, field: 'glossary', handles: 'The plan has a glossary, and the engine teaches each term before it is used.' },
  { re: /\b(facts?|figures|statistics|numbers|data points?|sources?|citations?|references?)\b/i, field: 'requirements.facts', handles: 'The plan has "Facts to rely on": the only facts, names and numbers the videos may use.' },
  { re: /\b(avoid|don'?ts?|never|out of scope|exclusions?|sensitive)\b/i, field: 'requirements.avoid', handles: 'The plan has "Must avoid", which the engine checks every script against.' },
  { re: /\b(examples?|case stud(y|ies)|scenarios?|stories|use cases?)\b/i, field: 'requirements.examples', handles: 'The plan has "Real examples" and the example world for made-up companies and people.' },
  { re: /\b(must cover|topics?|scope|syllabus|curriculum|coverage)\b/i, field: 'requirements.must', handles: 'The plan has "Must include", and every lesson has its own objectives and key points.' },
  { re: /\b(audience|personas?|learners?|who it is for|prerequisites?|prior knowledge)\b/i, field: 'brief.audience', handles: 'The brief has an audience line. Course prerequisites are set on the course itself once it exists.' },
  { re: /\b(outcomes?|goals?|objectives?|competenc(y|ies)|skills?)\b/i, field: 'brief.goal', handles: 'The brief has a goal, and each module and lesson has objectives.' },
  { re: /\b(faq|questions?|q&a)\b/i, handles: 'The plan has notes; lesson quizzes are made from the lesson text.' },
  { re: /\b(links?|reading|further reading|resources?|urls?|websites?|tools?)\b/i, handles: 'The plan keeps documents and links as resources; a lesson can link to a file with a timed video button.' },
  { re: /\b(assessments?|exams?|tests?|certificat(e|ion)|grading|rubrics?)\b/i, handles: 'The course site has quizzes per module, assignments, and a certificate; grading rubrics have no field yet.' },
  { re: /\b(schedule|timeline|calendar|cohort|live sessions?|office hours)\b/i, handles: 'The plan has a duration; the course site has drip dates per lesson but no live sessions.' },
];

export interface FitReport { handles: string; cannot: string; suggested: ExtraChoice; field: MapField | null; options: { choice: ExtraChoice; label: string }[]; fromAi: string; method: string }

/** What the course site already handles for an extra section, what it cannot yet, and the options (D14). Worked out from the section's words; no model is called. */
export function fitReport(e: Pick<Extra, 'name' | 'content' | 'reason' | 'fit'>): FitReport {
  const text = `${e.name}\n${e.reason}\n${e.content.slice(0, 2000)}`;
  const nameHit = SIGNS.find(s => s.re.test(e.name));
  const hit = nameHit || SIGNS.find(s => s.re.test(text));
  const urls = (e.content.match(/https:\/\/\S+/g) || []).length;
  const field = hit?.field ?? null;
  const suggested: ExtraChoice = urls && urls * 40 > e.content.length * 0.3 ? 'link' : field ? 'map' : e.content.length > 1200 ? 'section' : 'note';
  return {
    handles: hit ? hit.handles : 'Nothing in the plan matches this section by name or by its words.',
    cannot: field ? `It would become part of "${MAP_FIELDS[field].label}", so anything that does not fit that field's shape (${MAP_FIELDS[field].kind === 'list' ? 'one item per line' : MAP_FIELDS[field].kind === 'glossary' ? '"term: definition" lines' : 'plain text'}) is lost.` : 'The course site has no field for it, so the engine and the course page would ignore it unless it is kept as a note or becomes a permanent section.',
    suggested, field,
    options: [
      ...(field ? [{ choice: 'map' as const, label: `Add it to ${MAP_FIELDS[field].label}` }] : []),
      { choice: 'note', label: 'Keep it as a note in the plan' },
      { choice: 'link', label: 'Keep it as a link to something outside the course' },
      { choice: 'section', label: 'Make it a permanent template section (raises the template version)' },
      { choice: 'dismiss', label: 'Dismiss it' },
    ],
    fromAi: e.fit,
    method: 'Worked out from the section\'s name and words by fixed rules, with no AI model. The "Fit" line is what the AI that filled the copy said.',
  };
}

/** The plan after an admin's choice for an extra section (D14). A permanent section needs its key; a link needs an https address. */
export function applyExtraChoice(doc: DiscoveryDoc, e: Pick<Extra, 'name' | 'content' | 'reason'>, choice: Exclude<ExtraChoice, 'dismiss'>, opt: { field?: MapField; url?: string; sectionKey?: string }): { doc: DiscoveryDoc } | { error: string } {
  const next: DiscoveryDoc = JSON.parse(JSON.stringify(doc));
  if (choice === 'map') {
    const f = opt.field && MAP_FIELDS[opt.field] ? opt.field : null;
    if (!f) return { error: 'Choose the field to add it to.' };
    const kind = MAP_FIELDS[f].kind;
    if (kind === 'list') { const [, k] = f.split('.'); (next.requirements as any)[k] = [...(next.requirements as any)[k], ...parseList(e.content)]; }
    else if (kind === 'glossary') {
      const items = parseList(e.content).map(i => /^(.+?):\s+(.+)$/.exec(i)).filter(Boolean) as RegExpExecArray[];
      if (!items.length) return { error: 'No "term: definition" lines were found in this section.' };
      const have = new Set(next.glossary.map(g => g.term.toLowerCase()));
      for (const m of items) if (!have.has(m[1].trim().toLowerCase())) next.glossary.push({ term: m[1].trim(), definition: m[2].trim() });
    } else { const [, k] = f.split('.'); const cur = String((next.brief as any)[k] || ''); (next.brief as any)[k] = kind === 'line' ? [cur, e.content.replace(/\s*\n\s*/g, ' ')].filter(Boolean).join(' ') : [cur, e.content].filter(Boolean).join('\n\n'); }
  } else if (choice === 'note') next.notes.push({ id: newId('note'), title: e.name, text: e.content });
  else if (choice === 'link') {
    const url = String(opt.url || '').trim();
    if (!/^https:\/\/[^\s/]+\.[^\s]+$/.test(url) || url.length > 500) return { error: 'Give the https address it should link to.' };
    next.notes.push({ id: newId('note'), title: e.name, text: `Link: ${url}\n\n${e.reason}` });
  } else {
    const key = opt.sectionKey || '';
    if (!CUSTOM_KEY.test(key)) return { error: 'The section needs a key.' };
    if (!next.custom?.[key] && Object.keys(next.custom || {}).length >= MAX_CUSTOM) return { error: `A plan holds at most ${MAX_CUSTOM} permanent sections.` };
    next.custom = { ...(next.custom || {}), [key]: e.content };
  }
  const c = cleanDoc(next);
  return { doc: c.doc };
}

/** A permanent section's key from its title: "Grading rubric" becomes grading_rubric. */
export const sectionKey = (title: string) => (title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 's_$1') || 'section').slice(0, 40);
