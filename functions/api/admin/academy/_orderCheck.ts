// The order check (Q14): an idea used before the lesson that teaches it, and lessons that overlap. Read from the plan, so it works before any text or video exists,
// and it is free (no AI). A "term" is a glossary term or the title of a lesson. Pure functions only.
import type { DiscoveryDoc } from './_discovery';

export interface OrderIssue { kind: 'ahead' | 'overlap'; lessonIds: string[]; text: string }

const STOP = new Set('a an the and or of to in on for with from by at as is are be it its this that these those your you how what why when which about into over under more most using use via vs'.split(' '));
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(w => w && !STOP.has(w));
const phrase = (s: string) => words(s).join(' ');
const has = (hay: string, needle: string) => !!needle && needle.length >= 4 && ` ${hay} `.includes(` ${needle} `);

export function orderCheck(doc: DiscoveryDoc): OrderIssue[] {
  const lessons = doc.modules.flatMap(m => m.lessons.map(l => ({ l, m })));
  const out: OrderIssue[] = [];

  // concepts and where each is taught: the first lesson whose title or objectives carry it
  const concepts = new Map<string, { label: string; at: number }>();
  const addConcept = (label: string, at: number) => { const k = phrase(label); if (k && !concepts.has(k)) concepts.set(k, { label, at }); };
  // a one-word title is only a concept when it is a long, specific word: "Match" or "Review" would flag half the plan
  lessons.forEach(({ l }, i) => { const w = words(l.title); if (w.length === 1 && w[0].length < 8) return; addConcept(l.title, i); });
  for (const g of doc.glossary) {
    const k = phrase(g.term);
    const at = lessons.findIndex(({ l }) => has(phrase([l.title, ...l.objectives, ...l.keyPoints].join(' ')), k));
    if (at >= 0 && !concepts.has(k)) concepts.set(k, { label: g.term, at });
  }
  lessons.forEach(({ l }, i) => {
    const used = phrase([l.summary, l.example, l.mistake, ...l.keyPoints, ...l.objectives].join(' '));
    for (const [k, c] of concepts) {
      if (c.at <= i) continue;                                       // taught earlier, or in this very lesson
      if (has(used, k)) out.push({ kind: 'ahead', lessonIds: [l.id, lessons[c.at].l.id], text: `"${l.title}" uses "${c.label}", which "${lessons[c.at].l.title}" teaches later. Move the lesson that teaches it earlier, or explain it here.` });
    }
  });

  // overlap: nearly the same title and goals
  const bag = (l: { title: string; objectives: string[] }) => new Set(words([l.title, ...l.objectives].join(' ')));
  for (let i = 0; i < lessons.length; i++) for (let j = i + 1; j < lessons.length; j++) {
    const a = bag(lessons[i].l), b = bag(lessons[j].l);
    if (a.size < 3 || b.size < 3) continue;
    const inter = [...a].filter(x => b.has(x)).length, jac = inter / (a.size + b.size - inter);
    if (jac >= 0.6 || phrase(lessons[i].l.title) === phrase(lessons[j].l.title)) out.push({ kind: 'overlap', lessonIds: [lessons[i].l.id, lessons[j].l.id], text: `"${lessons[i].l.title}" and "${lessons[j].l.title}" cover almost the same ground. Merge them, or make their goals different.` });
  }
  return out;
}
