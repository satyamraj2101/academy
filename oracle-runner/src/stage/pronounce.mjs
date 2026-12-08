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

/** The text as it should be spoken. The same text if nothing needs changing. */
export function forVoice(text) {
  let t = String(text ?? '');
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
