// The preview check for lesson text, run before a course is published: what a learner would see as raw markup. The reader cleans most of it up when it
// draws the lesson (src/lib/reader.ts), but an author should know, and fix it at the source. Pure function, shared by both builds.

/** Callout words the reader draws as a box: > [!NOTE] and the like. */
export const KNOWN_CALLOUTS = ['note', 'tip', 'important', 'warning', 'caution', 'example', 'did-you-know'];

/** What is wrong with this text when it is shown to a learner, one plain sentence each. Empty means it reads cleanly. */
export function rawMarkupIssues(raw: unknown): string[] {
  const text = String(raw ?? '');
  if (!text.trim()) return [];
  const out: string[] = [];
  const real = (text.match(/\n/g) || []).length;
  const escaped = (text.match(/\\n/g) || []).length;
  if (escaped > 0 && escaped > real) out.push('the text has its line breaks written out as \\n, so it would run together');
  for (const m of text.matchAll(/\[!([A-Za-z][A-Za-z-]*)\]/g)) {
    if (!KNOWN_CALLOUTS.includes(m[1].toLowerCase())) { out.push(`"[!${m[1]}]" is not a callout type the reader knows (use NOTE, TIP, IMPORTANT, WARNING or CAUTION)`); break; }
  }
  const tag = /<\/?([a-z]+(?:-[a-z]+)+)(?:\s[^>]*)?>/i.exec(text);
  if (tag && !KNOWN_CALLOUTS.includes(tag[1].toLowerCase())) out.push(`the tag <${tag[1]}> is not something the reader can draw`);
  if (/(^|\n|<p>)\s*did-you-know\s*($|\n|<\/p>)/i.test(text)) out.push('a stray "did-you-know" placeholder is left in the text');
  return out;
}
