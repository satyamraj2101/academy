// X13: a one-page summary of a lesson that learners can download, made from the lesson's own text (the approved text, once the
// course is published). Headings become the parts of the page, with the lesson's own bullet points under each; where a part has no
// list, the first sentence of each paragraph stands in. Bold words become key terms. Kept to about one printed page.
// Pure and shared: the course player builds the page in the learner's browser, and the lesson editor previews it.

export const SUMMARY_BLOCK = 'summary';
export const PAGE_WORDS = 380;
const MAX_POINTS = 4, MAX_TERMS = 8;

export interface LessonSummary { title: string; parts: { heading: string; points: string[] }[]; terms: string[]; words: number; cut: boolean }

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
/** Markdown to plain words: links keep their text, emphasis and code marks go, html tags go. */
export const plainText = (s: string) => s
  .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
  .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  .replace(/<[^>]+>/g, '')
  .replace(/(\*\*|__|\*|_|`)/g, '')
  .replace(/\s+/g, ' ').trim();
const firstSentence = (p: string) => { const t = plainText(p); const m = /^(.{20,220}?[.!?])(\s|$)/.exec(t); return m ? m[1] : t.slice(0, 200); };

/** The summary of a lesson from its text blocks (markdown), in order. */
export function summaryOf(title: string, texts: string[]): LessonSummary {
  const parts: { heading: string; points: string[]; prose: string[] }[] = [];
  const terms: string[] = [];
  const part = () => parts[parts.length - 1] || (parts.push({ heading: '', points: [], prose: [] }), parts[parts.length - 1]);
  for (const text of texts) {
    for (const m of text.matchAll(/\*\*([^*\n]{2,60})\*\*/g)) { const t = plainText(m[1]).replace(/[:.]$/, ''); if (t && !terms.some(x => x.toLowerCase() === t.toLowerCase())) terms.push(t); }
    let para: string[] = [];
    const endPara = () => { if (para.length) part().prose.push(para.join(' ')); para = []; };
    for (const raw of text.split('\n')) {
      const line = raw.trim();
      const h = /^#{1,4}\s+(.+)$/.exec(line);
      if (h) { endPara(); parts.push({ heading: plainText(h[1]), points: [], prose: [] }); continue; }
      const b = /^(?:[-*+•]|\d{1,2}[.)])\s+(.+)$/.exec(line);
      if (b) { endPara(); const t = plainText(b[1]); if (t) part().points.push(t); continue; }
      if (!line || /^(>|\||```|---)/.test(line)) { endPara(); continue; }
      para.push(line);
    }
    endPara();
  }
  let budget = PAGE_WORDS, cut = false;
  const out: LessonSummary['parts'] = [];
  for (const p of parts) {
    const pts = (p.points.length ? p.points : p.prose.map(firstSentence)).filter(Boolean).slice(0, MAX_POINTS);
    if (!pts.length && !p.heading) continue;
    const kept: string[] = [];
    for (const x of pts) { const n = words(x); if (n > budget) { cut = true; break; } kept.push(x); budget -= n; }
    out.push({ heading: p.heading, points: kept });
    if (kept.length < pts.length || p.points.length > MAX_POINTS) cut = true;
    if (budget <= 0) { cut = true; break; }
  }
  const useful = out.filter(p => p.points.length);
  return { title: plainText(title), parts: useful, terms: terms.slice(0, MAX_TERMS), words: PAGE_WORDS - budget, cut };
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** The summary as a page of its own, laid out for one printed A4 or Letter page. Every word is escaped; the page loads nothing. */
export function summaryHtml(s: LessonSummary, course: string): string {
  const parts = s.parts.map(p => `${p.heading ? `<h2>${esc(p.heading)}</h2>` : ''}<ul>${p.points.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`).join('');
  const terms = s.terms.length ? `<h2>Key terms</h2><p class="terms">${s.terms.map(esc).join(' · ')}</p>` : '';
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${esc(s.title)}: summary</title>
<style>@page{size:auto;margin:16mm}body{font:14px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#0f172a;max-width:720px;margin:24px auto;padding:0 16px}
h1{font-size:22px;margin:0 0 2px}.course{color:#475569;margin:0 0 16px}h2{font-size:15px;margin:14px 0 4px}ul{margin:0;padding-left:20px}li{margin:2px 0}
.terms{margin:0}footer{margin-top:20px;color:#64748b;font-size:12px}</style></head>
<body><h1>${esc(s.title)}</h1><p class="course">${esc(course)}: one-page summary</p>${parts}${terms}
<footer>SpotCLM Academy. A summary of the lesson; the lesson itself has the full explanation and examples.</footer></body></html>`;
}

/** A safe file name for the download. */
export const summaryFileName = (title: string) => `${(plainText(title).replace(/[^\w -]+/g, '').trim().replace(/\s+/g, '-') || 'lesson').slice(0, 60)}-summary.html`;
