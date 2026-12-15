// The ready-to-publish asset pack (A1-A6): made on the creation side and part of the Publish ready check.
//   images (A1): a course cover, a share image and a thumbnail per lesson, drawn from the SpotCLM brand template as SVG files (template rendering, no image model);
//   text (A2, A3, X11, X12): description, learning outcomes, SEO title, meta description, tagline and tags, drafted from the plan with no AI call, edited and approved by an admin;
//   out of date (A6): every piece records what it was made from, and is marked out of date when the title, the plan or a lesson changes.
// Pure functions only; course-assets.ts reads the facts and stores the pieces.

export const NAVY = '#0a255c', SKY = '#38bdf8';

export interface PackFacts {
  title: string; level: string; category: string; duration: string; description: string;
  goal: string; audience: string; topic: string;
  moduleTitles: string[]; lessons: { id: string; title: string }[]; objectives: string[]; keywords: string[];
}
export const KINDS = ['cover', 'share_image', 'lesson_thumb', 'description', 'outcomes', 'seo_title', 'meta_description', 'tagline', 'tags', 'instructor_bio'] as const;
export type Kind = typeof KINDS[number];
export const IMAGE_KINDS = new Set<Kind>(['cover', 'share_image', 'lesson_thumb']);
export const SIZES: Record<string, { w: number; h: number }> = { cover: { w: 1280, h: 720 }, share_image: { w: 1200, h: 630 }, lesson_thumb: { w: 640, h: 360 } };

const clip = (s: string, n: number) => { const t = s.replace(/\s+/g, ' ').trim(); if (t.length <= n) return t; const cut = t.slice(0, n - 1); const sp = cut.lastIndexOf(' '); return (sp > n * 0.6 ? cut.slice(0, sp) : cut).replace(/[ ,;:.-]+$/, '') + '…'; };
const sentence = (s: string) => { const t = s.replace(/\s+/g, ' ').trim(); return t && !/[.!?]$/.test(t) ? `${t}.` : t; };
const uniq = (a: string[]) => { const seen = new Set<string>(); return a.filter(x => { const k = x.toLowerCase(); if (!x || seen.has(k)) return false; seen.add(k); return true; }); };

// ---------------------------------------------------------------- text drafts (A2, A3, X11)
export interface TextDraft { description: string; outcomes: string[]; seo_title: string; meta_description: string; tagline: string; tags: string[]; instructor_bio: string }

export function draftText(f: PackFacts): TextDraft {
  const goal = sentence(f.goal || f.description || `A ${f.level.toLowerCase()} course on ${f.topic || f.title}`);
  const who = f.audience ? ` Made for ${f.audience.replace(/^for\s+/i, '').replace(/\.$/, '')}.` : '';
  const outcomes = uniq(f.objectives.map(o => o.replace(/^[-•\s]+/, '').replace(/\.$/, ''))).slice(0, 6);
  const lower = (t: string) => `${t.charAt(0).toLowerCase()}${t.slice(1)}`;
  const fallback = [...f.moduleTitles.map(m => `Work confidently with ${lower(m)}`), ...f.lessons.map(l => `Explain ${lower(l.title)}`)].slice(0, 6);
  const seoSuffix = ' | SpotCLM Academy';
  return {
    description: clip(`${goal}${who}`, 600),
    outcomes: outcomes.length ? outcomes : fallback,
    seo_title: clip(f.title, 60 - seoSuffix.length) + seoSuffix,
    meta_description: clip(`${f.title}: ${goal} ${f.level} level${f.duration ? `, ${f.duration}` : ''}.`, 155),
    tagline: clip(f.goal ? f.goal.split(/(?<=[.!?])\s/)[0] : `${f.title}, step by step`, 90),
    tags: uniq([...f.keywords, f.category, ...f.moduleTitles.slice(0, 4)].map(t => t.trim()).filter(t => t.length >= 3 && t.length <= 30)).slice(0, 8),
    instructor_bio: 'Taught by the SpotCLM Academy team: contract lifecycle management practitioners who build and run these tools every day.',
  };
}

// ---------------------------------------------------------------- images (A1, X9)
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Breaks a title into lines of at most `max` characters; the last line gets an ellipsis if the title does not fit in `lines` lines. */
export function wrapTitle(title: string, max: number, lines: number): { lines: string[]; truncated: boolean } {
  const out: string[] = []; let cur = '';
  for (const w of title.replace(/\s+/g, ' ').trim().split(' ')) {
    if (!cur) cur = w; else if ((cur + ' ' + w).length <= max) cur += ' ' + w; else { out.push(cur); cur = w; }
  }
  if (cur) out.push(cur);
  if (out.length <= lines) return { lines: out, truncated: false };
  const kept = out.slice(0, lines); kept[lines - 1] = clip(kept[lines - 1] + ' …', max);
  return { lines: kept, truncated: true };
}

export interface ImageResult { svg: string; alt: string; width: number; height: number; readable: boolean; problems: string[] }
/** The phone check (X9): on a 360 px wide screen the title must still be at least 14 px, and it must fit in the lines it has. */
export const PHONE_WIDTH = 360, MIN_PHONE_FONT = 14;

export function renderImage(kind: 'cover' | 'share_image' | 'lesson_thumb', o: { title: string; subtitle?: string; courseTitle?: string }): ImageResult {
  const { w, h } = SIZES[kind];
  const lines = kind === 'lesson_thumb' ? 3 : 3;
  const base = kind === 'lesson_thumb' ? 44 : kind === 'share_image' ? 64 : 72;
  const maxChars = Math.floor((w * 0.84) / (base * 0.55));
  let font = base;
  let wrapped = wrapTitle(o.title, maxChars, lines);
  // a long title gets a smaller font before it is cut, but never one that is unreadable on a phone
  const floor = Math.ceil(MIN_PHONE_FONT * (w / PHONE_WIDTH));
  while (wrapped.truncated && font - 4 >= floor) { font -= 4; wrapped = wrapTitle(o.title, Math.floor((w * 0.84) / (font * 0.55)), lines); }
  const problems: string[] = [];
  if (wrapped.truncated) problems.push('The title is too long to stay readable at phone size; shorten it.');
  const phoneFont = font * (PHONE_WIDTH / w);
  if (phoneFont < MIN_PHONE_FONT) problems.push('The title would be smaller than 14 px on a phone.');
  const pad = Math.round(w * 0.07), lh = Math.round(font * 1.18);
  const top = Math.round(h * 0.5 - (wrapped.lines.length * lh) / 2 + font * 0.8);
  const sub = o.subtitle ? clip(o.subtitle, 60) : '';
  const brandSize = Math.round(h * 0.045);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(`Cover for ${o.title}`)}">
<rect width="${w}" height="${h}" fill="${NAVY}"/>
<g fill="none" stroke="#fff" stroke-opacity="0.18" stroke-width="3" stroke-linecap="round"><rect x="${Math.round(w * 0.66)}" y="${Math.round(h * 0.12)}" width="${Math.round(w * 0.26)}" height="${Math.round(h * 0.34)}" rx="14"/><path d="M${Math.round(w * 0.66)} ${Math.round(h * 0.62)} H${Math.round(w * 0.92)} M${Math.round(w * 0.66)} ${Math.round(h * 0.7)} H${Math.round(w * 0.84)}"/></g>
<circle cx="${pad + 8}" cy="${Math.round(h * 0.13)}" r="8" fill="${SKY}"/>
<text x="${pad + 28}" y="${Math.round(h * 0.13) + brandSize * 0.35}" font-family="Inter, Arial, sans-serif" font-size="${brandSize}" font-weight="700" fill="#fff" letter-spacing="1">SpotCLM</text>
${wrapped.lines.map((l, i) => `<text x="${pad}" y="${top + i * lh}" font-family="Inter, Arial, sans-serif" font-size="${font}" font-weight="700" fill="#fff">${esc(l)}</text>`).join('\n')}
${sub ? `<text x="${pad}" y="${top + wrapped.lines.length * lh + Math.round(font * 0.2)}" font-family="Inter, Arial, sans-serif" font-size="${Math.round(font * 0.42)}" fill="${SKY}">${esc(sub)}</text>` : ''}
</svg>`;
  const alt = kind === 'lesson_thumb' ? `Thumbnail for the lesson "${o.title}"${o.courseTitle ? ` in ${o.courseTitle}` : ''}, on the SpotCLM navy background.` : `${kind === 'share_image' ? 'Share image' : 'Cover image'} for the course "${o.title}", on the SpotCLM navy background.`;
  return { svg, alt, width: w, height: h, readable: problems.length === 0, problems };
}

// ---------------------------------------------------------------- what each piece was made from (A6)
export function fnv(s: string): string { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16).padStart(8, '0'); }

/** The facts a piece depends on. When they change, the piece is out of date. */
export function sourceHash(kind: Kind, f: PackFacts, ref = ''): string {
  switch (kind) {
    case 'cover': case 'share_image': return fnv(JSON.stringify([f.title, f.level, f.category]));
    case 'lesson_thumb': return fnv(JSON.stringify([f.title, f.lessons.find(l => l.id === ref)?.title || '']));
    case 'seo_title': case 'tagline': return fnv(JSON.stringify([f.title, f.goal]));
    case 'instructor_bio': return fnv('bio');
    default: return fnv(JSON.stringify([f.title, f.goal, f.audience, f.level, f.duration, f.objectives, f.moduleTitles]));
  }
}

export interface PieceState { kind: Kind; ref: string; status: 'draft' | 'approved'; stale: boolean; content: any }
/** A piece is out of date when what it was made from is not what the course says now. */
export const isStale = (row: { kind: Kind; ref: string; source_hash: string }, f: PackFacts) => !!row.source_hash && row.source_hash !== sourceHash(row.kind, f, row.ref);

/** The pieces a course still lacks for Publish (A5): the required ones that are not approved, or are out of date. */
export const REQUIRED = ['cover', 'share_image', 'description', 'outcomes', 'seo_title', 'meta_description'] as const;
export function missingRequired(rows: { kind: Kind; status: string; ref: string; source_hash: string }[], f: PackFacts): string[] {
  return REQUIRED.filter(k => !rows.some(r => r.kind === k && r.status === 'approved' && !isStale(r, f)));
}

/** Limits the text fields obey (what search engines and share cards show). */
export const LIMITS = { seo_title: 60, meta_description: 155, tagline: 90, description: 600, outcome: 140, outcomes: 8, tags: 10 } as const;
export function checkText(kind: Kind, content: any): string[] {
  const out: string[] = [];
  if (kind === 'seo_title' && String(content?.text || '').length > LIMITS.seo_title) out.push(`The SEO title is over ${LIMITS.seo_title} characters.`);
  if (kind === 'meta_description' && String(content?.text || '').length > LIMITS.meta_description) out.push(`The meta description is over ${LIMITS.meta_description} characters.`);
  if (kind === 'tagline' && String(content?.text || '').length > LIMITS.tagline) out.push(`The tagline is over ${LIMITS.tagline} characters.`);
  if (['description', 'seo_title', 'meta_description', 'tagline'].includes(kind) && String(content?.text || '').trim().length < 10) out.push('This text is too short to publish.');
  if (kind === 'outcomes') { const l: unknown[] = Array.isArray(content?.items) ? content.items : []; if (l.length < 2) out.push('List at least two learning outcomes.'); if (l.length > LIMITS.outcomes) out.push(`List at most ${LIMITS.outcomes} outcomes.`); if (l.some(x => String(x).length > LIMITS.outcome)) out.push(`Keep each outcome under ${LIMITS.outcome} characters.`); }
  return out;
}

/** What approved pieces write onto the course itself: the visible fields, and the page content kept in page_json. */
export function courseFieldsFrom(rows: { kind: Kind; ref: string; status: string; content: any }[], pageNow: Record<string, any> = {}): { columns: Record<string, string>; page: Record<string, any> } {
  const ok = rows.filter(r => r.status === 'approved' && !r.ref);
  const get = (k: Kind) => ok.find(r => r.kind === k)?.content;
  const columns: Record<string, string> = {}, page: Record<string, any> = { ...pageNow };
  if (get('description')?.text) columns.description = String(get('description').text);
  if (get('tagline')?.text) columns.subtitle = String(get('tagline').text);
  if (Array.isArray(get('tags')?.items)) columns.keywords = get('tags').items.join(', ');
  if (get('cover')?.url) { columns.thumbnail_url = get('cover').url; columns.banner_url = get('cover').url; }
  if (get('share_image')?.url) page.share_image_url = get('share_image').url;
  if (Array.isArray(get('outcomes')?.items)) page.outcomes = get('outcomes').items;
  if (get('seo_title')?.text) page.seo_title = get('seo_title').text;
  if (get('meta_description')?.text) page.meta_description = get('meta_description').text;
  if (get('instructor_bio')?.text) page.instructor_bio = get('instructor_bio').text;
  return { columns, page };
}
