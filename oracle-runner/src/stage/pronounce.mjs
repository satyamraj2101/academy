// What the voice is given to say. Written text uses short forms that a voice model reads wrongly ("Ltd" came out as "litd", "Inc" as "ink"); a person reading
// aloud says the full word. This turns the short forms into the words, ONLY for the voice: the captions and the card on screen keep the original
// spelling, so what is read always matches what is shown (the caption says "Harbor Print Ltd", the voice says "Harbor Print Limited").
const WORDS = [
  // company forms
  [/\bLtd\b\.?/g, 'Limited'], [/\bPvt\b\.?/g, 'Private'], [/\bPte\b\.?/g, 'Private'], [/\bInc\b\.?/g, 'Incorporated'], [/\bCorp\b\.?/g, 'Corporation'],
  [/\bCo\.(?=\s|$)/g, 'Company'], [/\bLLC\b/g, 'L L C'], [/\bLLP\b/g, 'L L P'], [/\bPLC\b/g, 'P L C'],
  // titles
  [/\bMr\.(?=\s)/g, 'Mister'], [/\bMrs\.(?=\s)/g, 'Missus'], [/\bMs\.(?=\s)/g, 'Miz'], [/\bDr\.(?=\s)/g, 'Doctor'], [/\bProf\.(?=\s)/g, 'Professor'],
  [/\bJr\.(?=[\s,]|$)/g, 'Junior'], [/\bSr\.(?=[\s,]|$)/g, 'Senior'],
  // common short forms
  [/\bvs\.?(?=\s)/gi, 'versus'], [/\be\.g\./gi, 'for example'], [/\bi\.e\./gi, 'that is'], [/\betc\./gi, 'et cetera'], [/\bapprox\./gi, 'approximately'],
  [/\bincl\./gi, 'including'], [/\bexcl\./gi, 'excluding'], [/\bDept\./g, 'Department'], [/\bGovt\./g, 'Government'], [/\bw\/(?=\s)/g, 'with'],
  [/\bT&Cs\b/g, 'terms and conditions'], [/\bNo\.\s*(?=\d)/g, 'number '], [/(\d)\s*%/g, '$1 percent'], [/\s&\s/g, ' and '], [/\band\/or\b/gi, 'and or'],
];

// X1: a course's own pronunciation list (vendor names, CLM terms), kept on the site and sent with the approved script as script.pronounce.
// Each written form, as a whole word and in the same case, is said the course's way; longest first, so "SAP Ariba" wins over "SAP".
// The site does the same for its preview (functions/api/admin/academy/_videoVoice.ts).
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Only well-formed entries, at most 150, each written form once. */
export function cleanCourseWords(list) {
  if (!Array.isArray(list)) return [];
  const out = [], seen = new Set();
  for (const e of list.slice(0, 150)) {
    const written = typeof e?.written === 'string' ? e.written.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
    const say = typeof e?.say === 'string' ? e.say.replace(/[<>{}]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) : '';
    if (!written || !say || seen.has(written)) continue;
    seen.add(written); out.push({ written, say });
  }
  return out;
}
export function withCourseWords(text, list) {
  const words = cleanCourseWords(list);
  const t = String(text ?? '');
  if (!words.length) return t;
  words.sort((a, b) => b.written.length - a.written.length);
  const say = new Map(words.map(e => [e.written, e.say]));
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.map(e => escRe(e.written)).join('|')})(?![\\p{L}\\p{N}])`, 'gu');
  return t.replace(re, m => say.get(m) ?? m);
}

/** The text as it should be spoken. The same text if nothing needs changing. `courseWords` is the course's own list (X1), used first. */
export function forVoice(text, courseWords) {
  let t = withCourseWords(text, courseWords);
  for (const [re, to] of WORDS) t = t.replace(re, to);
  return t.replace(/\s{2,}/g, ' ').replace(/\s+([,.;:!?])/g, '$1');
}

// Short forms that end in a full stop in the middle of a sentence. A sentence does not end after them, so the voice must not stop there.
const ALWAYS_INSIDE = /(?:\b(?:Mr|Mrs|Ms|Dr|Prof|vs|Dept|Govt|approx|incl|excl)|\be\.g|\bi\.e|\bNo(?=\.\s*\d))\.$/i;
const COMPANY = /\b(?:Ltd|Pvt|Pte|Inc|Corp|Co)\.$/;
/** Should a sentence break after this piece? `next` is what follows it. A company form ends a sentence only when the next word starts with a capital letter. */
export function endsSentence(piece, next) {
  const t = String(piece).trim();
  if (ALWAYS_INSIDE.test(t)) return false;
  if (COMPANY.test(t) && next && /^\s*[a-z(,]/.test(next)) return false;
  return true;
}
