// The course plan template (D1 to D14): one versioned markdown file with fixed headings and an id line for every module and lesson, with its JSON schema beside it.
// It is the same file whether it is blank, filled by an outside AI, or the export of a plan, so a plan exported and brought straight back shows no changes (D7).
// Everything here is pure: reading a filled copy, checking it, working out what it would change, and the fit report for extra sections. No model is used.
import { LEVELS, LIMITS, cleanDoc, emptyDoc, newId, newLesson, newModule, type DLesson, type DModule, type DiscoveryDoc } from './_discovery';
import { diffDocs, type PlanChange } from './_planChange';

export const TEMPLATE_BASE_VERSION = 1;
export interface PermSection { key: string; title: string; help: string; kind: 'text' | 'list' }
/** The version rises by one for every permanent section an admin adds (D11). */
export const templateVersion = (perm: PermSection[]) => TEMPLATE_BASE_VERSION + perm.length;

// ---------------------------------------------------------------- what a filled copy holds
export interface TWorld { companies: { name: string; about: string }[]; people: { name: string; role: string; appears: string }[]; asker: { name: string; role: string; how: string } | null; running: { fromModule: number; toModule: number; text: string }[]; blocklist: string[] }
export interface TLesson { id: string; title: string; fields: Partial<Record<'summary' | 'objectives' | 'keyPoints' | 'mistake' | 'example' | 'include' | 'notes', string | string[]>> }
export interface TModule { id: string; title: string; description?: string; objectives?: string[]; lessons: TLesson[] }
export interface TExtra { name: string; reason: string; content: string }
export interface TParsed {
  version: number | null;
  course: Partial<Record<'topic' | 'audience' | 'level' | 'goal' | 'duration' | 'tone', string>> | null;
  requirements: Partial<Record<'must' | 'avoid' | 'examples' | 'facts', string[]>> | null;
  world: Partial<TWorld> | null;
  glossary: { term: string; definition: string }[] | null;
  notes: { id: string; title: string; text: string }[] | null;
  modules: TModule[] | null;
  sections: Record<string, string | string[]>;     // permanent sections, by key
  extras: TExtra[];
  invalid: Problem[];
}
export interface Problem { path: string; reason: string }

const COURSE_FIELDS: [keyof NonNullable<TParsed['course']>, string, string][] = [
  ['topic', 'Topic', 'What the course is about, at least two words.'], ['audience', 'Audience', 'Who it is for, in a short sentence.'], ['level', 'Level', `One of: ${LEVELS.join(', ')}.`],
  ['goal', 'Goal', 'What a learner can do afterwards, in at least six words.'], ['duration', 'Duration', 'For example "4 weeks".'], ['tone', 'Tone', 'How the course should sound, for example "plain and practical".'],
];
const REQ_FIELDS: [keyof NonNullable<TParsed['requirements']>, string, string][] = [
  ['must', 'Must cover', 'One bullet per thing the course must cover.'], ['avoid', 'Must avoid', 'One bullet per thing to keep out.'], ['examples', 'Real examples', 'One bullet per example the course may use.'], ['facts', 'Facts to rely on', 'Facts, names and numbers the course may use. Nothing else is invented.'],
];
const LESSON_FIELDS: [keyof TLesson['fields'], string, boolean][] = [['summary', 'Summary', false], ['objectives', 'Objectives', true], ['keyPoints', 'Key points', true], ['mistake', 'Common mistake', false], ['example', 'Example', false], ['include', 'Must include or leave out', false], ['notes', 'Notes', false]];
const WORLD_FIELDS = [['companies', 'Example companies'], ['people', 'Recurring people'], ['asker', 'Asking character'], ['running', 'Running examples'], ['blocklist', 'Forbidden words and names']] as const;
const SECTIONS = { course: 'Course', requirements: 'Requirements', world: 'World of the course', glossary: 'Glossary', notes: 'Notes', modules: 'Modules', extras: 'Extra sections' } as const;

// ---------------------------------------------------------------- writing it: blank, filled from a plan, and the worked example
const bullets = (l: string[] | undefined) => (l && l.length ? l.map(x => `- ${x}`).join('\n') : '');
const oneLine = (s: unknown) => String(s ?? '').replace(/\s*\n\s*/g, ' ').trim();
const cmt = (s: string) => `<!-- ${s} -->`;
const worldIn = (w: Partial<TWorld> | null | undefined): TWorld => ({ companies: w?.companies || [], people: w?.people || [], asker: w?.asker || null, running: w?.running || [], blocklist: w?.blocklist || [] });

export interface RenderOptions { title?: string; perm: PermSection[]; values?: Record<string, string>; world?: Partial<TWorld>; blank?: boolean }

/** The template as markdown: blank (with a small pattern to copy), or filled from a plan's content. `values` holds the text of permanent sections. */
export function renderTemplate(doc: DiscoveryDoc | null, o: RenderOptions): string {
  const d = doc || emptyDoc();
  const blank = !doc;
  const L: string[] = [];
  L.push(cmt(`template-version: ${templateVersion(o.perm)}`), `# ${o.title || d.brief.topic || 'Course plan'}`, '');
  L.push(`## ${SECTIONS.course}`, '');
  for (const [k, name, help] of COURSE_FIELDS) L.push(`### ${name}`, cmt(help), blank && k === 'level' ? '' : d.brief[k], '');
  L.push(`## ${SECTIONS.requirements}`, '');
  for (const [k, name, help] of REQ_FIELDS) L.push(`### ${name}`, cmt(help), bullets(d.requirements[k]), '');
  const w = worldIn(o.world);
  L.push(`## ${SECTIONS.world}`, cmt('Optional. The made-up people and companies the course uses in its examples, so every script uses the same ones.'), '');
  L.push('### Example companies', cmt('One bullet per company: Name | what it does'), bullets(w.companies.map(c => `${c.name} | ${c.about}`)), '');
  L.push('### Recurring people', cmt('One bullet per person: Name | role | how they appear in examples'), bullets(w.people.map(p => `${p.name} | ${p.role} | ${p.appears}`)), '');
  L.push('### Asking character', cmt('One line: Name | role | how they ask. Leave empty for the default.'), w.asker ? `${w.asker.name} | ${w.asker.role} | ${w.asker.how}` : '', '');
  L.push('### Running examples', cmt('One bullet per example that runs through several modules: Modules 1 to 3 | the example'), bullets(w.running.map(r => `Modules ${r.fromModule} to ${r.toModule} | ${r.text}`)), '');
  L.push('### Forbidden words and names', cmt('One bullet per word or name the course must never use.'), bullets(w.blocklist), '');
  L.push(`## ${SECTIONS.glossary}`, cmt('One bullet per term: - **Term**: what it means'), d.glossary.map(g => `- **${g.term}**: ${g.definition}`).join('\n'), '');
  L.push(`## ${SECTIONS.notes}`, cmt('Optional. One "###" heading per note, then its text.'), '');
  for (const n of d.notes) L.push(`### ${n.title}`, `id: ${n.id}`, n.text, '');
  L.push(`## ${SECTIONS.modules}`, cmt('One "###" heading per module and one "####" heading per lesson. Keep every id line as it is. Leave the id empty for a new module or lesson.'), '');
  const mods: DModule[] = d.modules.length || !blank ? d.modules : [{ ...newModule('Module title'), id: '', title: '', description: '', objectives: [], lessons: [{ ...newLesson(''), id: '', title: '' }] }];
  mods.forEach((m, mi) => {
    L.push(`### Module ${mi + 1}: ${m.title}`, `id: ${m.id}`, '', '#### Description', m.description, '', '#### Objectives', bullets(m.objectives), '');
    m.lessons.forEach((l, li) => {
      L.push(`#### Lesson ${mi + 1}.${li + 1}: ${l.title}`, `id: ${l.id}`, '');
      for (const [k, name, isList] of LESSON_FIELDS) L.push(`##### ${name}`, isList ? bullets(l[k as 'objectives'] as string[]) : String(l[k as 'summary'] || ''), '');
    });
  });
  for (const p of o.perm) L.push(`## ${p.title}`, cmt(p.help || 'A permanent section of this template.'), p.kind === 'list' ? bullets((o.values?.[p.key] || '').split('\n').filter(Boolean)) : (o.values?.[p.key] || ''), '');
  L.push(`## ${SECTIONS.extras}`, cmt('Optional. If something important has no place above, add it here: "### Name", a first line "Reason: why it matters", then its content. It waits for an admin to decide; it is not used until then.'), '');
  return L.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

// ---------------------------------------------------------------- reading a filled copy
const strip = (t: string) => t.replace(/<!--[\s\S]*?-->/g, '');
const listOf = (body: string) => { const out: string[] = []; for (const raw of body.split('\n')) { const m = /^\s*[-*•]\s+(.*)$/.exec(raw); if (m) { if (m[1].trim()) out.push(m[1].trim()); } else if (raw.trim() && out.length) out[out.length - 1] += ` ${raw.trim()}`; else if (raw.trim()) out.push(raw.trim()); } return out; };
const pipes = (s: string) => s.split('|').map(x => x.trim());
const emptyId = (v: string) => { const x = v.trim().replace(/^`|`$/g, ''); return !x || /^\(.*\)$/.test(x) || /^(new|none|n\/a|-)$/i.test(x) ? '' : x; };

interface Node { level: number; title: string; body: string[]; kids: Node[] }
function tree(md: string): { roots: Node[]; pre: string[] } {
  const roots: Node[] = []; const stack: Node[] = []; const pre: string[] = [];
  let fenced = false;
  for (const line of strip(md).replace(/\r\n?/g, '\n').split('\n')) {
    if (/^\s*```/.test(line)) { fenced = !fenced; (stack.length ? stack[stack.length - 1].body : pre).push(line); continue; }
    const h = !fenced ? /^(#{2,5})\s+(.+?)\s*#*\s*$/.exec(line) : null;
    if (!h) { (stack.length ? stack[stack.length - 1].body : pre).push(line); continue; }
    const node: Node = { level: h[1].length, title: h[2].trim(), body: [], kids: [] };
    while (stack.length && stack[stack.length - 1].level >= node.level) stack.pop();
    (stack.length ? stack[stack.length - 1].kids : roots).push(node); stack.push(node);
  }
  return { roots, pre };
}
const bodyText = (n: Node) => n.body.join('\n').trim();
const idAndRest = (n: Node): { id: string; rest: string } => { const lines = n.body.join('\n').split('\n'); const i = lines.findIndex(l => l.trim()); const m = i >= 0 ? /^id\s*:\s*(.*)$/i.exec(lines[i].trim()) : null; return m ? { id: emptyId(m[1]), rest: lines.slice(i + 1).join('\n').trim() } : { id: '', rest: lines.join('\n').trim() }; };
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Reads a filled copy. Never throws: whatever cannot be used is listed in `invalid` with the reason (D5, D9). */
export function parseTemplate(md: string, perm: PermSection[]): TParsed {
  const out: TParsed = { version: null, course: null, requirements: null, world: null, glossary: null, notes: null, modules: null, sections: {}, extras: [], invalid: [] };
  const bad = (path: string, reason: string) => out.invalid.push({ path, reason });
  const v = /<!--\s*template-version\s*:\s*(\d+)\s*-->/i.exec(md); out.version = v ? Number(v[1]) : null;
  const { roots, pre } = tree(md);
  if (pre.some(l => l.trim() && !/^#\s/.test(l.trim()) && !l.trim().startsWith('>'))) bad('(before the first section)', 'Text before the first section is not read. Put it inside a section.');
  for (const s of roots) {
    const t = s.title;
    if (s.level !== 2) { bad(t, 'Headings in the file start at "##". This one is out of place.'); continue; }
    const permMatch = perm.find(p => same(p.title, t));
    if (same(t, SECTIONS.course)) {
      out.course = {};
      for (const k of s.kids) { const f = COURSE_FIELDS.find(c => same(c[1], k.title)); if (!f) { bad(`Course > ${k.title}`, 'Unknown heading. The fields are Topic, Audience, Level, Goal, Duration and Tone.'); continue; } out.course[f[0]] = f[0] === 'goal' ? bodyText(k) : oneLine(bodyText(k)); }
    } else if (same(t, SECTIONS.requirements)) {
      out.requirements = {};
      for (const k of s.kids) { const f = REQ_FIELDS.find(c => same(c[1], k.title)); if (!f) { bad(`Requirements > ${k.title}`, 'Unknown heading. The fields are Must cover, Must avoid, Real examples and Facts to rely on.'); continue; } out.requirements[f[0]] = listOf(bodyText(k)); }
    } else if (same(t, SECTIONS.world)) {
      const w: Partial<TWorld> = {}; out.world = w;
      for (const k of s.kids) {
        const f = WORLD_FIELDS.find(x => same(x[1], k.title)); const rows = listOf(bodyText(k));
        if (!f) { bad(`World of the course > ${k.title}`, 'Unknown heading. The fields are Example companies, Recurring people, Asking character, Running examples and Forbidden words and names.'); continue; }
        if (f[0] === 'companies') w.companies = rows.map(r => { const [name, ...rest] = pipes(r); return { name, about: rest.join(' | ') }; }).filter(c => c.name);
        else if (f[0] === 'people') w.people = rows.map(r => { const [name, role = '', appears = ''] = pipes(r); return { name, role, appears }; }).filter(p => p.name);
        else if (f[0] === 'asker') { const [name, role = '', how = ''] = pipes(rows[0] || ''); w.asker = name ? { name, role, how } : null; }
        else if (f[0] === 'running') w.running = rows.map(r => { const [a, ...rest] = pipes(r); const m = /modules?\s+(\d+)\s*(?:to|-|–)\s*(\d+)/i.exec(a); return m ? { fromModule: Number(m[1]), toModule: Number(m[2]), text: rest.join(' | ') } : null; }).filter((x): x is { fromModule: number; toModule: number; text: string } => !!x && !!x.text);
        else w.blocklist = rows;
        if (f[0] === 'running' && rows.length && !w.running!.length) bad('World of the course > Running examples', 'Each line must read "Modules 1 to 3 | the example".');
      }
    } else if (same(t, SECTIONS.glossary)) {
      out.glossary = [];
      for (const r of listOf(bodyText(s))) { const m = /^\*\*(.+?)\*\*\s*[:\-–]\s*(.+)$/.exec(r) || /^([^:]{1,80}):\s*(.+)$/.exec(r); if (m) out.glossary.push({ term: m[1].trim(), definition: m[2].trim() }); else bad(`Glossary > ${r.slice(0, 40)}`, 'A term reads "- **Term**: what it means".'); }
      for (const k of s.kids) bad(`Glossary > ${k.title}`, 'No headings inside the glossary.');
    } else if (same(t, SECTIONS.notes)) {
      out.notes = [];
      for (const k of s.kids) { const { id, rest } = idAndRest(k); out.notes.push({ id, title: k.title, text: rest }); }
    } else if (same(t, SECTIONS.modules)) {
      out.modules = [];
      for (const k of s.kids) {
        const m = /^Module\s*\d*\s*(?:[:\-–]\s*(.*))?$/i.exec(k.title);
        if (!m) { bad(`Modules > ${k.title}`, 'A module heading reads "### Module 1: Its title".'); continue; }
        const { id, rest } = idAndRest(k);
        const mod: TModule = { id, title: (m[1] || '').trim(), lessons: [] };
        if (rest) bad(`Module "${mod.title}"`, 'Text under the module heading is not read. Put it under "#### Description".');
        for (const c of k.kids) {
          if (same(c.title, 'Description')) mod.description = bodyText(c);
          else if (same(c.title, 'Objectives')) mod.objectives = listOf(bodyText(c));
          else {
            const lm = /^Lesson\s*[\d.]*\s*(?:[:\-–]\s*(.*))?$/i.exec(c.title);
            if (!lm) { bad(`Module "${mod.title}" > ${c.title}`, 'Unknown heading. A module holds Description, Objectives and Lessons ("#### Lesson 1.1: Its title").'); continue; }
            const li = idAndRest(c); const les: TLesson = { id: li.id, title: (lm[1] || '').trim(), fields: {} };
            if (li.rest) bad(`Lesson "${les.title}"`, 'Text under the lesson heading is not read. Put it under a field heading.');
            for (const f of c.kids) { const def = LESSON_FIELDS.find(x => same(x[1], f.title)); if (!def) { bad(`Lesson "${les.title}" > ${f.title}`, `Unknown heading. A lesson has ${LESSON_FIELDS.map(x => x[1]).join(', ')}.`); continue; } les.fields[def[0]] = def[2] ? listOf(bodyText(f)) : bodyText(f); }
            const filledLesson = !!les.id || Object.values(les.fields).some(v => (Array.isArray(v) ? v.length : !!v));
            if (!les.title && !filledLesson) continue;                 // the empty pattern lesson of the blank template
            mod.lessons.push(les);
          }
        }
        const filledModule = !!mod.id || !!mod.description || !!mod.objectives?.length || mod.lessons.length > 0;
        if (!mod.title && !filledModule) continue;                       // the empty pattern module of the blank template
        out.modules.push(mod);
      }
    } else if (same(t, SECTIONS.extras)) {
      for (const k of s.kids) {
        const lines = bodyText(k).split('\n'); const first = lines.findIndex(l => l.trim()); const rm = first >= 0 ? /^reason\s*:\s*(.+)$/i.exec(lines[first].trim()) : null;
        if (!rm) { bad(`Extra sections > ${k.title}`, 'An extra section needs a first line "Reason: one line saying why it matters".'); continue; }
        const content = lines.slice(first + 1).join('\n').trim();
        if (!content) { bad(`Extra sections > ${k.title}`, 'An extra section needs content under its reason.'); continue; }
        out.extras.push({ name: k.title.slice(0, 80), reason: rm[1].trim().slice(0, 200), content: content.slice(0, LIMITS.text) });
      }
    } else if (permMatch) {
      const body = bodyText(s); out.sections[permMatch.key] = permMatch.kind === 'list' ? listOf(body) : body;
    } else bad(t, 'Unknown section. Use the sections of the template, or add this one under "Extra sections".');
  }
  return out;
}

// ---------------------------------------------------------------- checking it and working out what it changes (D5, D8)
export interface VersionCheck { ok: boolean; note: string }
export function checkVersion(found: number | null, perm: PermSection[]): VersionCheck {
  const cur = templateVersion(perm);
  if (found === null) return { ok: true, note: `The file has no template-version line, so it is read as version ${cur}.` };
  if (found > cur || found < 1) return { ok: false, note: `This copy is version ${found}, but this site's template is version ${cur}. Download the current template and copy your content into it.` };
  if (found < cur) return { ok: true, note: `This copy is an older version (${found}; the current one is ${cur}). It is read as it is, and the sections added since are shown as empty.` };
  return { ok: true, note: '' };
}

export interface Preview {
  version: VersionCheck;
  missing: Problem[];
  invalid: Problem[];
  changes: PlanChange[];
  extras: TExtra[];
  sectionValues: { key: string; title: string }[];
  worldFound: boolean;
  newItems: string[];
  notes: string[];
  after: DiscoveryDoc;
}

/** The plan as it would be after the filled copy: items found by id (or by title when the id is empty); a new id belongs to a new item (D9); nothing is removed unless asked. */
export function applyParsed(current: DiscoveryDoc, p: TParsed, opt: { removals?: boolean } = {}): { doc: DiscoveryDoc; newItems: string[]; problems: Problem[] } {
  const next: DiscoveryDoc = JSON.parse(JSON.stringify(current));
  const newItems: string[] = []; const problems: Problem[] = [];
  const known = (id: string, list: { id: string }[]) => !!id && list.some(x => x.id === id);
  if (p.course) for (const [k] of COURSE_FIELDS) { const v = p.course[k]; if (v) (next.brief as any)[k] = v; }
  if (p.requirements) for (const [k] of REQ_FIELDS) { const v = p.requirements[k]; if (v && v.length) next.requirements[k] = v; }
  if (p.glossary) {
    const byTerm = new Map(next.glossary.map(g => [g.term.toLowerCase(), g]));
    for (const g of p.glossary) { const e = byTerm.get(g.term.toLowerCase()); if (e) e.definition = g.definition; else { next.glossary.push({ ...g }); newItems.push(`Term: ${g.term}`); } }
    if (opt.removals) next.glossary = next.glossary.filter(g => p.glossary!.some(x => x.term.toLowerCase() === g.term.toLowerCase()));
  }
  if (p.notes) {
    for (const n of p.notes) {
      const e = next.notes.find(x => (n.id && x.id === n.id) || (!n.id && same(x.title, n.title)));
      if (e) { e.title = n.title; e.text = n.text; } else { next.notes.push({ id: newId('note'), title: n.title, text: n.text }); newItems.push(`Note: ${n.title}`); if (n.id) problems.push({ path: `Notes > ${n.title}`, reason: `The id ${n.id} does not belong to this plan, so it is added as a new note.` }); }
    }
  }
  if (p.modules) {
    for (const m of p.modules) {
      let cur = known(m.id, next.modules) ? next.modules.find(x => x.id === m.id) : (!m.id ? next.modules.find(x => same(x.title, m.title)) : undefined);
      if (!cur) { cur = { ...newModule(m.title), lessons: [] }; next.modules.push(cur); newItems.push(`Module: ${m.title}`); if (m.id) problems.push({ path: `Module "${m.title}"`, reason: `The id ${m.id} does not belong to this plan, so it is added as a new module.` }); }
      cur.title = m.title; if (m.description !== undefined && m.description) cur.description = m.description; if (m.objectives && m.objectives.length) cur.objectives = m.objectives;
      for (const l of m.lessons) {
        let cl = known(l.id, cur.lessons) ? cur.lessons.find(x => x.id === l.id) : (!l.id ? cur.lessons.find(x => same(x.title, l.title)) : undefined);
        if (!cl) { cl = newLesson(l.title); cur.lessons.push(cl); newItems.push(`Lesson: ${l.title}`); if (l.id) problems.push({ path: `Lesson "${l.title}"`, reason: `The id ${l.id} does not belong to this module, so it is added as a new lesson.` }); }
        cl.title = l.title;
        for (const [k, , isList] of LESSON_FIELDS) { const v = l.fields[k]; if (v === undefined || (Array.isArray(v) ? !v.length : !v)) continue; if (isList) (cl as any)[k] = v as string[]; else (cl as any)[k] = v as string; }
      }
      if (opt.removals) cur.lessons = cur.lessons.filter(x => m.lessons.some(l => l.id === x.id || (!l.id && same(l.title, x.title))));
    }
    if (opt.removals) next.modules = next.modules.filter(m => p.modules!.some(x => x.id === m.id || (!x.id && same(x.title, m.title))));
  }
  return { doc: next, newItems, problems };
}

const MISSING: [string, string, (d: DiscoveryDoc) => boolean][] = [
  ['Course > Topic', 'The topic is empty.', d => !d.brief.topic.trim()], ['Course > Audience', 'The audience is empty.', d => !d.brief.audience.trim()], ['Course > Goal', 'The goal is empty.', d => !d.brief.goal.trim()],
  ['Modules', 'The course has no modules yet.', d => !d.modules.length],
];

export function previewTemplate(md: string, current: DiscoveryDoc, perm: PermSection[], opt: { removals?: boolean } = {}): Preview {
  const p = parseTemplate(md, perm);
  const version = checkVersion(p.version, perm);
  const invalid = [...p.invalid];
  if (p.course?.level && !LEVELS.includes(p.course.level as any)) { invalid.push({ path: 'Course > Level', reason: `"${p.course.level}" is not a level. Use one of: ${LEVELS.join(', ')}.` }); delete p.course.level; }
  if (p.course?.duration && p.course.duration.length > 300) invalid.push({ path: 'Course > Duration', reason: 'The duration is too long (300 characters at most).' });
  if (p.modules && p.modules.length > LIMITS.modules) invalid.push({ path: 'Modules', reason: `At most ${LIMITS.modules} modules.` });
  p.modules?.forEach(m => { if (m.lessons.length > LIMITS.lessonsPerModule) invalid.push({ path: `Module "${m.title}"`, reason: `At most ${LIMITS.lessonsPerModule} lessons in a module.` }); if (!m.title) invalid.push({ path: 'Modules', reason: 'A module has no title.' }); m.lessons.forEach(l => { if (!l.title) invalid.push({ path: `Module "${m.title}"`, reason: 'A lesson has no title.' }); }); });
  const applied = applyParsed(current, p, opt);
  const cleaned = cleanDoc(applied.doc);
  const missing: Problem[] = MISSING.filter(([, , test]) => test(cleaned.doc)).map(([path, reason]) => ({ path, reason }));
  const lessons = cleaned.doc.modules.flatMap(m => m.lessons.map(l => ({ m, l })));
  for (const { m, l } of lessons) if (!l.summary.trim()) missing.push({ path: `Lesson "${l.title}" (module "${m.title}")`, reason: 'The summary is empty.' });
  for (const pr of cleaned.problems) invalid.push({ path: 'Plan', reason: String(pr) });
  const notes = [version.note, ...applied.problems.map(x => `${x.path}: ${x.reason}`)].filter(Boolean);
  return {
    version, missing: missing.slice(0, 80), invalid: invalid.slice(0, 80), changes: version.ok ? diffDocs(current, cleaned.doc) : [], extras: p.extras,
    sectionValues: perm.filter(s => s.key in p.sections && (Array.isArray(p.sections[s.key]) ? (p.sections[s.key] as string[]).length : String(p.sections[s.key]).trim())).map(s => ({ key: s.key, title: s.title })),
    worldFound: !!p.world && Object.values(p.world).some(x => (Array.isArray(x) ? x.length : !!x)), newItems: applied.newItems, notes, after: cleaned.doc,
  };
}

// ---------------------------------------------------------------- the fit report for an extra section (D14)
export interface Fit { handled: string; unhandled: string; options: { id: 'map' | 'note' | 'link' | 'section'; label: string; detail: string }[]; suggested: 'map' | 'note' | 'link' | 'section'; mapsTo: string | null }
const MAPS: [RegExp, string, string][] = [
  [/\b(compan\w*|people|person|characters?|persona|asker|world)\b/i, 'World of the course', 'The video engine can use example companies, recurring people and the asking character once the plan holds a world.'], [/\b(glossary|term|definition|vocabulary)\b/i, 'Glossary', 'The site already holds a glossary.'],
  [/\b(audience|learner|who (it|this) is for)\b/i, 'Course > Audience', 'The site already holds the audience.'], [/\b(goal|outcome|objective|learning aim)\b/i, 'Course > Goal', 'The site already holds the goal.'],
  [/\b(tone|voice|style)\b/i, 'Course > Tone', 'The site already holds the tone.'], [/\b(duration|length|hours|weeks)\b/i, 'Course > Duration', 'The site already holds the duration.'],
  [/\b(avoid|exclude|do not|never)\b/i, 'Requirements > Must avoid', 'The site already holds a list of things to avoid.'], [/\b(cover|syllabus|must include|topics)\b/i, 'Requirements > Must cover', 'The site already holds what the course must cover.'],
  [/\b(example|case stud|scenario)\b/i, 'Requirements > Real examples', 'The site already holds real examples.'], [/\b(fact|figure|statistic|number|regulation|source of truth)\b/i, 'Requirements > Facts to rely on', 'The site already holds the facts the course may rely on.'],
];
/** What the site already handles for an extra section, what it cannot yet, and the four things an admin can do with it. No model is used. */
export function fitReport(e: TExtra): Fit {
  const hit = MAPS.find(([re]) => re.test(e.name) || re.test(e.reason));
  const isUrl = /^https?:\/\/\S+$/i.test(e.content.trim());
  const world = hit?.[1] === 'World of the course';
  return {
    handled: hit ? hit[2] : 'No field of the plan fits it by name.',
    unhandled: world ? 'The plan has no world field yet, so this cannot be applied to the engine until it does.' : hit ? 'Only what the field can hold: its content would be added to it.' : 'The site and the video engine have nothing that reads this section.',
    options: [
      { id: 'map', label: hit ? `Add it to ${hit[1]}` : 'Add it to an existing field', detail: hit ? `Its content is added to ${hit[1]} as a proposal you approve.` : 'Pick the field in the plan; the content is added to it as a proposal you approve.' },
      { id: 'note', label: 'Keep it as a note', detail: 'It becomes a plan note (a proposal you approve). Nothing reads it automatically.' },
      { id: 'link', label: 'Link to something outside', detail: isUrl ? 'It is kept as a link in the plan notes.' : 'Only for a section that is an address; this one is text.' },
      { id: 'section', label: 'Make a new permanent section', detail: 'The template gets this section for good (its version goes up) and its content is stored with the plan.' },
    ],
    suggested: isUrl ? 'link' : hit && !world ? 'map' : 'note', mapsTo: hit ? hit[1] : null,
  };
}

// ---------------------------------------------------------------- the schema (D1)
export function templateSchema(perm: PermSection[]) {
  const list = { type: 'array', items: { type: 'string', maxLength: LIMITS.line }, maxItems: LIMITS.list };
  const lesson = { type: 'object', required: ['title'], additionalProperties: false, properties: { id: { type: 'string', description: 'Keep the id of an existing lesson. Empty for a new lesson.' }, title: { type: 'string', maxLength: LIMITS.title }, summary: { type: 'string' }, objectives: list, keyPoints: list, mistake: { type: 'string' }, example: { type: 'string' }, include: { type: 'string' }, notes: { type: 'string' } } };
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema', $id: 'https://spotclm-academy.pages.dev/schemas/course-plan-template.json', title: 'SpotCLM Academy course plan template', 'x-version': templateVersion(perm), type: 'object',
    required: ['version', 'course', 'modules'], additionalProperties: false,
    properties: {
      version: { type: 'integer', const: templateVersion(perm), description: 'Older copies are still read; newer or unknown versions are refused.' },
      course: { type: 'object', required: ['topic', 'audience', 'level', 'goal'], additionalProperties: false, properties: { topic: { type: 'string', maxLength: LIMITS.title }, audience: { type: 'string' }, level: { enum: [...LEVELS] }, goal: { type: 'string', maxLength: 1500 }, duration: { type: 'string', maxLength: 300 }, tone: { type: 'string', maxLength: 600 } } },
      requirements: { type: 'object', additionalProperties: false, properties: { must: list, avoid: list, examples: list, facts: list } },
      world: { type: 'object', additionalProperties: false, properties: {
        companies: { type: 'array', items: { type: 'object', required: ['name'], properties: { name: { type: 'string' }, about: { type: 'string' } } } },
        people: { type: 'array', items: { type: 'object', required: ['name'], properties: { name: { type: 'string' }, role: { type: 'string' }, appears: { type: 'string' } } } },
        asker: { type: 'object', required: ['name'], properties: { name: { type: 'string' }, role: { type: 'string' }, how: { type: 'string' } } },
        running: { type: 'array', items: { type: 'object', required: ['fromModule', 'toModule', 'text'], properties: { fromModule: { type: 'integer', minimum: 1 }, toModule: { type: 'integer', minimum: 1 }, text: { type: 'string' } } } },
        blocklist: { type: 'array', items: { type: 'string' } } } },
      glossary: { type: 'array', maxItems: LIMITS.glossary, items: { type: 'object', required: ['term', 'definition'], properties: { term: { type: 'string' }, definition: { type: 'string' } } } },
      notes: { type: 'array', maxItems: LIMITS.notes, items: { type: 'object', required: ['title'], properties: { id: { type: 'string' }, title: { type: 'string' }, text: { type: 'string' } } } },
      modules: { type: 'array', minItems: 1, maxItems: LIMITS.modules, items: { type: 'object', required: ['title', 'lessons'], additionalProperties: false, properties: { id: { type: 'string' }, title: { type: 'string', maxLength: LIMITS.title }, description: { type: 'string' }, objectives: list, lessons: { type: 'array', minItems: 1, maxItems: LIMITS.lessonsPerModule, items: lesson } } } },
      sections: { type: 'object', description: 'Permanent sections added by admins.', additionalProperties: false, properties: Object.fromEntries(perm.map(p => [p.key, p.kind === 'list' ? list : { type: 'string' }])) },
      extras: { type: 'array', description: 'Anything with no field yet. It waits for an admin and is not used until they decide.', items: { type: 'object', required: ['name', 'reason', 'content'], properties: { name: { type: 'string' }, reason: { type: 'string', maxLength: 200 }, content: { type: 'string' } } } },
    },
  };
}

export const TEMPLATE_INSTRUCTIONS = `# How to fill in the course plan template

You are helping a course creator write a course plan for the SpotCLM Academy. Fill in the template file and give the whole file back. It is read by a program, so the layout matters.

1. Keep every heading exactly as it is: "##" for a section, "###" for a field, a module or a note, "####" for a lesson or a module's description and objectives, "#####" for a lesson's fields. Do not add or rename headings.
2. Keep every "id:" line as it is. For a new module, lesson or note leave the id empty. Never invent an id.
3. Write plain text. Lists are one "- " bullet per item. The glossary is "- **Term**: what it means".
4. Level must be one of Beginner, Intermediate, Advanced or Expert. Say the goal in at least six words and the topic in at least two.
5. Every lesson needs a summary, two to four objectives, two key points, a common mistake and an example. Keep lessons about 5 to 10 minutes of teaching.
6. Do not state law as advice and do not invent cases, statutes, prices, dates or statistics. Use only facts you were given, and put them under "Facts to rely on".
7. "World of the course" is optional: made-up example companies, recurring people and the asking character, so every video uses the same ones. Never use real company names there.
8. If something important has no place in the template, add it under "Extra sections": a "###" heading, a first line "Reason: ..." and then its content. It waits for a person to decide and is not used until then.
9. Do not add text between sections. Text the file cannot place is listed as a problem.

Before you give the file back, check it against these rules. The site shows every problem and every change before anything is saved, and every change still has to be approved by a person.
`;

/** A worked example with neutral sample content: it fills every part of the template and imports with no problem. */
export function exampleDoc(): { doc: DiscoveryDoc; world: TWorld } {
  const d = emptyDoc();
  d.brief = { topic: 'Planning a community garden', audience: 'Neighbours with no gardening experience who want to start a shared garden', level: 'Beginner', goal: 'Plan, agree and start a small community garden together', duration: '3 weeks, about 2 hours a week', tone: 'Friendly, plain and practical' };
  d.requirements = { must: ['How to choose a site', 'How to agree rules between neighbours'], avoid: ['Brand names of tools', 'Promises about harvest size'], examples: ['A shared plot behind an apartment block'], facts: ['Most vegetables need six hours of sun a day'] };
  d.glossary = [{ term: 'Raised bed', definition: 'A garden bed built up above the ground in a frame.' }, { term: 'Compost', definition: 'Rotted plant waste that feeds the soil.' }];
  d.notes = [{ id: 'note_example1', title: 'Who this is for', text: 'The course assumes nobody has gardened before.' }];
  d.modules = [
    { id: 'mod_example1', title: 'Getting started', description: 'Decide where and with whom you will garden.', objectives: ['Choose a suitable site', 'Agree who takes part'], lessons: [
      { ...newLesson('Choosing a site'), id: 'les_example1', summary: 'Look at sun, water and access before you choose a plot.', objectives: ['Check the sun a plot gets', 'Find the nearest water'], keyPoints: ['Six hours of sun is the target', 'Water must be close'], mistake: 'Choosing a plot because it is empty, without checking the sun.', example: 'A plot behind a tall wall that is shaded all afternoon.', include: '', notes: '' },
      { ...newLesson('Agreeing the rules'), id: 'les_example2', summary: 'Write down simple rules so everyone knows what to expect.', objectives: ['List the jobs to share', 'Agree how to settle a disagreement'], keyPoints: ['Short rules are followed more often', 'Decide who holds the key'], mistake: 'Leaving the rules unwritten until a disagreement starts.', example: 'A one-page rota for watering and weeding.', include: '', notes: '' }] },
    { id: 'mod_example2', title: 'Building the beds', description: 'Prepare the soil and build the first beds.', objectives: ['Build a raised bed', 'Start a compost heap'], lessons: [
      { ...newLesson('Building a raised bed'), id: 'les_example3', summary: 'Build a simple raised bed from untreated wood.', objectives: ['List the materials', 'Build a frame'], keyPoints: ['Untreated wood is safer for food', 'A bed about a metre wide is easy to reach across'], mistake: 'Making a bed so wide that nobody can reach the middle.', example: 'A frame of four boards, one metre by two.', include: '', notes: '' }] },
  ];
  return { doc: d, world: { companies: [{ name: 'Greenfield Co-op', about: 'a local shop that supplies seeds and soil' }], people: [{ name: 'Maya Rao', role: 'volunteer organiser', appears: 'asks the practical questions in examples' }], asker: { name: 'Sam', role: 'new neighbour', how: 'asks one short question' }, running: [{ fromModule: 1, toModule: 2, text: 'The garden behind the apartment block on Mill Road' }], blocklist: ['guaranteed harvest'] } };
}
export { newId };
