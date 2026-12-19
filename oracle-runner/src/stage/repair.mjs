// AI scripts are almost right more often than exactly right. repairScript() fixes what is safe to fix, so a small slip (a cue quoting a phrase that is
// not in the narration, a card item with no cue, text a little too long for the screen) does not throw away a whole script, and reports what it changed.
import { CARDS, itemIds } from './cards.mjs';
import { splitSentences } from './text.mjs';
import { LILY_FACES } from './schema.mjs';
import { keyTerms, screenText, onScreen, REPEATS_WELCOME } from './audit.mjs';
import { shapeProblems } from './cards.mjs';

// shorten to fit on screen, cutting at a word boundary
let cutLog = null;     // while set, every text that has to be cut is noted with its limit (see cutsOfScene)
const fit = (s, n) => {
  s = String(s ?? '').replace(/\s+/g, ' ').trim();
  if (s.length <= n) return s;
  if (cutLog) cutLog.push({ text: s, max: n });
  const cut = s.slice(0, n + 1), sp = cut.lastIndexOf(' ');
  return (sp > n * 0.6 ? cut.slice(0, sp) : s.slice(0, n)).replace(/[,;:\s]+$/, '');
};

/** The texts of a scene's card that are longer than their place allows: [{ text, max }]. */
export function cutsOfScene(sc) {
  if (sc?.quiz || !sc?.card || !CARDS[sc.card.type]) return [];
  cutLog = [];
  try { fitCard(JSON.parse(JSON.stringify(sc.card))); return cutLog.slice(); } finally { cutLog = null; }
}

/** Replaces card texts by shorter ones: map is { "<long text>": "<short text>" }. */
export function applyShortened(sc, map) {
  const norm = (t) => String(t).replace(/\s+/g, ' ').trim();
  const walk = (o) => { for (const k of Object.keys(o || {})) { if (typeof o[k] === 'string') { const r = map[norm(o[k])]; if (r) o[k] = r; } else if (o[k] && typeof o[k] === 'object') walk(o[k]); } };
  if (sc?.card?.data) walk(sc.card.data);
}

function fitCard(card) {
  const d = card.data || (card.data = {});
  if (card.type === 'hook') { d.title1 = fit(d.title1, 14); d.title2 = fit(d.title2, 14); d.subtitle = fit(d.subtitle, 42); if (d.chip) { d.chip.label = fit(d.chip.label, 24); d.chip.title = fit(d.chip.title, 16); d.chip.line = fit(d.chip.line, 30); } }
  if (card.type === 'steps') {
    d.title = fit(d.title, 38);
    d.panels = (d.panels || []).slice(0, 4).map((p, i) => ({ ...p, id: p.id || `p${i + 1}`, name: fit(p.name, 14), l1: fit(p.l1, 24), l2: fit(p.l2, 24) }));
    d.details = d.details || {};
    for (const p of d.panels) {
      const x = d.details[p.id] || (d.details[p.id] = { label: p.name, h1: p.l1, h2: p.l2 });
      x.label = fit(x.label || p.name, 20); x.h1 = fit(x.h1, 26); x.h2 = fit(x.h2, 26); x.tip = x.tip ? fit(x.tip, 56) : x.tip;
      if (x.example) { x.example.label = fit(x.example.label, 40); x.example.l1 = fit(x.example.l1, 46); x.example.l2 = fit(x.example.l2, 46); }
    }
  }
  if (card.type === 'hook') { d.learn = (d.learn || []).slice(0, 3).map(x => fit(x, 38)).filter(Boolean); }
  if (card.type === 'define') {
    d.term = fit(d.term, 16); d.full = d.full ? fit(d.full, 36) : d.full; d.meaning = fit(d.meaning, 130); d.why = d.why ? fit(d.why, 100) : d.why;
    if (d.think) d.think = fit(d.think, 70);
    if (d.mistake) d.mistake = d.mistake.text ? { label: /confused/i.test(String(d.mistake.label || '')) ? 'Not to be confused with' : 'A common mistake', text: fit(d.mistake.text, 80) } : undefined;
    if (d.example) { d.example.label = d.example.label ? fit(d.example.label, 24) : d.example.label; d.example.l1 = fit(d.example.l1, 46); d.example.l2 = d.example.l2 ? fit(d.example.l2, 46) : d.example.l2; }
  }
  if (card.type === 'cast') {
    d.title = fit(d.title || 'Meet your classroom', 28);
    d.people = (d.people || []).filter(p => ['soomy', 'indoo', 'lily'].includes(p?.id)).slice(0, 3).map(p => ({ id: p.id, name: fit(p.name, 12), role: fit(p.role, 30), help: fit(p.help, 130) }));
  }
  // a date line that is only a placeholder ("Start date", "Date") is dropped: the page then shows no date rather than a label pretending to be one
  const PLACEHOLDER_DATE = /^\s*(?:start|end|effective|signing|sign|due)?\s*date\s*$/i;
  if (typeof d.date === 'string' && PLACEHOLDER_DATE.test(d.date)) delete d.date;
  if (d.paper && typeof d.paper.date === 'string' && PLACEHOLDER_DATE.test(d.paper.date)) delete d.paper.date;
  if (card.type === 'anatomy') {
    d.heading = fit(d.heading, 28);
    d.blocks = (d.blocks || []).slice(0, 4).map((b, i) => ({ ...b, id: b.id || `b${i + 1}`, title: fit(b.title, 14), sub: fit(b.sub, 34), chip: b.chip ? fit(b.chip, 20) : b.chip, lines: (b.lines || []).slice(0, 2).map(l => fit(l, 38)),
      ...(b.no ? { no: fit(String(b.no), 4) } : {}), ...(b.text ? { text: fit(b.text, 140) } : {}),
      ...(b.redline?.del && b.redline?.ins ? { redline: { del: fit(b.redline.del, 36), ins: fit(b.redline.ins, 36) } } : {}) }));
    if (d.redline !== undefined) delete d.redline;
    if (Array.isArray(d.signers)) { d.signers = d.signers.slice(0, 2).map(x => fit(String(x), 26)).filter(Boolean); if (d.blocks.length > 3 || d.blocks.some(b => b.redline) || !d.signers.length) delete d.signers; }
    if (Array.isArray(d.parties)) { d.parties = d.parties.slice(0, 2).map(x => fit(String(x), 26)).filter(Boolean); if (d.parties.length !== 2) delete d.parties; }
  }
  if (card.type === 'timeline') {
    d.title = fit(d.title, 38); d.subtitle = d.subtitle ? fit(d.subtitle, 60) : d.subtitle;
    d.markers = (d.markers || []).slice(0, 4).map((m, i) => ({ ...m, id: m.id || `m${i + 1}`, label: fit(m.label, 22), date: m.date ? fit(m.date, 18) : m.date }));
    d.stats = (d.stats || []).slice(0, 3).map((x, i) => ({ ...x, id: x.id || `s${i + 1}`, big: fit(x.big, 9), label: fit(x.label, 30) }));
    if (d.bracket) d.bracket.label = fit(d.bracket.label, 36);
    (d.zones || []).forEach(z => { z.label = fit(z.label, 30); });
  }
  if (card.type === 'story') { d.line = fit(d.line, 170); if (d.paper) { d.paper.heading = fit(d.paper.heading, 28); d.paper.rows = (d.paper.rows || []).slice(0, 2).map((r, i) => ({ ...r, id: r.id || `r${i + 1}`, text: fit(r.text, 50), chip: r.chip ? fit(r.chip, 8) : r.chip })); } }
}

// words of four letters or more, to find which sentence talks about which card item
const wordsOf = (s) => new Set(String(s).toLowerCase().match(/[a-z]{4,}/g) || []);
const overlap = (a, b) => { let n = 0; for (const w of a) if (b.has(w)) n++; return n; };
const strings = (o, out = []) => { if (typeof o === 'string') out.push(o); else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) if (!['id', 'icon', 'color'].includes(k)) strings(v, out); return out; };
function itemText(card, id) {
  const d = card.data || {};
  const pick = (list) => list.find(x => x.id === id);
  if (card.type === 'cast') return strings((d.people || []).find(p => p.id === id)).join(' ');
  if (card.type === 'define') return strings(id === 'term' ? [d.term, d.full] : d[id]).join(' ');
  if (card.type === 'hook' && /^l\d$/.test(id)) return String((d.learn || [])[Number(id.slice(1)) - 1] || '');
  if (card.type === 'steps') return strings([pick(d.panels || []), d.details?.[id]]).join(' ');
  if (card.type === 'anatomy') return strings(pick(d.blocks || [])).join(' ');
  if (card.type === 'timeline') return strings([pick(d.markers || []), pick(d.stats || [])]).join(' ');
  if (card.type === 'story') return strings(pick(d.paper?.rows || [])).join(' ');
  return '';
}

/** Texts that are too long for their place on a card and would be cut off, so the writer can be asked for shorter ones. */
export function findCuts(script) {
  const out = [];
  const diff = (a, b, hits) => { if (typeof a === 'string') { if (typeof b === 'string' && a.replace(/\s+/g, ' ').trim() !== b) hits.push(a); } else if (a && typeof a === 'object') for (const k of Object.keys(a)) diff(a[k], b?.[k], hits); };
  (script.scenes || []).forEach((sc, i) => {
    if (sc.quiz || !sc.card || !CARDS[sc.card.type]) return;
    const before = JSON.parse(JSON.stringify(sc.card)), after = JSON.parse(JSON.stringify(sc.card));
    fitCard(after);
    for (const sp of shapeProblems(sc.card)) out.push(`scene ${i + 1} (${sc.id}): ${sp}`);
    const hits = []; diff(before.data, after.data, hits);
    for (const h of hits.slice(0, 3)) out.push(`scene ${i + 1} (${sc.id}): the card text "${h.slice(0, 60)}${h.length > 60 ? '…' : ''}" is too long for its place on the card and would be cut off; write a shorter one (see the character limits)`);
  });
  return out;
}

/**
 * Last resort, used only when the AI could not fix a mismatch itself: make the screen show what is said.
 *  - a panel or block that Soomy never names is taken off the card;
 *  - an opening title that repeats the welcome becomes a plain one.
 * Returns the patched script and what was changed, so the course team can see it.
 */
export function patchMismatches(script) {
  const notes = [];
  const scenes = (script.scenes || []).map((sc, i) => {
    if (sc.quiz || !sc.card || sc.card.type === 'cast') return sc;      // the cast card introduces people; a term in a person's role is not a lesson term
    const card = { ...sc.card, data: { ...(sc.card.data || {}) } }, d = card.data;
    if (card.type === 'hook' && REPEATS_WELCOME.test(`${d.title1 || ''} ${d.title2 || ''}`)) {
      d.title1 = "Today's"; d.title2 = 'lesson';
      notes.push(`scene ${i + 1}: the opening title repeated the welcome, so it was set to a plain "Today's lesson" (set a real topic by hand)`);
    }
    const next = { ...sc, card };
    // nothing on the screen that the narration never mentions: a panel or block Soomy never names is taken off the card (while 2 or more remain)
    if (card.type === 'steps' || card.type === 'anatomy') {
      const nl = String(sc.narration).toLowerCase();
      const named = (name) => { const w = wordsOf(String(name)); const w4 = (String(name).toLowerCase().match(/[a-z]{4,}/g) || []); return !w4.length || w4.some(x => nl.includes(x.slice(0, Math.max(4, x.length - 2)))) || void w; };
      const key = card.type === 'steps' ? 'panels' : 'blocks', nameOf = card.type === 'steps' ? (p) => p.name : (p) => p.title;
      const keep = (d[key] || []).filter(p => named(nameOf(p)));
      if (keep.length >= 2 && keep.length < (d[key] || []).length) {
        const gone = (d[key] || []).filter(p => !keep.includes(p)).map(nameOf);
        const goneIds = (d[key] || []).filter(p => !keep.includes(p)).map(p => p.id);
        d[key] = keep;
        next.cues = (sc.cues || []).filter(c => !goneIds.includes(c.item ?? c.focus));     // cues and details of the removed parts go too
        if (d.details) { d.details = { ...d.details }; goneIds.forEach(id => delete d.details[id]); }
        notes.push(`scene ${i + 1}: ${gone.map(g => `"${g}"`).join(', ')} ${gone.length > 1 ? 'were' : 'was'} on the card but never named by Soomy, so ${gone.length > 1 ? 'they were' : 'it was'} taken off`);
      }
    }
    // a term Soomy says that the card does not show: on the opening card it goes into the line under the title; elsewhere, as a last resort, the narration
    // says the words instead of the letters (CLM becomes contract lifecycle management), so nothing is said that the screen does not support
    const missing = keyTerms(next.narration).filter(t => /^[A-Z]{2,6}$/.test(t) && !onScreen(screenText(next), t));
    if (missing.length) {
      const EXP = { CLM: 'contract lifecycle management', AI: 'artificial intelligence' };
      if (card.type === 'hook') {
        d.subtitle = `Your ${missing.join(' and ')} lesson`;
        notes.push(`scene ${i + 1}: Soomy says ${missing.join(', ')}, so the line under the title now shows it`);
      } else if (missing.every(t => EXP[t])) {
        const swap = (t) => String(t).replace(new RegExp('\\b(' + missing.join('|') + ')\\b', 'g'), (m) => EXP[m]);
        next.narration = swap(next.narration);
        next.cues = (next.cues || []).map(c => (c.at ? { ...c, at: swap(c.at) } : c));
        if (next.indoo?.at) next.indoo = { ...next.indoo, at: swap(next.indoo.at) };
        if (next.lily?.before) next.lily = { ...next.lily, before: swap(next.lily.before) };
        notes.push(`scene ${i + 1}: Soomy said ${missing.join(', ')} but the card did not show it, so he now says the full words`);
      }
    }
    return next;
  });
  return { script: { ...script, scenes }, notes };
}

export function repairScript(script) {
  const notes = [];
  const scenes = (script.scenes || []).map((sc, i) => {
    sc = { ...sc };
    const where = `scene ${i + 1}`;
    // The opening is fixed for every course: Soomy greets the student and welcomes them to SpotCLM Academy in the FIRST sentence.
    if (i === 0 && sc.card?.type === 'hook' && sc.narration) {
      const sents = splitSentences(String(sc.narration)).map(x => x.text);
      const welcome = /welcome to spot\s?clm academy/i;
      if (!(welcome.test(sents[0] || '') && /soomy/i.test(sents[0] || ''))) {
        const rest = sents.filter((x, k) => !welcome.test(x) && !(k === 0 && /^(hello|hi|hey|welcome)\b/i.test(x) && x.split(/\s+/).length <= 8));
        sc.narration = ["Hello, I'm Soomy, and welcome to SpotCLM Academy.", ...rest].join(' ');
        notes.push(`${where}: the opening was rewritten so Soomy greets and welcomes the student in the first sentence`);
      }
    }
    // Lily only speaks where her face is on screen (a story scene) and only to ask: her line is dropped anywhere else.
    if (sc.lily?.say && sc.card?.type !== 'story') { notes.push(`${where}: Lily can only speak in a story scene, so her line was removed`); sc.lily = null; }
    // Soomy answers her question, he never reads it out or announces it: take those sentences out of his narration.
    if (sc.lily?.say && sc.narration) {
      sc.lily = { ...sc.lily };
      const sents = splitSentences(String(sc.narration)), lw = wordsOf(sc.lily.say);
      const repeats = (t) => lw.size >= 3 && overlap(lw, wordsOf(t)) / lw.size >= 0.6;
      const announces = (t) => /\blily\b[^.?!]{0,40}\b(ask|asks|asked|say|says|said|wonder|wonders|wondered|question)\b/i.test(t);
      const keep = sents.filter(x => !repeats(x.text) && !announces(x.text));
      if (keep.length < sents.length && keep.length >= 3) {
        notes.push(`${where}: ${sents.length - keep.length} sentence(s) that read Lily's question aloud were removed from Soomy's narration`);
        sc.narration = keep.map(x => x.text).join(' ');
        if (sc.lily.before && !sc.narration.toLowerCase().includes(String(sc.lily.before).toLowerCase())) {
          // her "before" sentence was one of those: she now speaks before the sentence that followed it
          const gone = sents.findIndex(x => x.text.toLowerCase().includes(String(sc.lily.before).toLowerCase()));
          const next = sents.slice(gone + 1).find(x => keep.includes(x));
          if (next) sc.lily.before = next.text.split(/\s+/).slice(0, 4).join(' '); else delete sc.lily.before;
        }
      }
    }
    const narration = String(sc.narration || '');
    const lower = narration.toLowerCase();
    const has = (p) => p && lower.includes(String(p).toLowerCase());
    if (sc.quiz) return sc;
    if (sc.card && CARDS[sc.card.type]) fitCard(sc.card);
    const card = sc.card && CARDS[sc.card.type] ? sc.card : null;
    const valid = card ? new Set(itemIds(card)) : new Set();
    const given = Array.isArray(sc.cues) ? sc.cues : [];
    const kept = given.filter(c => { const target = c?.item ?? c?.focus; return target && (!valid.size || valid.has(target)) && has(c.at); });
    if (kept.length < given.length) notes.push(`${where}: ${given.length - kept.length} cue(s) did not match the narration or the card and were replaced by automatic timing`);
    if (card && valid.size && narration) {
      const order = [...valid], sents = splitSentences(narration);
      const sentOf = (phrase) => { const idx = lower.indexOf(String(phrase).toLowerCase()); return Math.max(0, sents.findIndex(x => idx >= x.start && idx < x.end + 1)); };
      const phraseOf = (si) => sents[si].text.split(/\s+/).slice(0, 4).join(' ');
      const given = new Map(kept.filter(c => c.item).map(c => [c.item, sentOf(c.at)]));
      const cues = [];
      let prev = 0;
      const first = order.findIndex(x => x !== 'title' && x !== 'welcome');     // never leave the card empty for long: its first item is on screen by the second sentence
      order.forEach((id, k) => {
        let si;
        if (id === 'welcome') si = 0;                                             // the welcome banner is up while he greets
        else if (id === 'title') si = card.type === 'hook' ? Math.min(1, sents.length - 1) : 0;   // a title is on screen from the start (on the opening card, once the greeting is done)
        else if (given.has(id) && given.get(id) >= prev && !(k === first && given.get(id) > 1)) si = given.get(id);      // the AI's own timing, when it follows the order of the card
        else {
          // otherwise: the sentence that talks about this item (most words in common), never before the previous item
          const share = (sents.length) / order.length, fair = Math.floor(k * share);
          // the first item of a card is never kept waiting: at most one sentence after the title
          const lo = k === first ? prev : Math.min(sents.length - 1, Math.max(prev, fair - 2)), hi = k === first ? Math.min(sents.length - 1, prev + 1) : Math.max(lo, Math.min(sents.length - 1, Math.floor((k + 1) * share) + 1));
          const mine = wordsOf(itemText(card, id));
          let best = -1, bestScore = 1;     // a match needs at least two words in common
          for (let j = lo; j <= hi; j++) { const sc2 = overlap(mine, wordsOf(sents[j].text)); if (sc2 > bestScore) { bestScore = sc2; best = j; } }
          si = best >= 0 ? best : Math.max(prev, Math.min(sents.length - 1, fair));
          notes.push(`${where}: "${id}" was timed automatically`);
        }
        prev = Math.max(prev, si);
        const at = given.has(id) && given.get(id) === si ? kept.find(c => c.item === id).at : phraseOf(si);
        cues.push({ item: id, at });
        if ((card.type === 'steps' || card.type === 'anatomy') && id !== 'title') cues.push({ focus: id, at });   // the highlight follows the voice
      });
      kept.length = 0;
      kept.push(...cues);
    }
    sc.cues = kept;
    if (card?.type === 'story' && sc.lily?.say) card.data.line = fit(sc.lily.say, 170);     // what is written in her bubble is exactly what she says
    if (sc.indoo) { sc.indoo = { ...sc.indoo, say: fit(sc.indoo.say, 70) }; if (sc.indoo.at && !has(sc.indoo.at)) delete sc.indoo.at; if (!sc.indoo.say) sc.indoo = null; }
    if (sc.lily) { sc.lily = { ...sc.lily }; if (sc.lily.face && !LILY_FACES.includes(sc.lily.face)) sc.lily.face = 'smile'; if (sc.lily.before && !has(sc.lily.before)) { notes.push(`${where}: Lily's "before" phrase was not in the narration; she speaks first`); delete sc.lily.before; } if (sc.lily.say) sc.lily.say = fit(sc.lily.say, 200); }
    if (Array.isArray(sc.terms)) sc.terms = sc.terms.slice(0, 3);
    return sc;
  });
  return { script: { ...script, scenes }, notes };
}

/** Soomy's narration as it will be HEARD in a story scene: the sentences that read Lily's question aloud are taken out (repairScript does the same). */
export function narrationWithoutLilyQuestion(sc) {
  const text = String(sc?.narration || '');
  if (!sc?.lily?.say || !text) return text;
  const sents = splitSentences(text), lw = wordsOf(sc.lily.say);
  const repeats = (t) => lw.size >= 3 && overlap(lw, wordsOf(t)) / lw.size >= 0.6;
  const announces = (t) => /\blily\b[^.?!]{0,40}\b(ask|asks|asked|say|says|said|wonder|wonders|wondered|question)\b/i.test(t);
  const keep = sents.filter(x => !repeats(x.text) && !announces(x.text));
  return keep.length >= 3 ? keep.map(x => x.text).join(' ') : text;
}
