// ST11: turn a document's own structure into plan entries, with no AI and nothing invented. Two shapes are read:
// - a slide deck (the text the PowerPoint reader makes: "Slide 3", its lines, "Speaker notes: ..."): a slide with only a title starts a module,
//   every other slide is a lesson whose lines become key points and whose speaker notes become the summary;
// - a document with headings ("#" marks from Word's heading styles or a PDF's markdown): the top heading level that repeats gives the modules,
//   the next level gives the lessons, and the text under each lesson gives its summary and key points.
// Numbered documents ("Unit 1", "1.2 ...") keep the exact reader in fromDocument.ts; this is for the rest.

export interface TextLesson { title: string; summary: string; keyPoints: string[]; resourceId: string }
export interface TextModule { title: string; description: string; lessons: TextLesson[] }
export interface TextOutline { modules: TextModule[]; from: 'slides' | 'headings'; cut: boolean }

export const CAPS = { modules: 12, lessonsPerModule: 15, lessons: 80, keyPoints: 6, summary: 600, line: 300, title: 200 };

const clip = (s: string, n: number) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1).replace(/\s+\S*$/, '')}…` : t; };
const BULLET = /^\s*(?:[-*•▪◦]|\d{1,2}[.)])\s+/;
const usable = (s: string) => s.replace(/\s+/g, ' ').trim().length > 1;

function cap(modules: TextModule[], from: TextOutline['from']): TextOutline {
  let left = CAPS.lessons, cut = false;
  const out: TextModule[] = [];
  for (const m of modules.filter(x => x.lessons.length)) {
    if (out.length >= CAPS.modules || left <= 0) { cut = true; break; }
    const lessons = m.lessons.slice(0, Math.min(CAPS.lessonsPerModule, left));
    if (lessons.length < m.lessons.length) cut = true;
    left -= lessons.length;
    out.push({ ...m, lessons });
  }
  return { modules: out, from, cut };
}

function detail(lines: string[], resourceId: string, title: string): TextLesson {
  const points: string[] = [], prose: string[] = [];
  for (const raw of lines) {
    if (!usable(raw)) continue;
    if (BULLET.test(raw)) points.push(clip(raw.replace(BULLET, ''), CAPS.line));
    else prose.push(raw.trim());
  }
  // a short line with no full stop under a heading reads like a point too, when there is no list
  if (!points.length) for (const p of prose.filter(p => p.length <= 120 && !/[.!?]$/.test(p))) points.push(clip(p, CAPS.line));
  const summary = clip(prose.filter(p => /[.!?]$/.test(p) || p.length > 120).join(' '), CAPS.summary);
  return { title: clip(title, CAPS.title), summary, keyPoints: points.slice(0, CAPS.keyPoints), resourceId };
}

/** A slide deck as plan entries, or null when the text is not a deck of at least three slides. */
export function outlineFromSlides(text: string, resourceId: string, name: string): TextOutline | null {
  const parts = text.split(/^Slide \d+\s*$/m).slice(1);
  if (parts.length < 3) return null;
  const modules: TextModule[] = [];
  const current = () => modules[modules.length - 1] || (modules.push({ title: clip(name.replace(/\.[^.]+$/, ''), CAPS.title) || 'Slides', description: '', lessons: [] }), modules[modules.length - 1]);
  parts.forEach((p, i) => {
    const [body, notes = ''] = p.split(/^Speaker notes:\s*/m);
    const lines = body.split('\n').map(l => l.trim()).filter(usable);
    if (!lines.length) return;
    const [title, ...rest] = lines;
    if (!rest.length && !usable(notes)) {
      // a slide with only a title: the deck's own title page, or the start of a section
      if (i === 0) return;
      modules.push({ title: clip(title, CAPS.title), description: '', lessons: [] });
      return;
    }
    const l = detail(rest, resourceId, title);
    if (usable(notes)) l.summary = clip(notes, CAPS.summary);
    current().lessons.push(l);
  });
  const o = cap(modules, 'slides');
  return o.modules.reduce((n, m) => n + m.lessons.length, 0) >= 3 ? o : null;
}

/** A document's headings as plan entries, or null when it has no usable heading structure. */
export function outlineFromHeadings(text: string, resourceId: string, name: string): TextOutline | null {
  const lines = text.split('\n');
  const heads: { at: number; level: number; title: string }[] = [];
  lines.forEach((l, at) => { const m = /^(#{1,4})\s+(.{1,300})$/.exec(l.trim()); if (m && usable(m[2])) heads.push({ at, level: m[1].length, title: m[2].replace(/#+\s*$/, '').trim() }); });
  if (heads.length < 3) return null;
  const levels = [...new Set(heads.map(h => h.level))].sort();
  const top = levels.find(l => heads.filter(h => h.level === l).length >= 2);
  if (top === undefined) return null;
  const below = levels.find(l => l > top);
  const lessonLevel = below ?? top;
  const modules: TextModule[] = [];
  const intro: string[] = [];
  heads.forEach((h, i) => {
    const end = heads.slice(i + 1).find(n => n.level <= Math.max(h.level, lessonLevel))?.at ?? lines.length;
    const nextAny = heads[i + 1]?.at ?? lines.length;
    if (h.level === top && below !== undefined) {
      modules.push({ title: clip(h.title, CAPS.title), description: clip(lines.slice(h.at + 1, nextAny).filter(l => usable(l) && !BULLET.test(l)).join(' '), CAPS.summary), lessons: [] });
    } else if (h.level === lessonLevel) {
      if (!modules.length) modules.push({ title: clip(name.replace(/\.[^.]+$/, ''), CAPS.title) || 'Module 1', description: '', lessons: [] });
      modules[modules.length - 1].lessons.push(detail(lines.slice(h.at + 1, end).filter(l => !/^#{1,4}\s/.test(l.trim())), resourceId, h.title));
    } else if (h.level < top) intro.push(h.title);
  });
  const o = cap(modules, 'headings');
  return o.modules.reduce((n, m) => n + m.lessons.length, 0) >= 3 ? o : null;
}

/** Every attached document read for its own structure, slides first. Documents with neither shape are left out. */
export function outlineFromTexts(resources: { id: string; name: string; text: string }[]): (TextOutline & { used: string[] }) | null {
  const parts = resources.map(r => ({ r, o: outlineFromSlides(r.text, r.id, r.name) || outlineFromHeadings(r.text, r.id, r.name) })).filter(x => x.o);
  if (!parts.length) return null;
  const joined = cap(parts.flatMap(x => x.o!.modules), parts.every(x => x.o!.from === 'slides') ? 'slides' : 'headings');
  return { ...joined, cut: joined.cut || parts.some(x => x.o!.cut), used: parts.map(x => x.r.id) };
}
