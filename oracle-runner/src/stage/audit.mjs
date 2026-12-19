// The screen must show what Soomy says. This audit reads a script the way a strict reviewer would and reports every place where the voice and the
// picture part ways. It is part of the engine, so it holds for every course:
//   1. The first scene opens with Soomy greeting the student and welcoming them to SpotCLM Academy (not at the end).
//   2. Every key term Soomy says (an acronym such as CLM, a name, a word he stresses) is on the screen of that scene.
//   3. Every part the card shows (a panel, a block, a marker) is talked about in the narration.
//   4. Overall, enough of what he says can be seen: a scene whose card has almost nothing to do with the narration is wrong.
// Problems are things to fix (the AI is asked to fix them); warnings are for the course team.
import { splitSentences } from './text.mjs';
import { itemIds, overflowsOfScene } from './cards.mjs';
import { layoutOfScene, layoutAdvice } from './layout.mjs';
import { spellProblems } from './spell.mjs';

const STOP = new Set(('about above after again against also always another around because become before being below between both bring brings cannot could every first from give '
  + 'going great having here into just keep know learn learns least little look made make makes many might more most much must need never next often only other over really right same '
  + 'should since some still such take than that their them then there these they thing things think this those three through today under until using very want wants well were what '
  + 'when where which while will with within without would your yours you also ready start starts together').split(' '));
const SKIP_ACRONYMS = new Set(['OK', 'AM', 'PM', 'US', 'UK', 'EU', 'II', 'III', 'IV', 'TV', 'ID']);
// numbers and names the show's own card templates use (the example paper "Service Agreement, 1 March 2026", the "Phone plan, 12 months, 20 a month")
const TEMPLATE_NUMS = new Set(['2026', '12', '20']);
const SHOW_NAMES = new Set(['spotclm']);

const strings = (o, out = []) => {
  if (typeof o === 'string') out.push(o);
  else if (Array.isArray(o)) o.forEach(v => strings(v, out));
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) if (!['id', 'icon', 'color', 'x', 'from', 'to'].includes(k)) strings(v, out);
  return out;
};
const words = (s, min = 5) => [...new Set((String(s).toLowerCase().match(new RegExp(`[a-z]{${min},}`, 'g')) || []).filter(w => !STOP.has(w)))];

/** Everything written on a scene's screen, lower case. The opening card always carries the welcome banner. */
export function screenText(sc) {
  const t = strings(sc.card?.data || {}).join(' ');
  return (t + ' spotclm academy' + (sc.card?.type === 'hook' ? ' welcome to spotclm academy soomy your instructor' : '')).toLowerCase();   // the logo is on every card
}

const stem = (w) => w.slice(0, Math.max(4, w.length - 2));
const GREETING = /welcome to spot\s?clm academy/i;

/** The key terms Soomy stresses in a scene: **bold** words, "quoted" terms, acronyms (CLM) and joined names (SpotCLM). */
export function keyTerms(narration) {
  const out = new Set();
  for (const m of String(narration).matchAll(/\*\*([^*]{2,40})\*\*/g)) { const t = m[1].trim(); if (!/[!?.]$/.test(t)) out.add(t); }   // a stressed term, not an exclamation
  const plain = String(narration).replace(/\*\*/g, '');
  for (const m of plain.matchAll(/\b[A-Z]{2,6}\b/g)) if (!SKIP_ACRONYMS.has(m[0])) out.add(m[0]);
  for (const m of plain.matchAll(/\b[A-Z][a-z]+[A-Z][A-Za-z]*\b/g)) out.add(m[0]);
  return [...out];
}

/** Is this whole word or acronym written on the scene's screen? ("CLM" is not found inside "SpotCLM".) */
export const onScreen = (screen, t) => new RegExp(`(^|[^a-z])${String(t).toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z])`).test(screen);
export const REPEATS_WELCOME = /welcome|spot\s?clm|academy/i;

// The longer texts a card shows (not its titles and labels, which Soomy names on purpose so the student knows where to look).
function bodyTexts(card) {
  const d = card?.data || {}, out = [];
  const add = (v) => { if (typeof v === 'string' && v.trim()) out.push(v); };
  if (card?.type === 'define') { add(d.meaning); add(d.example?.l1); add(d.example?.l2); add(d.why); add(d.mistake?.text); add(d.think); }
  if (card?.type === 'steps') { for (const p of d.panels || []) { add(p.l1); add(p.l2); } for (const x of Object.values(d.details || {})) { add(x?.h1); add(x?.h2); add(x?.example?.l1); add(x?.example?.l2); add(x?.tip); for (const m of Array.isArray(x?.map) ? x.map : []) { add(m?.life); add(m?.contract); } } }
  if (card?.type === 'anatomy') for (const b of d.blocks || []) { add(b.sub); add(b.text); }
  if (card?.type === 'timeline') { add(d.subtitle); add(d.bracket?.label); for (const x of d.stats || []) add(x.label); }
  if (card?.type === 'hook') add(d.subtitle);
  return out;
}

/**
 * The screen texts Soomy reads out instead of explaining: a text of five or more words counts as read when at least three quarters of its words
 * fall inside runs of four words that the narration says in the same order. [{ text, share }]
 */
export function readAloud(sc) {
  const toks = (x) => String(x).toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').split(/\s+/).filter(Boolean);
  const nt = toks(sc.narration || ''), grams = new Set();
  for (let i = 0; i + 4 <= nt.length; i++) grams.add(nt.slice(i, i + 4).join(' '));
  const out = [];
  for (const text of bodyTexts(sc.card)) {
    const t = toks(text);
    if (t.length < 5) continue;
    const hit = new Array(t.length).fill(false);
    for (let i = 0; i + 4 <= t.length; i++) if (grams.has(t.slice(i, i + 4).join(' '))) for (let k = i; k < i + 4; k++) hit[k] = true;
    const share = hit.filter(Boolean).length / t.length;
    if (share >= 0.75) out.push({ text, share });
  }
  return out;
}

export function auditScript(script, { firstLesson = false, sourceText, scenesOnly = false, lessonTitle = '' } = {}) {
  const problems = [], warnings = [];
  const sc = script.scenes || [];
  if (!scenesOnly) {
    if (firstLesson && !sc.some(s => s.card?.type === 'cast')) problems.push('this is the first lesson of the course, so scene 2 must be a "cast" scene that introduces Soomy, Indoo (hint bubbles, the chirp, the Ask Indoo AI button) and Lily (the student\'s stand-in whose questions appear in a bubble)');
    if (sc[0]?.card?.type === 'hook' && (sc[0].card.data?.learn || []).length < 2) problems.push('scene 1 (the hook card) needs a "learn" list of 2 or 3 short points saying what the student will learn, each shown as Soomy says it');

    // 1. the opening
    const first = sc[0];
    if (first && !first.quiz) {
      const s0 = splitSentences(first.narration)[0]?.text || '';
      if (!GREETING.test(s0) || !/soomy/i.test(s0)) problems.push(`scene 1 must open with Soomy greeting the student and welcoming them to SpotCLM Academy in the FIRST sentence (for example "Hello, I'm Soomy, and welcome to SpotCLM Academy."), not later`);
    }
  }

  // lessons teach, they never sell: sales and promotion are separate free videos
  const SALES = /\b(buy now|enrol(?:l)? now|sign up for|subscribe to|special offer|limited offer|best price|money-back|upgrade to|our other courses|our paid courses|join our|refer a friend)\b/i;
  sc.forEach((s, i) => { if (!s.quiz && SALES.test(`${s.narration || ''} ${JSON.stringify(s.card?.data || {})}`)) problems.push(`scene ${i + 1} (${s.id}): this reads like sales or promotion ("${(`${s.narration || ''}`.match(SALES) || JSON.stringify(s.card?.data || {}).match(SALES) || [''])[0]}"); lessons only teach, so remove it`); });
  // the same sentence said twice in a row (a pause previews the next scene, then that scene opens with the very same words) sounds like a glitch
  const longSentences = (t) => String(t || '').split(/(?<=[.!?])\s+/).map(x => x.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim()).filter(x => x.split(' ').length >= 5);
  sc.forEach((s, i) => {
    if (i === 0 || s.quiz || sc[i - 1].quiz) return;
    const before = new Set(longSentences(sc[i - 1].narration)), again = longSentences(s.narration).find(x => before.has(x));
    if (again) problems.push(`scene ${i + 1} (${s.id}): it repeats a sentence scene ${i} already said ("${again.slice(0, 60)}"); open this scene in new words`);
  });
  const allIds = sc.flatMap(x => [x.id, ...(x.card ? itemIds(x.card) : [])]).filter(Boolean);
  sc.forEach((s, i) => {
    if (s.quiz || !s.card) return;
    const n = i + 1, where = `scene ${n} (${s.id})`, screen = screenText(s), narr = s.narration;
    if (s.card.type === 'hook' && REPEATS_WELCOME.test(`${s.card.data?.title1 || ''} ${s.card.data?.title2 || ''}`)) problems.push(`${where}: the opening card's title repeats the welcome (the welcome banner already says "Welcome to SpotCLM Academy" and long words get cut off); make title1/title2 name what THIS lesson is about, for example "What is" / "CLM?"`);
    const narrLower = narr.toLowerCase();
    // the opening card's title names what THIS lesson is about ("Lesson 3 / Defining a CLM" for a lesson on contracts is wrong)
    if (s.card.type === 'hook' && lessonTitle) {
      const stems = (t) => (String(t).toLowerCase().match(/[a-z]{4,}/g) || []).filter(w => !STOP.has(w) && !['what', 'lesson', 'unit'].includes(w)).map(w => w.slice(0, 5));    // "contract" and "contracts" share a stem
      const own = new Set([...stems(lessonTitle), ...stems((s.card.data?.learn || []).join(' '))]), mine = stems(`${s.card.data?.title1 || ''} ${s.card.data?.title2 || ''}`);
      if (mine.length && !mine.some(w => own.has(w))) problems.push(`${where}: the opening card's title "${s.card.data?.title1 || ''} ${s.card.data?.title2 || ''}" does not name what this lesson is about ("${lessonTitle}"); make title1/title2 the topic, for example "What is a" / "contract?" (not "Lesson 3")`);
    }

    // 2. key terms that are said must be seen
    const missing = s.card.type === 'cast' ? [] : keyTerms(narr).filter(t => !onScreen(screen, t));
    if (missing.length) {
      const place = { hook: 'in one of the "learn" points (for example "What CLM is") or in title1/title2', story: 'in the text of a row of the paper (for example "CLM: read the contract")', define: 'in the term, the full name or the meaning', steps: 'in a panel name, a panel line or a details line', anatomy: 'in a block title or a block line', timeline: 'in the title, the subtitle or a marker label' }[s.card.type] || 'on the card';
      const them = missing.length > 1 ? 'them' : 'it';
      problems.push(`${where}: Soomy says ${missing.slice(0, 3).map(t => `"${t}"`).join(', ')} but nothing on that scene's screen shows ${them}; write ${them} ${place}, or stop saying ${them} in the narration`);
    }

    // a stray prefix in a card title ("CLM · Meet your classroom") is never right: titles are written whole
    for (const [k, v] of Object.entries(s.card.data || {})) if (['title', 'heading', 'subtitle'].includes(k) && /^[A-Z]{2,6}\s[·|:\-–]\s/.test(String(v))) problems.push(`${where}: the card ${k} "${String(v).slice(0, 50)}" starts with a stray prefix; write the ${k} as one clean phrase`);
    // 3. every part of the card is talked about
    const order = itemIds(s.card).filter(id => id !== 'title' && id !== 'bubble' && id !== 'welcome');
    if (s.card.type === 'steps' || s.card.type === 'anatomy') {
      const d = s.card.data || {};
      const parts = s.card.type === 'steps' ? (d.panels || []).map(p => ({ id: p.id, name: p.name })) : (d.blocks || []).map(b => ({ id: b.id, name: b.title }));
      for (const p of parts) {
        const w = words(p.name, 4);
        if (w.length && !w.every(x => narrLower.includes(stem(x)))) problems.push(`${where}: the card shows "${p.name}" but Soomy never says it with those words; say "${p.name}" in the narration when he reaches it`);
      }
    }
    if (s.card.type === 'cast') for (const p of (s.card.data?.people || [])) if (p.name && !narrLower.includes(String(p.name).toLowerCase())) problems.push(`${where}: the card shows ${p.name} but Soomy never names ${p.name} in the narration; introduce them by name`);
    // the first word of the term ("Renew/Change/End" -> "renew"), compared with the narration's words, so punctuation never hides a match
    const termWord = String(s.card.data?.term || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)[0];
    if (s.card.type === 'define' && termWord && !narrLower.split(/[^a-z0-9]+/).some(w => w === termWord || w.startsWith(stem(termWord)))) problems.push(`${where}: the card defines "${s.card.data.term}" but Soomy never says it; say the term while he defines it`);
    if (s.card.type === 'timeline') for (const m of (s.card.data?.markers || [])) {
      const w4 = (String(m.label || '').toLowerCase().match(/[a-z]{4,}/g) || []);
      if (w4.length && !w4.some(x => narrLower.includes(stem(x)))) problems.push(`${where}: the timeline shows "${m.label}" but Soomy never talks about it; name it in the narration`);
    }
    // Soomy counts "first ... fourth": the card has to show that many items (never four narrated and two drawn)
    const ORD = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'];
    const said = ORD.map((o, i) => (new RegExp('(^|[.!?]\\s+)' + o + '\\b', 'i').test(narr) || new RegExp('\\b' + o + '\\s+(block|step|panel|marker|item|part|stage|point|pillar|element|role|idea)s?\\b', 'i').test(narr)) ? i + 1 : 0).filter(Boolean);   // "First, ..." and "The third block is ..."
    const maxOrd = Math.max(0, ...said), minOrd = said.length ? Math.min(...said) : 0;
    // a scene that carries on a longer list ("Fourth ... Fifth ... Sixth" over three panels) counts from where it starts
    const counted = minOrd > 1 ? maxOrd - minOrd + 1 : maxOrd;
    const dd = s.card.data || {};
    const shown = { steps: dd.panels?.length, anatomy: dd.blocks?.length, timeline: dd.markers?.length, story: dd.paper?.rows?.length, hook: dd.learn?.length }[s.card.type];
    if (maxOrd >= 2 && shown != null && shown < counted) problems.push(`${where}: Soomy counts up to "${ORD[maxOrd - 1]}" but the card shows only ${shown} item${shown === 1 ? '' : 's'}; show every item he names (or count fewer)`);
    // nothing on screen that he never names: the rows of a story card too
    if (s.card.type === 'story') for (const r of (dd.paper?.rows || [])) {
      const w4 = words(String(r.text || ''), 4);
      if (w4.length && !w4.some(x => narrLower.includes(stem(x)))) problems.push(`${where}: the card row "${r.text}" is on screen but Soomy never talks about it; name it in the narration`);
    }
    // pointing is never a stand-in for teaching: "the note in the margin explains why it matters." says nothing
    if (/\b(explains?|says|shows|tells you)\s+why\s+(it|this)\s+matters\s*[.!?]/i.test(narr) || /\b(note|example)\b[^.!?]{0,40}\b(shows|explains?|says)\s+(it|this)\s*[.!?]/i.test(narr)) problems.push(`${where}: Soomy points at a part of the card ("explains why it matters") without saying what it says; say the reason or the example in his own words in that sentence`);
    // the video never judges an answer (the player does that from data)
    if (/\b(is correct|that is right|that's right|the right answer|correct answer|the answer is)\b/i.test(narr)) problems.push(`${where}: the narration judges or gives an answer ("is correct", "the answer is"); the player does that, so teach the idea instead`);
    // the lesson's own facts only: no invented numbers or company names (the show's template examples are allowed)
    if (sourceText !== undefined) {
      const src = String(sourceText).toLowerCase().replace(/,/g, ''), own = `${narr} ${strings(s.card.data || {}).join(' ')}`, bad = [];
      for (const m of own.matchAll(/\$?\d[\d,.]*\d/g)) { const n = m[0].replace(/[$,]/g, ''); if (!TEMPLATE_NUMS.has(n) && !src.includes(n)) bad.push(m[0]); }
      for (const m of own.matchAll(/\b[A-Z][a-z]+[A-Z][A-Za-z]*\b/g)) if (!SHOW_NAMES.has(m[0].toLowerCase()) && !src.includes(m[0].toLowerCase())) bad.push(m[0]);
      if (bad.length) problems.push(`${where}: ${[...new Set(bad)].slice(0, 3).map(b => `"${b}"`).join(', ')} is not in the lesson text; use only the lesson's own facts, names and numbers (say "a cleaning company", not an invented name)`);
    }
    // capitals are for the screen: a label such as EXAMPLE is never spoken, and amounts in words ("five hundred dollars") are numbers too
    const caps = [...new Set((narr.match(/\b[A-Z]{5,}\b/g) || []))];
    if (caps.length) problems.push(`${where}: ${caps.slice(0, 3).map(c => `"${c}"`).join(', ')} is written in capitals in the narration; capitals are for screen labels, so write it as a normal word or leave it out`);
    if (sourceText !== undefined) {
      const src = String(sourceText).toLowerCase(), amounts = [...new Set([...(`${narr} ${strings(s.card.data || {}).join(' ')}`).matchAll(/\b(hundreds?|thousands?|millions?|billions?|dollars?|euros?|pounds?|rupees?|cents?)\b/gi)].map(m => m[0].toLowerCase()).filter(a => !src.includes(a)))];
      if (amounts.length) problems.push(`${where}: an amount of money ("${amounts.slice(0, 2).join('", "')}") is not in the lesson text; do not invent prices or amounts, describe the exchange in plain words instead`);
    }
    // an objective pasted into the sentence reads wrongly aloud ("you will see Identify the parties")
    const spliced = narr.match(/\b(?:see|learn|understand|explore|discover|meet)\s+(?:to\s+)?(Identify|Explain|Define|Name|Apply|Compare|Describe|Know|Recognize|List|Understand)\b/);
    if (spliced) problems.push(`${where}: "${spliced[0]}" reads wrongly aloud (a learning goal pasted into the sentence); say it naturally, for example "First you will see what a contract is"`);
    // a lesson never calls itself the first lesson unless it is
    if (!firstLesson && /\b(first lesson|end of (?:our|the) first|beginning of (?:our|the) course)\b/i.test(narr)) problems.push(`${where}: this is not the first lesson of the course, so do not call it that`);
    // text that does not fit its box
    for (const o of overflowsOfScene(s).slice(0, 3)) problems.push(`${where}: the text "${o.text}" is too wide for its place on the card (${o.width}px needed, ${o.maxW}px available); write a shorter one`);
    // the screen as drawn (layout.mjs): a scene that breaks a layout rule is sent back on its own
    for (const p of layoutOfScene(s, { ids: allIds }).slice(0, 3)) problems.push(`${where}: ${layoutAdvice(p)}`);
    void order;

    // 3b. Soomy explains the screen, he does not read it out: the card holds the short version, the voice adds the meaning, the example and the why
    const read = readAloud(s);
    if (read.length) {
      const msg = `${where}: Soomy reads the screen out word for word (${read.slice(0, 2).map(r => `"${r.text}"`).join(', ')}); the student can already read that, so keep the card text short and have Soomy explain it in other words: what it means, an example, why it matters, and where to look ("on the right", "the second panel")`;
      (read.length >= 2 ? problems : warnings).push(msg);
    }

    // 4. overall: enough of what he says can be seen (a story scene is mostly Lily's panel, so it is judged on key terms only)
    if (s.card.type !== 'story') {
      const nw = words(narr);
      const seen = nw.filter(w => screen.includes(stem(w)));
      const ratio = nw.length ? seen.length / nw.length : 1;
      const floor = s.card.type === 'hook' ? 0.12 : 0.15;     // he explains in his own words, so much of what he says is not printed; a floor still catches a card about something else
      if (ratio < floor) problems.push(`${where}: only ${Math.round(ratio * 100)}% of the ideas Soomy talks about appear on the screen (the card shows "${strings(s.card.data).slice(0, 4).join(' / ').slice(0, 80)}"); make the card show what he is explaining`);
    }
  });
  if (sourceText !== undefined) problems.push(...spellProblems(script, sourceText));
  return { problems, warnings };
}
