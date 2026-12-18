// Pure helpers for the lesson reading area: cutting the notes into chapters, how long they take to read, and a small markdown
// transform that turns a quote into a callout and "**Term:** meaning" paragraphs into key-term cards. No React, so it is unit-tested.

export interface Chapter {
  /** The chapter's heading, or null for text that comes before the first heading (the lead-in). */
  title: string | null;
  /** The markdown of the chapter without its heading line. */
  body: string;
  words: number;
}

const WORDS_PER_MINUTE = 200;
export const countWords = (text: string) => (text.trim() ? text.trim().split(/\s+/).length : 0);
/** Whole minutes to read, at least 1 for anything with real text, 0 for next to nothing. */
export const readingMinutes = (words: number) => (words < 40 ? 0 : Math.max(1, Math.round(words / WORDS_PER_MINUTE)));

/** Cuts markdown into chapters at its level 1 and level 2 headings. Headings inside a code fence are left alone. */
export function splitChapters(markdown: string): Chapter[] {
  const lines = String(markdown || '').replace(/\r\n?/g, '\n').split('\n');
  const chapters: { title: string | null; lines: string[] }[] = [{ title: null, lines: [] }];
  let fence: string | null = null;
  for (const line of lines) {
    const f = /^\s*(```+|~~~+)/.exec(line);
    if (f) { const mark = f[1][0]; fence = fence === null ? mark : fence === mark ? null : fence; }
    const h = fence === null ? /^#{1,2}\s+(.+?)\s*#*\s*$/.exec(line) : null;
    if (h) chapters.push({ title: h[1].replace(/\*\*|__|`/g, '').trim(), lines: [] });
    else chapters[chapters.length - 1].lines.push(line);
  }
  return chapters
    .map(c => { const body = c.lines.join('\n').trim(); return { title: c.title, body, words: countWords(body) + (c.title ? countWords(c.title) : 0) }; })
    .filter(c => c.title !== null || c.body.length > 0);
}

// ---- callouts and key terms ------------------------------------------------------------------------------------------------------
export type CalloutKind = 'idea' | 'tip' | 'warning' | 'example' | 'important';
const CALLOUT_LABELS: Record<string, { kind: CalloutKind; label: string }> = {
  remember: { kind: 'idea', label: 'Remember' }, 'key idea': { kind: 'idea', label: 'Key idea' }, 'why it matters': { kind: 'idea', label: 'Why it matters' },
  note: { kind: 'idea', label: 'Note' }, tip: { kind: 'tip', label: 'Tip' }, warning: { kind: 'warning', label: 'Watch out' }, caution: { kind: 'warning', label: 'Watch out' },
  'watch out': { kind: 'warning', label: 'Watch out' }, example: { kind: 'example', label: 'Example' }, 'in practice': { kind: 'example', label: 'In practice' },
};
const RESERVED = new Set(Object.keys(CALLOUT_LABELS));

/** GitHub-style callouts: a quote whose first line is `[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]` or `[!CAUTION]` (and "did you know"). */
export const GITHUB_CALLOUTS: Record<string, { kind: CalloutKind; label: string }> = {
  note: { kind: 'idea', label: 'Note' }, tip: { kind: 'tip', label: 'Tip' }, important: { kind: 'important', label: 'Important' },
  warning: { kind: 'warning', label: 'Warning' }, caution: { kind: 'warning', label: 'Caution' },
  example: { kind: 'example', label: 'Example' }, 'did-you-know': { kind: 'tip', label: 'Did you know?' },
};
const MARKER = /^\s*\[!([A-Za-z][A-Za-z-]*)\][ \t]*\n?/;

/**
 * Tidies stored lesson text before it is read or cut into chapters: text saved with its line breaks written out as `\n` is given its real
 * line breaks back, and the stray tags that came from templates (`<did-you-know>`, a lone "did-you-know") become a callout or disappear,
 * so nobody reads raw markup. Code blocks are left exactly as they are. Safe to run twice.
 */
export function cleanLessonText(raw: string): string {
  let text = String(raw ?? '');
  const real = (text.match(/\n/g) || []).length;
  const escaped = (text.match(/\\n/g) || []).length;
  if (escaped > 0 && escaped > real) text = text.replace(/\\r\\n|\\n/g, '\n').replace(/\\t/g, '\t');
  text = text.replace(/\r\n?/g, '\n');
  const parts = text.split(/(^[ \t]*(?:```|~~~)[\s\S]*?^[ \t]*(?:```|~~~)[ \t]*$)/m);
  return parts.map((part, i) => {
    if (i % 2 === 1) return part;
    return part
      // <did-you-know>text</did-you-know> becomes a callout; any other made-up tag with a dash is dropped and its text kept
      .replace(/<(did-you-know|tip|note|important|warning|caution|example)>\s*([\s\S]*?)\s*<\/\1>/gi, (_m, k: string, body: string) => `\n\n${body.split('\n').map(l => `> ${l}`.trimEnd()).reduce((a, l) => `${a}\n${l}`, `> [!${k.toUpperCase()}]`)}\n\n`)
      .replace(/<\/?[a-z]+(?:-[a-z]+)+(?:\s[^>]*)?\/?>/gi, '')
      // a line that is only the word "did-you-know" (a template left it behind)
      .replace(/<p>\s*did-you-know\s*<\/p>/gi, '')
      .replace(/^[ \t]*(?:<p>\s*)?did-you-know(?:\s*<\/p>)?[ \t]*$/gim, '')
      .replace(/\n{4,}/g, '\n\n\n');
  }).join('');
}

type Node = { type: string; value?: string; children?: Node[]; data?: Record<string, unknown> };
const plain = (n: Node): string => (n.value ?? '') + (n.children || []).map(plain).join('');
const isTerm = (n: Node | undefined) => !!n && n.type === 'strong' && /:\s*$/.test(plain(n)) && plain(n).replace(/:\s*$/, '').trim().length > 0 && plain(n).length <= 60 && !RESERVED.has(plain(n).replace(/:\s*$/, '').trim().toLowerCase());

/** Splits a paragraph that starts with a bold term and a colon into term/meaning pairs, or null when it is ordinary prose. */
export function termPairs(children: Node[]): { term: Node; meaning: Node[] }[] | null {
  if (!isTerm(children[0])) return null;
  const pairs: { term: Node; meaning: Node[] }[] = [];
  for (const c of children) {
    if (isTerm(c)) pairs.push({ term: c, meaning: [] });
    else pairs[pairs.length - 1].meaning.push(c);
  }
  // Every term needs some meaning, and a long run of prose is a paragraph that merely starts bold, not a definition.
  if (pairs.some(p => !p.meaning.length || plain({ type: 'x', children: p.meaning }).trim().length === 0)) return null;
  if (pairs.reduce((n, p) => n + plain({ type: 'x', children: p.meaning }).length, 0) > 420) return null;
  return pairs;
}

const attrs = (node: Node, name: string, props: Record<string, unknown>) => { node.data = { ...(node.data || {}), hName: name, hProperties: props }; };

/** remark plugin: marks quotes as callouts (with an optional "**Tip:**" style label) and rewrites term paragraphs as definition lists. */
export function remarkReader() {
  const walk = (node: Node, inQuote: boolean, top: boolean) => {
    const kids = node.children;
    if (!kids) return;
    for (const child of kids) {
      if (child.type === 'blockquote') {
        let kind: CalloutKind = 'idea', label = 'Remember';
        const first = child.children?.[0];
        const lead = first?.type === 'paragraph' ? first.children?.[0] : undefined;
        const gh = lead?.type === 'text' && lead.value ? MARKER.exec(lead.value) : null;
        const ghHit = gh ? GITHUB_CALLOUTS[gh[1].toLowerCase()] : undefined;
        if (gh && ghHit && lead) {
          kind = ghHit.kind; label = ghHit.label;
          lead.value = (lead.value as string).slice(gh[0].length);
          if (!lead.value && first) first.children = (first.children || []).slice(1);
        } else if (first?.type === 'paragraph' && first.children?.[0]?.type === 'strong') {
          const name = plain(first.children[0]).replace(/:\s*$/, '').trim().toLowerCase();
          const hit = CALLOUT_LABELS[name];
          if (hit) {
            kind = hit.kind; label = hit.label;
            first.children = first.children.slice(1);
            const next = first.children[0];
            if (next?.type === 'text' && next.value) next.value = next.value.replace(/^\s*[:\-–—]?\s*/, '');
          }
        }
        attrs(child, 'blockquote', { 'data-callout': kind, 'data-label': label });
        walk(child, true, false);
      } else if (child.type === 'paragraph' && top && !inQuote && child.children) {
        const pairs = termPairs(child.children);
        if (pairs) {
          const items: Node[] = pairs.map(({ term, meaning }) => {
            const dt: Node = { type: 'strong', children: [{ type: 'text', value: plain(term).replace(/:\s*$/, '').trim() }] };
            attrs(dt, 'dt', {});
            const first = meaning[0];
            if (first?.type === 'text' && first.value) first.value = first.value.replace(/^\s+/, '');
            const dd: Node = { type: 'paragraph', children: meaning };
            attrs(dd, 'dd', {});
            const wrap: Node = { type: 'paragraph', children: [dt, dd] };
            attrs(wrap, 'div', { className: 'reader-def' });
            return wrap;
          });
          child.children = items;
          attrs(child, 'dl', { className: 'reader-defs' });
        }
      } else walk(child, inQuote, false);
    }
  };
  return (tree: Node) => walk(tree, false, true);
}

/** How the reader's chapters are numbered in the route: only titled chapters get a stop. */
export const stopsOf = <T extends { title: string | null }>(chapters: T[]) => chapters.filter(c => c.title);
