// The rules of ONE course, read from its plan (brief, requirements, glossary, lesson notes) and obeyed by the script writer, the checks and the review.
//
//   rulesFromPlan(plan, { lessonId })  -> a plain JSON rule set (nothing to compile, safe to store with a draft)
//   courseRulesBlock(rules)            -> the hard rules as text for every prompt (writer, planner, reviewers)
//   checkScene / checkScript           -> hard checks in code, with plain reasons (a problem is fixed by rewriting only that scene)
//   termOrderProblems                  -> a term may only be used once its lesson (or an earlier one) has taught it
//   lengthReport                       -> a plain warning when a script is too short or too long for the course's minutes per lesson
//   applyCourseRules / forCourse       -> the engine's own template text follows the course (no "!" when the course forbids it)
//
// A course with no plan, or a plan with no requirements, gets NO rules and the engine behaves as it always did.
import { estimateMinutes } from '../batch.mjs';
import { isWord } from './spell.mjs';

const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const lines = (v) => (Array.isArray(v) ? v : []).map(x => String(x || '').trim()).filter(Boolean);

// What the engine says on its own behalf in a quiz scene.
export const quizLine = (rules) => (rules?.noExclamation ? 'Quiz time.' : 'Quiz time!');

// ------------------------------------------------------------------ reading the plan
const SUFFIX = /\s+(?:Co\.?|Inc\.?|Ltd\.?|LLC|Corp\.?|Software|Foods|Print|Health|Components)$/i;

/** "Crumb & Co. (bakery chain), Harbor Print (printing) ..." -> [{ name, about, aliases }] */
export function approvedNamesFrom(examples) {
  const text = lines(examples).join('\n'), out = [];
  const seg = text.split('\n').filter(l => /compan|fictional|made-up|made up/i.test(l)).map(l => l.slice(l.lastIndexOf(':') + 1)).join(', ') || text;
  for (const m of seg.matchAll(/(?:^|,|\band\b)\s*([A-Z][A-Za-z0-9&.' -]{1,40}?)\s*\(([^)]{1,60})\)/g)) {
    const name = m[1].trim().replace(/^and\s+/i, '').replace(/\s+$/, '');
    if (!name || out.some(o => o.name === name)) continue;
    const base = name.replace(/\.$/, ''), aliases = new Set([name, base, base.replace(/&/g, 'and'), name.replace(/&/g, 'and')]);
    const first = base.split(/\s+/)[0];
    if (first.length >= 4) aliases.add(first);
    aliases.add(base.replace(SUFFIX, '').trim());
    out.push({ name, about: m[2].trim(), aliases: [...aliases].map(a => a.trim()).filter(a => a.length >= 3 && !/[&]$/.test(a)) });
  }
  return out;
}

const nameAliases = (name) => {
  const base = String(name).replace(/\.$/, '').trim(), a = new Set([name, base, base.replace(/&/g, 'and')]);
  const first = base.split(/\s+/)[0];
  if (first.length >= 4) a.add(first);
  a.add(base.replace(SUFFIX, '').trim());
  return [...a].map(x => x.trim()).filter(x => x.length >= 3 && !/[&]$/.test(x));
};
export const DEFAULT_ASKER = { name: 'Lily', role: 'CLM analyst', how: 'a beginner who asks one short question' };

/** People named in the examples: "Meera Nair (contract manager)". Only lines that talk about people or characters. */
export function peopleFrom(examples) {
  const out = [];
  for (const line of lines(examples).filter(l => /\b(people|persons?|characters?|recurring)\b/i.test(l))) {
    const seg = line.includes(':') ? line.slice(line.lastIndexOf(':') + 1) : line;
    for (const m of seg.matchAll(/(?:^|,|\band\b)\s*([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)\s*\(([^)]{1,60})\)/g)) if (!out.some(o => o.name === m[1].trim())) out.push({ name: m[1].trim(), role: m[2].trim(), appears: '' });
  }
  return out;
}

/**
 * The course's world: example companies, recurring people, the asking character, running examples and a blocklist. A structured `plan.world` (what an admin edits)
 * wins; what is missing is read from the requirements text.
 */
export function worldFrom(plan) {
  const ex = lines(plan?.requirements?.examples), w = plan?.world && typeof plan.world === 'object' ? plan.world : {};
  const companies = (Array.isArray(w.companies) && w.companies.length ? w.companies.map(c => ({ name: String(c.name || '').trim(), about: String(c.about || c.sector || '').trim() })).filter(c => c.name) : approvedNamesFrom(ex).map(c => ({ name: c.name, about: c.about })))
    .map(c => ({ ...c, aliases: nameAliases(c.name) }));
  const people = (Array.isArray(w.people) && w.people.length ? w.people : peopleFrom(ex)).map(p => ({ name: String(p.name || '').trim(), role: String(p.role || '').trim(), appears: String(p.appears || p.how || '').trim() })).filter(p => p.name).map(p => ({ ...p, aliases: nameAliases(p.name) }));
  const running = (Array.isArray(w.running) ? w.running : []).map(r => ({ fromModule: Number(r.fromModule), toModule: Number(r.toModule), text: clip(r.text, 200) })).filter(r => r.fromModule >= 1 && r.toModule >= r.fromModule && r.text);
  for (const l of ex) { const m = /running example for modules?\s+(\d+)\s*(?:to|-|–)\s*(\d+)\s*:\s*(.+)$/i.exec(l); if (m && !running.some(r => r.fromModule === Number(m[1]) && r.toModule === Number(m[2]))) running.push({ fromModule: Number(m[1]), toModule: Number(m[2]), text: clip(m[3], 200) }); }
  const a = w.asker && w.asker.name ? w.asker : DEFAULT_ASKER;
  const asker = { name: String(a.name).trim(), role: String(a.role || DEFAULT_ASKER.role).trim(), how: String(a.how || DEFAULT_ASKER.how).trim(), look: a.look ? String(a.look).trim() : '', aliases: nameAliases(String(a.name).trim()) };
  const switches = w.rules && typeof w.rules === 'object' ? Object.fromEntries(Object.entries(w.rules).filter(([, v]) => typeof v === 'boolean')) : {};
  const blocklist = [...new Set([...(Array.isArray(w.blocklist) ? w.blocklist : []).map(x => String(x).trim()), ...ex.flatMap(l => (/^(?:never use|do not use|blocklist)\s*:/i.exec(l) ? l.slice(l.indexOf(':') + 1).split(/[;,]/).map(x => x.trim().replace(/\.$/, '')) : []))].filter(x => x.length >= 2))].slice(0, 60);
  return { companies, people, asker, running, blocklist, switches };
}

/** The rule switches as the plan's words suggest them, before anyone sets them in the world form (the form shows these as its starting values). */
export const RULE_SWITCHES = ['noExclamation', 'noMarketing', 'noProductClaims', 'noCountryLegal', 'noRealPrices', 'noRealDates', 'noRealCompanies', 'noRealWording', 'termOrder', 'unbuiltFeatures'];
export function guessSwitches(plan) {
  const req = plan?.requirements || {}, brief = plan?.brief || {};
  const avoidText = lines(req.avoid).join('\n'), tone = String(brief.tone || '');
  // a line has to ask for the rule ("no", "never", "avoid", "do not") or sit in "Must avoid": "use exclamation marks" in the tone does not switch it on
  const has = (re) => re.test(avoidText) || tone.split(/[.\n]/).some(sn => re.test(sn) && /\b(no|never|avoid|don'?t|do not|without)\b/i.test(sn));
  const companies = Array.isArray(plan?.world?.companies) && plan.world.companies.length > 0;
  return {
    noExclamation: has(/exclamation/i),
    noMarketing: has(/marketing|promotional|hype/i),
    noProductClaims: has(/\b(vendor|product)s?\b|ranking/i) && has(/\b(naming|ranking|claims?)\b/i),
    noCountryLegal: has(/legal advice for a specific country|specific country/i),
    noRealPrices: has(/real prices?/i),
    noRealDates: has(/real dates?/i),
    noRealCompanies: has(/real compan/i) || companies || approvedNamesFrom(lines(req.examples)).length > 0,
    noRealWording: has(/real contract wording|copy(?:ing)? text/i),
    termOrder: has(/before the lesson that teaches|using a term before/i) || /teach each term before/i.test(`${tone}\n${avoidText}`),
    unbuiltFeatures: has(/platform features? that are not built/i),
  };
}

/** Q11: 4 to 6 minutes, unless the plan gives this lesson an approved longer mark; then its own target (a little under to a minute over). */
export const NORMAL_MINUTES = { min: 4, max: 6 };
export function minutesFor(lesson) {
  const L = lesson?.longer;
  const t = Number(L?.minutes);
  if (L && L.approved && Number.isFinite(t) && t > NORMAL_MINUTES.max) return { min: Math.max(NORMAL_MINUTES.max, t - 2), max: t + 1, target: t, longer: true, reason: clip(L.reason, 200) };
  return { ...NORMAL_MINUTES, target: 5, longer: false, ...(L && !L.approved ? { requested: Number.isFinite(t) ? t : null } : {}) };
}

/** "free previews, timed video buttons or e-mail notifications" from a "Must avoid" line about features that are not built. */
function unbuiltFrom(avoid) {
  const out = [];
  for (const line of avoid) {
    if (!/not built|do(?:es)? not exist|not available/i.test(line) || !/feature/i.test(line)) continue;
    const tail = line.includes('such as') ? line.slice(line.indexOf('such as') + 7) : '';
    for (const part of tail.split(/,|\bor\b|\band\b/)) { const p = part.replace(/[.]+$/, '').trim(); if (p.length >= 4) out.push(p); }
  }
  return [...new Set(out)];
}

const termsOfNotes = (notes) => {
  const m = /new terms?\s*:\s*([^\n]+)/i.exec(String(notes || ''));
  return m ? m[1].split(/[;,]/).map(t => t.replace(/[.]+$/, '').trim()).filter(t => t.length >= 3 && t.length <= 60) : [];
};

/**
 * plan: { brief, requirements:{must,avoid,examples,facts}, glossary:[{term,definition}], lessons:[{ id, title, moduleNo, no, n, notes }] } (what /lesson-record sends).
 * at:   { lessonId } or { n }: where the script being written sits.
 */
export function rulesFromPlan(plan, at = {}) {
  if (!plan || typeof plan !== 'object') return null;
  const req = plan.requirements || {}, brief = plan.brief || {};
  const avoid = lines(req.avoid), examples = lines(req.examples), facts = lines(req.facts);
  const avoidText = avoid.join('\n'), toneText = `${brief.tone || ''}\n${avoidText}`;
  const has = (re) => re.test(avoidText) || re.test(String(brief.tone || ''));
  const lessons = (Array.isArray(plan.lessons) ? plan.lessons : []).map((l, i) => ({ id: l.id, title: String(l.title || ''), moduleNo: l.moduleNo || 0, no: l.no || 0, n: l.n || i + 1, notes: String(l.notes || '') }));
  const here = lessons.find(l => l.id === at.lessonId) || lessons.find(l => l.n === at.n) || null;

  const world = worldFrom(plan), approved = world.companies;
  const running = world.running[0] ? [null, world.running[0].fromModule, world.running[0].toModule, world.running[0].text] : null;
  const lessonsRaw = Array.isArray(plan.lessons) ? plan.lessons : [];

  // what each lesson teaches: "New terms: a, b" in its notes; the glossary gives the meaning
  const gloss = new Map((Array.isArray(plan.glossary) ? plan.glossary : []).map(g => [String(g.term || '').toLowerCase(), clip(g.definition, 200)]));
  const taught = new Map();
  for (const l of lessons) for (const t of termsOfNotes(l.notes)) { const k = t.toLowerCase(); if (!taught.has(k)) taught.set(k, { term: t, n: l.n, no: `${l.moduleNo}.${l.no}`, title: l.title, meaning: gloss.get(k) || '' }); }

  // F5: a switch set in the plan's world form decides; without one, the rule is guessed from the "Must avoid" lines and the tone
  const sw = world.switches || {};
  const pick = (k, guess) => (typeof sw[k] === 'boolean' ? sw[k] : guess);
  const guessed = guessSwitches(plan);
  const rules = {
    version: 1,
    course: clip(brief.topic, 120),
    noExclamation: pick('noExclamation', guessed.noExclamation),
    noMarketing: pick('noMarketing', guessed.noMarketing),
    noProductClaims: pick('noProductClaims', guessed.noProductClaims),
    noCountryLegal: pick('noCountryLegal', guessed.noCountryLegal),
    noRealPrices: pick('noRealPrices', guessed.noRealPrices),
    noRealDates: pick('noRealDates', guessed.noRealDates),
    noRealCompanies: pick('noRealCompanies', guessed.noRealCompanies),
    noRealWording: pick('noRealWording', guessed.noRealWording),
    termOrder: pick('termOrder', guessed.termOrder),
    unbuiltFeatures: pick('unbuiltFeatures', guessed.unbuiltFeatures) ? unbuiltFrom(avoid) : [],
    approvedNames: approved, people: world.people, asker: world.asker, blocklist: world.blocklist, running: world.running,
    runningExample: running ? { fromModule: Number(running[1]), toModule: Number(running[2]), text: clip(running[3], 200) } : null,
    minutes: minutesFor(here ? lessonsRaw[lessons.indexOf(here)] : null),
    tone: clip(brief.tone, 300),
    mustAvoid: avoid.map(a => clip(a, 220)).slice(0, 20),
    facts: facts.map(a => clip(a, 260)).slice(0, 40),
    glossary: [...gloss.entries()].slice(0, 160).map(([k, d]) => ({ term: k, meaning: d })),
    taught: [...taught.values()].slice(0, 400),
    here: here ? { id: here.id, n: here.n, no: `${here.moduleNo}.${here.no}`, moduleNo: here.moduleNo, title: here.title } : (at.n ? { n: at.n } : null),
    total: lessons.length,
  };
  rules.active = activeChecks(rules);
  return rules.active.length || rules.minutes.longer || approved.length || facts.length || world.people.length ? rules : null;
}

export function activeChecks(r) {
  const a = [];
  if (r.noExclamation) a.push('no exclamation marks');
  if (r.noMarketing) a.push('no marketing language');
  if (r.noProductClaims) a.push('no product, vendor or ranking claims');
  if (r.noCountryLegal) a.push('no country-specific legal advice');
  if (r.noRealPrices) a.push('no real prices');
  if (r.noRealDates) a.push('no real dates');
  if (r.noRealCompanies) a.push(r.approvedNames?.length ? `only the ${r.approvedNames.length} approved example companies` : 'no real companies');
  if (r.noRealWording) a.push('no real contract wording');
  if (r.termOrder) a.push('terms only after they are taught');
  if (r.unbuiltFeatures?.length) a.push('no unbuilt platform features');
  return a;
}

// ------------------------------------------------------------------ prompt text
export function courseRulesBlock(rules, { moduleNo } = {}) {
  if (!rules) return '';
  const L = [];
  if (rules.noExclamation) L.push('NEVER write an exclamation mark anywhere: not in narration, on a card, in a question, an option, an explanation, a hint, Indoo\'s line or Lily\'s line. End sentences with a full stop or a question mark.');
  if (rules.noMarketing) L.push('No marketing or promotional language (no "powerful", "seamless", "game-changing", "unlock", "best-in-class" and the like). Plain, factual teaching.');
  if (rules.noProductClaims) L.push('Never name, rank or make claims about any CLM product, software or vendor. Say "a CLM system" or "a tool". Never say one is best, leading or number one.');
  if (rules.noCountryLegal) L.push('No legal advice for any one country: no named country, state, statute or court. Say that the rules differ by country and a local legal reviewer decides.');
  if (rules.noRealPrices) L.push('No real prices. If an example needs a number, use a small round teaching figure from the lesson text and never a currency symbol or a quoted price.');
  if (rules.noRealDates) L.push('No real dates: no year, no calendar date. Say "day 1", "the start date", "30 days before the end".');
  if (rules.approvedNames?.length) {
    L.push(`Examples use ONLY these made-up companies: ${rules.approvedNames.map(n => `${n.name} (${n.about})`).join('; ')}. Never use any other company name, real or invented, and never a person's name unless the lesson text gives it.`);
    L.push('These approved names are the ONLY exception to the rule against inventing names: use them freely, keep each company the same kind of business in every lesson, and never give one a new role.');
    for (const r of rules.running?.length ? rules.running : (rules.runningExample ? [rules.runningExample] : [])) L.push(`Running example for modules ${r.fromModule} to ${r.toModule}: ${r.text}${moduleNo && moduleNo >= r.fromModule && moduleNo <= r.toModule ? ' THIS LESSON IS IN THOSE MODULES: use this example.' : ''}`);
  }
  if (rules.people?.length) L.push(`Recurring example people (use only when an example needs a person; same role every time): ${rules.people.map(p => `${p.name} (${p.role}${p.appears ? `; ${p.appears}` : ''})`).join('; ')}. No other person's name.`);
  if (rules.asker && rules.asker.name !== DEFAULT_ASKER.name) L.push(`The asking character in this course is ${rules.asker.name} (${rules.asker.role}), ${rules.asker.how}. Wherever these instructions say Lily, mean ${rules.asker.name}. Soomy explains everything; ${rules.asker.name} only asks.`);
  if (rules.blocklist?.length) L.push(`Never write any of these: ${rules.blocklist.join(', ')}.`);
  if (rules.noRealWording) L.push('No real contract wording and no text copied from a third-party document, template or website: describe a clause in your own plain words.');
  if (rules.unbuiltFeatures?.length) L.push(`Never describe course platform features that are not built (${rules.unbuiltFeatures.join(', ')}). Do not promise them or tell the student to use them.`);
  if (rules.termOrder) {
    const later = (rules.taught || []).filter(t => rules.here?.n && t.n > rules.here.n).slice(0, 50);
    L.push(`Use a term only after the lesson that teaches it. Terms taught later, never to be used in this lesson: ${later.length ? later.map(t => `"${t.term}" (lesson ${t.no})`).join(', ') : '(none)'}. Terms this lesson teaches: ${(rules.taught || []).filter(t => t.n === rules.here?.n).map(t => `"${t.term}"`).join(', ') || '(see the lesson text)'}.`);
  }
  if (rules.minutes?.longer) L.push(`This lesson has an approved longer video: about ${rules.minutes.target} minutes (${rules.minutes.reason}). Teach it fully enough to fill that time; never pad with invented facts.`);
  else if (rules.minutes) L.push(`Each lesson video runs ${rules.minutes.min} to ${rules.minutes.max} minutes. Teach the lesson fully within that; never pad with invented facts.`);
  if (rules.tone) L.push(`Tone: ${rules.tone}`);
  const facts = rules.facts?.length ? `\nFACTS TO RELY ON (the exact claims the videos may make about these topics; never contradict them):\n${rules.facts.map(f => `- ${f}`).join('\n')}` : '';
  return L.length || facts ? `\n\nCOURSE RULES FROM THE COURSE PLAN (hard rules: a script that breaks one is rewritten or blocked):\n${L.map(x => `- ${x}`).join('\n')}${facts}` : '';
}

/** The engine's own template text (examples, quiz line, sample paper) made to follow the course. Applied to every prompt the engine sends. */
export function forCourse(text, rules) {
  let t = String(text);
  if (!rules) return t;
  if (rules.noExclamation) t = t.replace(/\?!/g, '?').replace(/!+/g, '.').replace(/\.\.+/g, '.').replace(/ \./g, '.');
  // a sample date inside a JSON example is taken out, so the model is never shown a placeholder ("Start date") to copy onto a contract page
  if (rules.noRealDates) t = t.replace(/"date"\s*:\s*"1 March 2026"\s*,\s*/g, '').replace(/,\s*"date"\s*:\s*"1 March 2026"/g, '').replace(/1 March 2026/g, 'Start date');
  if (rules.noRealPrices) t = t.replace(/12 months · 20 a month/g, '12 months · monthly fee');
  return t;
}

// ------------------------------------------------------------------ the text a scene shows and says
const SKIP_KEYS = new Set(['id', 'icon', 'color', 'x', 'from', 'to', 'face', 'pose', 'mood', 'camera', 'at', 'before', 'item', 'focus']);
const walk = (o, label, out) => {
  if (typeof o === 'string') out.push({ label, text: o });
  else if (Array.isArray(o)) o.forEach(v => walk(v, label, out));
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) if (!SKIP_KEYS.has(k)) walk(v, label, out);
};
/** Every piece of text of a scene with where it appears (narration, card, quiz ...). */
export function sceneTexts(sc) {
  const out = [];
  walk(sc.narration, 'the narration', out); walk(sc.card?.data, 'a card', out); walk(sc.quiz, 'the quiz', out);
  walk(sc.lily?.say, 'Lily\'s question', out); walk(sc.indoo?.say, 'Indoo\'s line', out); walk(sc.hint, 'the hint', out); walk(sc.terms, 'a term note', out);
  return out;
}

const mapStrings = (o, fn) => {
  if (typeof o === 'string') return fn(o);
  if (Array.isArray(o)) return o.map(v => mapStrings(v, fn));
  if (o && typeof o === 'object') { const r = {}; for (const [k, v] of Object.entries(o)) r[k] = SKIP_KEYS.has(k) ? v : mapStrings(v, fn); return r; }
  return o;
};

/**
 * Puts the engine's own text right for the course, with no model call: exclamation marks become full stops, the sample date and price of the opening
 * card become neutral. Returns { scene, notes } (notes say what changed).
 */
export function applyScene(sc, rules) {
  if (!rules || !(rules.noExclamation || rules.noRealDates || rules.noRealPrices)) return { scene: sc, notes: [] };
  let changed = 0;
  const fix = (s) => { const f = forCourse(s, rules); if (f !== s) changed++; return f; };
  const out = { ...sc };
  for (const k of ['narration', 'hint']) if (typeof sc[k] === 'string') out[k] = fix(sc[k]);
  for (const k of ['card', 'quiz', 'lily', 'indoo', 'terms']) if (sc[k]) out[k] = mapStrings(sc[k], fix);
  // keep "at" phrases (copied from the narration) in step with the narration they point into
  if (changed && sc.cues) out.cues = sc.cues.map(c => (c.at ? { ...c, at: forCourse(c.at, rules) } : c));
  if (changed && sc.indoo?.at) out.indoo = { ...out.indoo, at: forCourse(sc.indoo.at, rules) };
  if (changed && sc.lily?.before) out.lily = { ...out.lily, before: forCourse(sc.lily.before, rules) };
  // a course with no sample dates shows no date line on a contract page at all (a date made neutral would read "Start date" under the heading)
  if (rules.noRealDates && out.card?.data) {
    const d = out.card.data, had = d.date || d.paper?.date;
    if (d.date !== undefined || d.paper?.date !== undefined) {
      out.card = { ...out.card, data: { ...d, ...(d.paper ? { paper: { ...d.paper } } : {}) } };
      delete out.card.data.date; if (out.card.data.paper) delete out.card.data.paper.date;
      if (had) changed++;
    }
  }
  return { scene: out, notes: changed ? [`${changed} piece${changed > 1 ? 's' : ''} of text made to follow the course rules (no exclamation marks, no sample dates or prices)`] : [] };
}

// ------------------------------------------------------------------ hard checks
// Product names a script must never carry (a name the plan's own "Facts to rely on" uses, such as a professional body, is allowed).
export const VENDOR_NAMES = ['Icertis', 'Ironclad', 'DocuSign', 'Agiloft', 'Conga', 'Apttus', 'Salesforce', 'SAP', 'Ariba', 'Coupa', 'Oracle', 'Workday', 'ServiceNow', 'Microsoft', 'Google', 'Amazon', 'Adobe', 'Dropbox Sign', 'HelloSign', 'PandaDoc', 'Juro', 'Evisort', 'LinkSquares', 'Sirion', 'ContractPodAi', 'Luminance', 'CobbleStone', 'ContractWorks', 'Contractbook', 'Zycus', 'SpringCM', 'Malbek', 'Gartner', 'Forrester', 'NetSuite', 'HubSpot', 'Zoho', 'SharePoint', 'Okta', 'Azure', 'Common Paper', 'CUAD', 'ChatGPT', 'OpenAI', 'Copilot'];
const RANKING = /\b(?:best|top|leading|number one|market[- ]leader|top[- ]rated|best[- ]in[- ]class|world[- ]class|industry[- ]leading|most popular|#1|no\.? 1)\b[^.?]{0,30}\b(?:CLM|tool|tools|software|platform|platforms|vendor|vendors|system|systems|product|products|solution|solutions)\b/i;
const MARKETING = ['revolutionary', 'revolutionize', 'revolutionise', 'game-changing', 'game changer', 'cutting-edge', 'seamless', 'seamlessly', 'best-in-class', 'world-class', 'state-of-the-art', 'next-generation', 'supercharge', 'skyrocket', 'unlock the power', 'unleash', 'effortless', 'effortlessly', 'must-have', 'risk-free', 'guaranteed', 'amazing', 'incredible', 'groundbreaking', 'transform your', 'take your .* to the next level'];
const COUNTRIES = ['India', 'United States', 'USA', 'U.S.', 'UK', 'United Kingdom', 'England', 'Wales', 'Scotland', 'Canada', 'Australia', 'Germany', 'France', 'Singapore', 'UAE', 'China', 'Japan', 'Ireland', 'Netherlands', 'Spain', 'Italy', 'Brazil', 'Mexico', 'South Africa', 'New Zealand', 'Nigeria', 'Kenya', 'Switzerland', 'Sweden', 'Denmark', 'Norway', 'Poland', 'Delaware', 'California', 'New York', 'Texas', 'EU', 'European Union', 'Europe', 'American', 'British', 'Indian', 'German', 'French'];
const STATUTES = ['GDPR', 'CCPA', 'HIPAA', 'UCC', 'Uniform Commercial Code', 'Statute of Frauds', 'ESIGN', 'eIDAS', 'UETA', 'Sarbanes', 'Contract Act', 'Companies Act', 'Data Protection Act', 'Sale of Goods Act'];
const LEGAL_WORDS = /\b(law|laws|legal|legally|court|courts|statute|regulation|regulations|act|required|requires|require|enforce|enforceable|binding|jurisdiction|liable|liability|illegal|lawful)\b/i;
const CAVEAT = /\b(differ|differs|vary|varies|depends?|depending|each country|any country|which country|local law|local rules?|your country|your own country)\b/i;
const LAW_ADVICE = /\b(?:the law requires|by law,? you|is legally required|are legally required|you are legally|you must by law)\b/i;
const LEGALESE = /\b(hereinafter|whereas|witnesseth|notwithstanding the foregoing|party of the first part|in witness whereof|hereby|thereof|herein|aforementioned)\b/i;
const MONTHS = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const DATES = [
  /\b(?:19[5-9]\d|20\d\d|21\d\d)\b/,
  new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTHS}\\b\\.?(?:,?\\s+\\d{4})?`),
  new RegExp(`\\b${MONTHS}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?\\b(?:,?\\s+\\d{4})?`),
  /\b\d{4}-\d{2}-\d{2}\b/, /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/,
];
const PRICES = [
  /[$€£₹]\s?\d[\d,.]*/, /\b\d[\d,.]*\s?(?:USD|EUR|GBP|INR|dollars?|euros?|pounds? sterling|rupees?)\b/i, /\b(?:USD|EUR|GBP|INR)\s?\d[\d,.]*/,
  /\b(?:hundred|thousand|million)s?\s+(?:dollars|euros|pounds|rupees)\b/i,
];
const COMPANY_SUFFIX = /\b[A-Z][A-Za-z&.'-]+(?:\s[A-Z][A-Za-z&.'-]+){0,2}\s(?:Corp|Corporation|Inc|Ltd|LLC|GmbH|Industries|Group|Holdings|Bank|Labs?|Solutions|Systems|Partners|Technologies|Motors|Airlines|Energy|Pharma|Logistics|Telecom|Bakery|Stores|Retail|Co|Company|Foods|Software|Health|Print|Components)\b\.?/g;
// Real companies a model reaches for when it wants an example (the plan's rule: no real company names). Vendors are in VENDOR_NAMES.
export const REAL_COMPANIES = ['Walmart', 'Toyota', 'Nestle', 'Coca-Cola', 'Pepsi', 'Apple', 'Tesla', 'Boeing', 'Ford', 'Siemens', 'Tata', 'Infosys', 'Wipro', 'Unilever', 'Samsung', 'Sony', 'IBM', 'Intel', 'Nike', 'Starbucks', 'McDonald', 'Disney', 'Netflix', 'Uber', 'Airbnb', 'Meta', 'Facebook', 'Pfizer', 'Novartis', 'Shell', 'BP', 'Volkswagen', 'Honda', 'Reliance', 'Accenture', 'Deloitte', 'PwC', 'KPMG'];
const STOCK = new Set('acme globex initech contoso umbrella hooli wayne stark john jane mary alice bob charlie sarah mike tom anna lee smith jones priya maria david emma sam peter linda carol james robert michael'.split(' '));

const isApprovedName = (name, approvedNorm) => { const nn = norm(name); return approvedNorm.some(a => nn === a || nn.includes(a) || a.includes(nn)); };
const nameRe = (n) => new RegExp(`(^|[^A-Za-z])${esc(n)}(?![A-Za-z])`);
const norm = (s) => String(s).toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Words the script may use as names: approved companies, the show's own names, and anything the lesson text, glossary or facts already say. */
function knownWords(rules, sourceText) {
  const set = new Set(['soomy', 'indoo', 'lily', 'spotclm', 'academy', 'clm']);
  const add = (t) => { for (const w of String(t).toLowerCase().match(/[a-z][a-z'-]*[a-z]/g) || []) set.add(w); };
  add(sourceText); [...(rules.approvedNames || []), ...(rules.people || []), ...(rules.asker ? [rules.asker] : [])].forEach(n => (n.aliases || []).forEach(add));
  (rules.glossary || []).forEach(g => { add(g.term); add(g.meaning); }); (rules.facts || []).forEach(add); (rules.taught || []).forEach(t => add(t.term));
  return set;
}

/** Every approved name as text, so the spelling check and the quiz name check know them (a company at the start of a sentence is not a typo). */
export const worldText = (rules) => [...(rules?.approvedNames || []), ...(rules?.people || []), ...(rules?.asker ? [rules.asker] : [])].flatMap(n => [n.name, ...(n.aliases || [])]).join(' ');

/** One scene against the hard rules: [{ rule, text, say }]. `say` is a plain reason a person can read. */
export function checkScene(sc, rules, { sourceText = '' } = {}) {
  if (!rules) return [];
  const found = [], src = String(sourceText), srcLow = src.toLowerCase(), texts = sceneTexts(sc);
  const add = (rule, text, say, soft = false) => { if (!found.some(f => f.rule === rule && f.text === text)) found.push({ rule, text: clip(text, 80), say, ...(soft ? { soft: true } : {}) }); };
  const facts = (rules.facts || []).join(' ');
  const inSrc = (s) => srcLow.includes(String(s).toLowerCase());
  const known = knownWords(rules, src);
  const worldNames = [...(rules.approvedNames || []), ...(rules.people || []), ...(rules.asker ? [rules.asker] : [])].flatMap(n => n.aliases || []);
  for (const { label, text } of texts) {
    for (const b of rules.blocklist || []) { const m = new RegExp(`(^|[^A-Za-z])${esc(b)}(?![A-Za-z])`, 'i').exec(text); if (m && !inSrc(b)) add('blocklist', b, `"${b}" in ${label} is on this course's blocklist`); }
    if (rules.noExclamation && /!/.test(text)) add('exclamation', text.slice(Math.max(0, text.indexOf('!') - 25), text.indexOf('!') + 1), `an exclamation mark in ${label}: this course allows none, so end the sentence with a full stop`);
    if (rules.noMarketing) for (const w of MARKETING) { const m = new RegExp(`\\b${w}\\b`, 'i').exec(text); if (m && !inSrc(m[0])) add('marketing', m[0], `marketing language in ${label} ("${m[0]}"): the course allows plain factual teaching only`); }
    if (rules.noProductClaims) {
      for (const v of VENDOR_NAMES) if (nameRe(v).test(text) && !nameRe(v).test(facts)) add('product', v, `the product or vendor name "${v}" in ${label}: the course never names, ranks or makes claims about a CLM product or vendor (say "a CLM system")`);
      const r = RANKING.exec(text); if (r) add('ranking', r[0], `a ranking claim in ${label} ("${r[0]}"): the course never ranks products or vendors`);
    }
    if (rules.unbuiltFeatures?.length) for (const f of rules.unbuiltFeatures) {
      const re = featureRe(f), m = re.exec(text);
      if (!m) continue;
      const sentence = text.split(/(?<=[.?])\s+/).find(s => re.test(s)) || text;
      const platform = /\b(this course|our (?:course|platform|academy)|the academy|spotclm|your dashboard|the player|video player|button|you will (?:get|receive)|we will|we'll|free)\b/i.test(sentence);
      if (!/notif|remind|alert|e-?mail/i.test(f) || platform) add('unbuilt', m[0], `${label} describes a course platform feature that is not built ("${m[0]}"); lessons teach CLM only and never promise platform features`);
    }
    if (rules.noCountryLegal) {
      for (const s of STATUTES) if (nameRe(s).test(text) && !inSrc(s)) add('country', s, `${label} names a country-specific law ("${s}"): say that the rules differ by country`);
      for (const sentence of text.split(/(?<=[.?])\s+/)) {
        const c = COUNTRIES.find(x => nameRe(x).test(sentence) && !inSrc(x));
        if (c && LEGAL_WORDS.test(sentence) && !CAVEAT.test(sentence)) add('country', c, `${label} gives legal content for one country ("${c}"): keep legal content general and say the rules differ by country`);
        const la = LAW_ADVICE.exec(sentence); if (la && !CAVEAT.test(sentence)) add('country', la[0], `${label} states what the law requires ("${la[0]}"): say what a clause usually does and that the rules differ by country`);
      }
    }
    if (rules.noRealPrices) for (const re of PRICES) { const m = re.exec(text); if (m && !inSrc(m[0])) add('price', m[0], `a price-like amount in ${label} ("${m[0]}"): the course uses no real prices; describe the amount in words ("a monthly fee")`); }
    if (rules.noRealDates) for (const re of DATES) { const m = re.exec(text); if (m && !inSrc(m[0])) add('date', m[0], `a date in ${label} ("${m[0]}"): the course uses no real dates; say "the start date" or "30 days before the end"`); }
    if (rules.noRealWording) { const m = LEGALESE.exec(text); if (m && !inSrc(m[0])) add('wording', m[0], `contract wording in ${label} ("${m[0]}"): explain the clause in plain words of your own`); }
    if (rules.noRealCompanies) {
      const approved = worldNames, approvedNorm = approved.map(norm);
      for (const c of REAL_COMPANIES) if (nameRe(c).test(text) && !inSrc(c) && !isApprovedName(c, approvedNorm)) add('company', c, `"${c}" in ${label} is a real company: the course uses only its approved example companies`);
      const isApproved = (name) => isApprovedName(name, approvedNorm);
      for (const m of text.matchAll(COMPANY_SUFFIX)) { const name = m[0].replace(/\.$/, ''); if (!isApproved(name) && !inSrc(name) && !/^(?:The|Soomy|Indoo|Lily)\b/.test(name)) add('company', name, `the company name "${name}" in ${label} is not one of the approved example companies${rules.approvedNames?.length ? ` (${rules.approvedNames.map(n => n.name).join(', ')})` : ''}`); }
      for (const m of text.matchAll(/(?<=[a-z,;]\s)([A-Z][a-z]{3,})\b/g)) {      // a capitalised word in the middle of a sentence that is neither a word, nor known: a made-up name
        const w = m[1], low = w.toLowerCase();
        if (known.has(low) || isWord(w) || isWord(low) || isApproved(w) || (rules.noProductClaims && VENDOR_NAMES.some(v => v.split(' ')[0] === w))) continue;      // (a vendor name is reported as a vendor, once)
        add('company', w, `the name "${w}" in ${label} is not an approved example name`, true);      // only a warning: an unknown word is often a plain term, and a rewrite costs free quota
      }
      for (const m of text.matchAll(/\b[A-Z][a-z]{2,}\b/g)) if (STOCK.has(m[0].toLowerCase()) && !known.has(m[0].toLowerCase()) && !isApproved(m[0])) add('company', m[0], `the person or company name "${m[0]}" in ${label} is not in the lesson text; use one of the approved companies or no name`);
    }
  }
  return found;
}

/** "e-mail notifications" -> a pattern that also finds "email notification" (hyphen or space, singular or plural). */
const featureRe = (f) => new RegExp(String(f).toLowerCase().trim().split(/\s+/).map(w => esc(w).replace(/^e-mail/, 'e-?mail')).join('[\\s-]+').replace(/s$/, 's?'), 'i');

const sceneLabel = (script, i, firstLesson) => `scene ${i + 1} (${script.scenes[i].id})`;

/**
 * The whole script: [{ i, rule, message }] where message starts with "scene N (id): " exactly like the other checks, so the scene-level rewrite picks it up.
 * Also the term-order check and the "running example" note.
 */
export function checkScript(script, rules, { sourceText = '' } = {}) {
  if (!rules) return { problems: [], warnings: [] };
  const problems = [], warnings = [];
  (script.scenes || []).forEach((sc, i) => {
    if (sc.quiz && !sc.narration) return;
    for (const f of checkScene(sc, rules, { sourceText })) {
      if (f.soft) warnings.push(`${sceneLabel(script, i)}: ${f.say}`);
      else problems.push({ i, rule: f.rule, message: `${sceneLabel(script, i)}: ${f.say}` });
    }
    const t = termOrderProblems(sc, rules, { sourceText });
    for (const x of t.problems) problems.push({ i, rule: 'order', message: `${sceneLabel(script, i)}: ${x}` });
    for (const x of t.warnings) warnings.push(`${sceneLabel(script, i)}: ${x}`);
  });
  if (rules.runningExample && rules.here?.no) {
    const mod = Number(String(rules.here.no).split('.')[0]);
    if (mod >= rules.runningExample.fromModule && mod <= rules.runningExample.toModule) {
      const all = (script.scenes || []).map(s => sceneTexts(s).map(t => t.text).join(' ')).join(' ').toLowerCase();
      const used = (rules.approvedNames || []).filter(n => n.aliases.some(a => a.length >= 5 && all.includes(a.toLowerCase())));
      const names = (rules.approvedNames || []).filter(n => rules.runningExample.text.includes(n.name));
      if (used.length && names.length && !names.every(n => used.some(u => u.name === n.name))) warnings.push(`this lesson is in modules ${rules.runningExample.fromModule} to ${rules.runningExample.toModule}, whose running example is: ${rules.runningExample.text} The script uses ${used.map(u => u.name).join(', ')} instead.`);
    }
  }
  return { problems, warnings };
}

// ------------------------------------------------------------------ term order
const termRe = (term) => {
  const alts = String(term).split(/\s*\/\s*/).map(t => t.replace(/\([^)]*\)/g, '').trim()).filter(t => t.length >= 3);
  return alts.length ? new RegExp(`(^|[^A-Za-z])(?:${alts.map(a => esc(a).replace(/\\ /g, '[\\s-]+').replace(/s$/i, 's?')).join('|')})(?:s|es)?(?![A-Za-z])`, 'i') : null;
};

/** A scene that uses a term a LATER lesson teaches. A multi-word term or an acronym is a problem; a single common-looking word is only a warning. */
export function termOrderProblems(sc, rules, { sourceText = '' } = {}) {
  const out = { problems: [], warnings: [] };
  if (!rules?.termOrder || !rules.here?.n) return out;
  const text = sceneTexts(sc).map(t => t.text).join(' \n '), srcLow = String(sourceText).toLowerCase();
  for (const t of rules.taught || []) {
    if (t.n <= rules.here.n) continue;
    const re = termRe(t.term); if (!re || !re.test(text)) continue;
    const where = `lesson ${t.no} "${t.title}"`, strong = /\s/.test(t.term.trim()) || /^[A-Z0-9]{2,6}$/.test(t.term.trim());
    const msg = `"${t.term}" is used here, but it is taught later, in ${where}. Explain the idea in plain words without the term, or leave it out`;
    if (re.test(srcLow)) out.warnings.push(`"${t.term}" is in this lesson's own text but is taught later, in ${where}: the plan may need reordering`);
    else if (strong) out.problems.push(msg);
    else out.warnings.push(`the word "${t.term}" appears, and ${where} teaches it as a new term: check it is used as a plain word here`);
  }
  return out;
}

// ------------------------------------------------------------------ length
/** { minutes, status: 'ok'|'short'|'long', message } for a script against its lesson's length: 4 to 6 minutes, or an approved longer target (Q11). */
export function lengthReport(script, rules) {
  const minutes = estimateMinutes(script), r = rules?.minutes || minutesFor(null);
  const what = r.longer ? `this lesson's approved length is about ${r.target} minutes` : `lessons run ${r.min} to ${r.max} minutes`;
  if (minutes < r.min) return { minutes, status: 'short', message: `too short: about ${minutes} minutes, and ${what}. The lesson text may need more detail so the video can teach it fully` };
  if (minutes > r.max) return { minutes, status: 'long', message: r.longer
    ? `too long: about ${minutes} minutes, and ${what}. Trim a scene, or change the approved length in the plan`
    : `too long: about ${minutes} minutes, and ${what}. Trim a scene or split the lesson, or ask in the plan for a longer video with a reason for an admin to approve${r.requested ? ` (a ${r.requested}-minute video was asked for and is not approved yet)` : ''}` };
  return { minutes, status: 'ok', message: '' };
}

/** How much longer than the engine's usual video (about 5 minutes) this lesson may be: only an approved longer lesson gets more words. */
export function lengthScale(rules) {
  if (!rules?.minutes?.longer) return 1;
  return Math.min(1.8, Math.max(1, Math.round((rules.minutes.target / 5) * 20) / 20));
}
export const scaleWords = (range, k) => (k === 1 ? range : range.replace(/\d+/g, n => String(Math.round(Number(n) * k / 5) * 5)));
