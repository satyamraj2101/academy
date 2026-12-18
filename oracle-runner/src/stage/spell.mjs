// Spelling and cut-off words, checked offline against an English dictionary. A word cut in half on a card ("Academ") is not a word either,
// so the same check catches text that was trimmed to fit. Words from the lesson text itself, names of the show and the usual CLM vocabulary are fine.
import nspell from 'nspell';
import dictionary from 'dictionary-en';

let speller;
const get = () => (speller ||= nspell(dictionary));

const ALLOW = new Set(('clm spotclm soomy indoo lily ai okay ok yay hooray wow oops repo repos info admin admins docs config configs spec specs demo demos auth login logins signup app apps dev devs ops intro starship classroom jellyfish roadmap checklist upskill onboard workstream stakeholders esign esignature esignatures redline redlines redlining playbook playbooks counterparty counterparties '
  + 'stakeholder stakeholders signatory signatories onboarding offboarding workflow workflows repository repositories lifecycle metadata dashboard dashboards '
  + 'procurement indemnity indemnities sla slas nda ndas msa msas sow sows kpi kpis saas api apis crm erp erps cpq vendor vendors upsell renewals autorenewal '
  + 'unsigned preapproved intake templating templated clause clauses amendment amendments addendum addenda subcontract subcontractor subcontractors').split(/\s+/));

// the front of a hyphenated word is a real prefix, not a word cut off: pre-approval, non-binding, co-signer, self-service
const PREFIXES = new Set('pre post non re co sub multi semi inter over under mis dis anti self cross pro ex vice de un out'.split(' '));

const strings = (o, out = []) => {
  if (typeof o === 'string') out.push(o);
  else if (Array.isArray(o)) o.forEach(v => strings(v, out));
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) if (!['id', 'icon', 'color', 'face', 'pose', 'mood', 'camera'].includes(k)) strings(v, out);
  return out;
};

/** The words in `text` that are not English words, not in `known`, and not obvious names or acronyms. */
export function misspelled(text, known = new Set()) {
  const sp = get(), bad = new Set();
  const clean = String(text).replace(/\*\*/g, '');
  const names = new Set();     // capitalised words that do not start a sentence or a line are names (Acme, Crumb), not misspellings
  for (const m of clean.matchAll(/\b([A-Z][a-z]+)\b/g)) { const before = clean.slice(0, m.index); if (!/\n\s*$/.test(before) && /[a-z,;]/.test(before.trimEnd().slice(-1))) names.add(m[1].toLowerCase()); }
  for (const raw of clean.match(/[A-Za-z][A-Za-z'’-]*[A-Za-z]|[A-Za-z]/g) || []) {
    const w = raw.replace(/['’]s$/i, '').replace(/['’]$/, '');
    const pieces = w.split('-');
    for (const [i, part] of pieces.entries()) {
      if (i < pieces.length - 1 && PREFIXES.has(part.toLowerCase())) continue;
      if (part.length <= 2 || /^[A-Z0-9]+$/.test(part) || /[a-z][A-Z]/.test(part)) continue;     // short, ACRONYM, or a joined name such as SpotCLM
      const low = part.toLowerCase();
      if (ALLOW.has(low) || known.has(low) || names.has(low) || sp.correct(part) || sp.correct(low)) continue;
      // ordinary words with a prefix the dictionary lacks (untracked, rebuild, nonbinding, prepaid)
      if (['un', 're', 'non', 'pre', 'multi', 'over', 'under', 'dis', 'mis', 'semi', 'co', 'sub', 'inter'].some(p => low.startsWith(p) && low.length > p.length + 3 && sp.correct(low.slice(p.length)))) continue;
      bad.add(part);
    }
  }
  return [...bad];
}

// Stock names a model reaches for when it invents an example ("Acme", "John"). A real lesson that uses one has it in its text, so it is allowed then.
const STOCK_NAMES = new Set('acme globex initech contoso umbrella hooli wayne stark john jane mary alice bob charlie sarah mike tom anna lee smith jones priya maria david emma sam peter linda carol james robert michael'.split(' '));
const COMPANY = /\b([A-Z][a-z]{2,}(?:\s[A-Z][a-z]{2,})?)\s(?:Corp|Corporation|Inc|Ltd|LLC|Co|Industries|Group|Holdings|Bank|Labs?|Solutions|Systems|Partners)\b/g;

/** Names an author invented: a company-style name ("Acme Corp", "Northwind Ltd"), a stock first name, or a capitalised non-English word that is not in the lesson text. */
export function inventedNames(text, sourceText = '') {
  const sp = get(), src = String(sourceText).toLowerCase(), t = String(text), out = new Set();
  const inLesson = (w) => src.includes(w.toLowerCase());
  for (const m of t.matchAll(COMPANY)) if (!inLesson(m[1])) out.add(m[0]);
  const covered = [...out].join(' ');
  for (const w of t.match(/\b[A-Z][a-z]{2,}\b/g) || []) {
    if (covered.includes(w) || inLesson(w) || ALLOW.has(w.toLowerCase())) continue;
    if (STOCK_NAMES.has(w.toLowerCase()) || (!sp.correct(w) && !sp.correct(w.toLowerCase()))) out.add(w);
  }
  return [...out];
}

/** Is this an ordinary English word (as written, or in lower case)? */
export const isWord = (w) => get().correct(w) || get().correct(String(w).toLowerCase());

export const wordsOfText = (t) => new Set((String(t).toLowerCase().match(/[a-z][a-z'-]*[a-z]/g) || []));

/** Spelling problems in a script (narration, everything written on the cards, questions), a few per scene. */
export function spellProblems(script, sourceText = '') {
  const known = wordsOfText(sourceText), problems = [];
  const all = (script.scenes || []).map(sc => strings([sc.narration, sc.card?.data, sc.quiz, sc.lily?.say, sc.indoo?.say, sc.hint, sc.terms]).join(' ')).join(' ');
  const count = new Map(); for (const w of all.toLowerCase().match(/[a-z][a-z'-]*[a-z]/g) || []) count.set(w, (count.get(w) || 0) + 1);
  for (const [w, n] of count) if (n >= 3) known.add(w);
  (script.scenes || []).forEach((sc, i) => {
    const text = strings([sc.narration, sc.card?.data, sc.quiz, sc.lily?.say, sc.indoo?.say, sc.hint, sc.terms]).join(' \n ');
    const bad = misspelled(text, known).slice(0, 4);
    if (bad.length) problems.push(`scene ${i + 1} (${sc.id}): ${bad.map(w => `"${w}"`).join(', ')} ${bad.length > 1 ? 'look' : 'looks'} misspelled or cut off; fix the spelling or use a shorter text that fits`);
  });
  return problems;
}
