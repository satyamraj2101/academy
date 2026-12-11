// A document that numbers its course ("Unit 4: ...", "4.2 ...", or a course map table) is read exactly: every unit, every lesson, and
// whatever the document already says about each one. No AI here, so nothing is lost or invented. Used by the worker and by the screen.

const UNIT = /^(#{1,4})\s+(unit|module|chapter|week|part)\s+(\d{1,2})\s*[:.\-–—)]\s*(.+?)\s*#*$/i;
const LESSON = /^(?:#{2,5}\s+)(?:lesson\s+)?(\d{1,2})\.(\d{1,2})\.?\s+(.+?)\s*#*$/i;
const HEAD = /^#{1,4}\s/;

const plain = (s) => String(s || '').replace(/\*\*|__|`/g, '').replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=[\s).,;:]|$)/g, '$1$2').replace(/\s+/g, ' ').trim();
const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1).replace(/\s+\S*$/, '')}…` : s);
const sentence = (s) => { const t = plain(s).replace(/[;,]$/, ''); return t ? t[0].toUpperCase() + t.slice(1) : ''; };
const cells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());

/** The labelled parts of a section: "- **Goal:** ..." and what is listed under it. */
export function blocksOf(body) {
  const out = [];
  for (const line of String(body || '').split('\n')) {
    const m = /^(?:[-*]\s+)?\*\*(.+?)\*\*:?\s*(.*)$/.exec(line);
    if (m) {
      const colon = m[1].indexOf(':');
      const label = (colon < 0 ? m[1] : m[1].slice(0, colon)).replace(/\(.*$/, '').split(',')[0].trim().toLowerCase();
      const head = colon < 0 ? '' : m[1].slice(colon + 1).trim();
      out.push({ label, lines: [[head, m[2]].filter(Boolean).join(' ')] });
    } else if (out.length && !/^-{3,}\s*$/.test(line)) out[out.length - 1].lines.push(line);
  }
  return out;
}

/** A block as list items: its own list when it has one, else the inline "a; b; c" or "a · b · c". */
function itemsOf(block) {
  if (!block) return [];
  const listed = block.lines.slice(1).map(l => /^\s*(?:[-*]|\d{1,2}[.)])\s+(.+)$/.exec(l)?.[1]).filter(Boolean);
  const inline = block.lines[0].replace(/^the learner (can|will be able to):?\s*/i, '');
  const raw = listed.length ? listed : inline.split(/\s*(?:;|·)\s*/);
  return raw.map(x => sentence(x).replace(/\.$/, '')).filter(x => x.length > 2).slice(0, 12).map(x => clip(x, 580));
}
const textOf = (block) => plain((block?.lines || []).join('\n').replace(/^\s*(?:[-*]|\d{1,2}[.)])\s+/gm, ''));

/** What a lesson's section says, as the fields of the outline. Only what is there. */
export function lessonFields(body) {
  const blocks = blocksOf(body);
  const find = (re) => blocks.find(b => re.test(b.label));
  const cards = find(/^clause cards?$/);
  const goal = textOf(find(/^(goal|aim|purpose|summary|overview)$/));
  const teachBlock = find(/^(teach|key points|content|topics covered|what to teach)/) || cards;
  const task = find(/^your task$/);
  let keyPoints = itemsOf(teachBlock || task);
  // teaching written as one paragraph: each sentence is a point
  if (keyPoints.length === 1 && keyPoints[0].length > 150) keyPoints = keyPoints[0].split(/(?<=[.?!])\s+(?=[A-Z"“])/).map(x => x.replace(/\.$/, '')).slice(0, 12);
  // a specification with other labels (an exam, say): its own labelled lines are what there is to know
  if (!keyPoints.length) keyPoints = blocks.filter(b => !/^(goal|quiz|key terms?|exercise|lily|scenario|model answer|assignment prompt)/.test(b.label) && textOf(b).length > 8).slice(0, 8).map(b => clip(sentence(`${b.label}: ${textOf(b)}`), 580));
  const scenario = textOf(find(/^scenario$/));
  const include = [['In a tool', /^in (a|the) (clm )?(tool|practice)/], ['Client asks', /^(how a client might ask|client asks)/], ['What you do', /^what you do/], ['Exercise', /^exercise/], ['Check yourself', /^check yourself/], ['Model answer', /^model answer/], ['Assignment', /^assignment prompt/]]
    .map(([name, re]) => { const t = textOf(find(re)); return t ? `${name}: ${t}` : ''; }).filter(Boolean).join('\n');
  const terms = [...textOf0(find(/^key terms?$/)).matchAll(/\*\*([^*]{2,60}?):?\*\*:?\s*([^*]+)/g)]
    .map(m => ({ term: plain(m[1]).replace(/:$/, ''), definition: clip(plain(m[2].replace(/^\s*[-*]\s*$/gm, '').replace(/[-*]\s*$/, '')), 580) })).filter(t => t.term && t.definition);
  return {
    summary: clip(goal ? sentence(goal) : cards ? `Covers these clauses: ${keyPoints.join(', ')}.` : scenario ? sentence(scenario.split(/(?<=[.?!])\s/)[0]) : '', 1400),
    objectives: itemsOf(find(/^(learning )?(objectives|outcomes)$/) || task),
    keyPoints,
    example: clip(textOf(find(/^(worked )?example$/)) || scenario || textOf(find(/^lily$/)), 2900),
    mistake: clip(textOf(find(/^(common mistakes?|what to look for|pitfalls?)$/)), 1400),
    include: clip(include, 1400),
    quiz: clip(textOf(find(/^quiz$/)), 2500),
    terms,
  };
}
function textOf0(block) { return (block?.lines || []).join('\n'); }

const wordSet = (s) => new Set(String(s).toLowerCase().match(/[a-z]{4,}/g) || []);
const sameSubject = (a, b) => { const x = wordSet(a), y = wordSet(b); return [...x].some(w => y.has(w)) && [...y].filter(w => x.has(w)).length >= Math.min(x.size, y.size) / 2; };

/**
 * The units of one document as [{ num, title, description, objectives, lessons: [{ title, source, fields }] }], or null when the
 * document does not number its course.
 */
export function numberedUnits(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  const units = new Map();
  const unit = (num) => { if (!units.has(num)) units.set(num, { num, title: '', rank: 0, body: '', lessons: new Map() }); return units.get(num); };
  const lesson = (u, k) => { if (!u.lessons.has(k)) u.lessons.set(k, { title: '', rank: 0, body: '', row: '', teaches: '', exercise: '' }); return u.lessons.get(k); };
  const name = (item, title, rank) => { if (rank > item.rank) { item.title = clip(plain(title), 160); item.rank = rank; } };

  // "Part" is only the unit word when the document uses no other
  const words = lines.map(l => UNIT.exec(l)?.[2].toLowerCase()).filter(Boolean);
  const skipPart = words.some(w => w !== 'part');

  // 1. sections: a heading owns the lines up to the next heading
  const sections = [];
  for (const line of lines) {
    if (HEAD.test(line) || /^#{5}\s+\d/.test(line)) sections.push({ head: line, body: [] });
    else if (sections.length) sections[sections.length - 1].body.push(line);
  }
  for (const s of sections) {
    const body = s.body.join('\n').trim();
    const u = UNIT.exec(s.head);
    if (u && !(skipPart && u[2].toLowerCase() === 'part')) {
      const item = unit(Number(u[3]));
      name(item, u[4], 3);
      if (body.length > item.body.length) item.body = body;
      continue;
    }
    const l = LESSON.exec(s.head);
    if (l && units.has(Number(l[1]))) {
      const item = lesson(units.get(Number(l[1])), Number(l[2]));
      if (!item.body) { name(item, l[3], 3); item.body = body; }
      // "full spec below": a later section with the same number about the same thing completes it; one about something else does not
      else if (item.body.length < 200 && sameSubject(item.title, l[3])) item.body = `${item.body}\n\n${body}`;
    }
  }

  // 2. tables: a course map ("4. Before signature | 4.1 ... · 4.2 ...") and per-lesson rows ("0.1 Welcome | teaches | exercise")
  let header = [];
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim().startsWith('|')) { header = []; continue; }
    const row = cells(lines[i]);
    if (/^[\s|:-]+$/.test(lines[i])) continue;
    if (!header.length) { header = row.map(c => plain(c).toLowerCase()); continue; }
    const unitCell = row.map(c => /^(?:unit |module )?(\d{1,2})[.:]\s+(\D.{1,100})$/i.exec(plain(c))).find(Boolean);
    const listCell = unitCell && row.find(c => new RegExp(`(^|[·;>]\\s*)${unitCell[1]}\\.\\d{1,2}\\s`).test(plain(c)));
    if (listCell) {
      const u = unit(Number(unitCell[1]));
      name(u, unitCell[2], 2);
      for (const part of plain(listCell).split(/\s*(?:·|<br\s*\/?>|;)\s*(?=\d{1,2}\.\d)/i)) {
        const m = /^(\d{1,2})\.(\d{1,2})\s+(.+)$/.exec(part);
        if (m && Number(m[1]) === u.num) name(lesson(u, Number(m[2])), m[3], 2);
      }
      continue;
    }
    const first = /^(\d{1,2})\.(\d{1,2})\s+(\D.*)$/.exec(plain(row[0]));
    if (first && units.has(Number(first[1]))) {
      const item = lesson(units.get(Number(first[1])), Number(first[2]));
      name(item, first[3], 1);
      item.row = row.map((c, j) => `${header[j] || ''}: ${plain(c)}`).join('\n');
      item.teaches = plain(row[header.findIndex(h => /teach|cover|content/.test(h))] || '');
      item.exercise = plain(row[header.findIndex(h => /exercise|activity/.test(h))] || '');
    }
  }

  const list = [...units.values()].filter(u => u.lessons.size && u.title).sort((a, b) => a.num - b.num);
  if (list.length < 2) return null;
  return list.map(u => {
    const blocks = blocksOf(u.body);
    const said = (re) => textOf(blocks.find(b => re.test(b.label))).replace(/^["“]|["”]$/g, '');
    return {
      num: u.num, title: u.title,
      description: clip(said(/^(unit |module )?description$/), 1400),
      objectives: itemsOf(blocks.find(b => /^(unit |module )?goal$/.test(b.label))).slice(0, 5),
      lessons: [...u.lessons.entries()].sort((a, b) => a[0] - b[0]).map(([k, l]) => {
        const fields = lessonFields(l.body);
        if (l.teaches) {
          if (!fields.summary) fields.summary = clip(sentence(l.teaches), 1400);
          if (!fields.keyPoints.length) fields.keyPoints = l.teaches.split(/\s*;\s*/).map(x => sentence(x).replace(/\.$/, '')).filter(x => x.length > 2).slice(0, 12);
        }
        if (l.exercise && !fields.include) fields.include = `Exercise: ${l.exercise}`;
        return { number: `${u.num}.${k}`, title: l.title, source: [l.row, l.body].filter(Boolean).join('\n\n'), fields };
      }),
    };
  });
}
