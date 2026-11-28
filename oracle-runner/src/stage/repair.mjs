// AI scripts are almost right more often than exactly right. repairScript() fixes what is safe to fix, so a small slip (a cue quoting a phrase that is
// not in the narration, a card item with no cue, text a little too long for the screen) does not throw away a whole script, and reports what it changed.
import { CARDS, itemIds } from './cards.mjs';
import { splitSentences } from './text.mjs';

// shorten to fit on screen, cutting at a word boundary
const fit = (s, n) => {
  s = String(s ?? '').replace(/\s+/g, ' ').trim();
  if (s.length <= n) return s;
  const cut = s.slice(0, n + 1), sp = cut.lastIndexOf(' ');
  return (sp > n * 0.6 ? cut.slice(0, sp) : s.slice(0, n)).replace(/[,;:\s]+$/, '');
};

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
  if (card.type === 'anatomy') { d.heading = fit(d.heading, 28); d.blocks = (d.blocks || []).slice(0, 4).map((b, i) => ({ ...b, id: b.id || `b${i + 1}`, title: fit(b.title, 14), sub: fit(b.sub, 34), chip: b.chip ? fit(b.chip, 20) : b.chip, lines: (b.lines || []).slice(0, 2).map(l => fit(l, 38)) })); }
  if (card.type === 'timeline') {
    d.title = fit(d.title, 38); d.subtitle = d.subtitle ? fit(d.subtitle, 60) : d.subtitle;
    d.markers = (d.markers || []).slice(0, 4).map((m, i) => ({ ...m, id: m.id || `m${i + 1}`, label: fit(m.label, 22), date: m.date ? fit(m.date, 18) : m.date }));
    d.stats = (d.stats || []).slice(0, 3).map((x, i) => ({ ...x, id: x.id || `s${i + 1}`, big: fit(x.big, 9), label: fit(x.label, 30) }));
    if (d.bracket) d.bracket.label = fit(d.bracket.label, 36);
    (d.zones || []).forEach(z => { z.label = fit(z.label, 30); });
  }
  if (card.type === 'story') { d.line = fit(d.line, 84); if (d.paper) { d.paper.heading = fit(d.paper.heading, 28); d.paper.rows = (d.paper.rows || []).slice(0, 2).map((r, i) => ({ ...r, id: r.id || `r${i + 1}`, text: fit(r.text, 50), chip: r.chip ? fit(r.chip, 8) : r.chip })); } }
}

export function repairScript(script) {
  const notes = [];
  const scenes = (script.scenes || []).map((sc, i) => {
    sc = { ...sc };
    const where = `scene ${i + 1}`;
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
      const coveredItem = new Set(kept.filter(c => c.item).map(c => c.item)), coveredFocus = new Set(kept.filter(c => c.focus).map(c => c.focus));
      order.forEach((id, k) => {
        const si = Math.min(sents.length - 1, Math.floor((k * sents.length) / order.length));
        const phrase = sents[si].text.split(/\s+/).slice(0, 4).join(' ');
        if (!coveredItem.has(id)) { kept.push({ item: id, at: phrase }); notes.push(`${where}: "${id}" was timed automatically`); }
        if ((card.type === 'steps' || card.type === 'anatomy') && id !== 'title' && !coveredFocus.has(id) && !kept.some(c => c.focus === id)) kept.push({ focus: id, at: phrase });
      });
    }
    sc.cues = kept;
    if (sc.indoo) { sc.indoo = { ...sc.indoo, say: fit(sc.indoo.say, 70) }; if (sc.indoo.at && !has(sc.indoo.at)) delete sc.indoo.at; if (!sc.indoo.say) sc.indoo = null; }
    if (sc.lily) { sc.lily = { ...sc.lily }; if (sc.lily.before && !has(sc.lily.before)) { notes.push(`${where}: Lily's "before" phrase was not in the narration; she speaks first`); delete sc.lily.before; } if (sc.lily.say) sc.lily.say = fit(sc.lily.say, 200); }
    if (Array.isArray(sc.terms)) sc.terms = sc.terms.slice(0, 3);
    return sc;
  });
  return { script: { ...script, scenes }, notes };
}
