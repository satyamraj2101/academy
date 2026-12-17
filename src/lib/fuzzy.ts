// Catalogue search that forgives a typo ("negotation" still finds negotiation) and does not demand every word of a long query.
// Pure functions, no DOM, so they are tested on their own.

const STOP = new Set(['a', 'an', 'the', 'of', 'and', 'for', 'to', 'in', 'on', 'with', 'course', 'courses', 'class', 'learn', 'how']);

export function words(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9][a-z0-9+#.]*/g) || []).map(w => w.replace(/\.+$/, '')).filter(Boolean);
}

/** The words of a query that carry meaning: filler such as "the" and "course" is dropped, unless nothing else is left. */
export function queryTokens(q: string): string[] {
  const all = words(q);
  const kept = all.filter(w => !STOP.has(w));
  return kept.length > 0 ? kept : all;
}

/** Edit distance (insert, delete, replace, swap two neighbours), giving up early once it is certain to exceed `max`. */
export function editDistance(a: string, b: string, max: number): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length];
}

/** How many typos a word of this length may carry: none for very short words, one up to seven letters, two beyond. */
function allowedTypos(len: number): number {
  return len <= 3 ? 0 : len <= 7 ? 1 : 2;
}

/** 3 = exact word, 2 = starts with / contains the query word, 1 = within typo distance, 0 = no match. */
function tokenScore(token: string, haystack: string[]): number {
  let best = 0;
  const typos = allowedTypos(token.length);
  for (const w of haystack) {
    if (w === token) return 3;
    if (token.length >= 2 && (w.startsWith(token) || (token.length >= 3 && w.includes(token)))) best = Math.max(best, 2);
    else if (best < 1 && typos > 0 && editDistance(token, w.length > token.length + typos ? w.slice(0, token.length + typos) : w, typos) <= typos) best = 1;
  }
  return best;
}

export interface SearchDoc { words: string[]; title: string[] }

export function searchDoc(c: { title?: string; description?: string; category?: string; platforms?: any; instructor_name?: string }): SearchDoc {
  const title = words(String(c.title || ''));
  const plat = Array.isArray(c.platforms) ? c.platforms.join(' ') : String(c.platforms || '');
  return { title, words: [...title, ...words(`${c.category || ''} ${plat} ${c.instructor_name || ''}`), ...words(String(c.description || ''))] };
}

/**
 * 0 means "not a match". With one or two meaningful words every word must match; with more, a course may miss about
 * a third of them, so a long question still finds something. A word in the title counts double.
 */
export function searchScore(doc: SearchDoc, q: string): number {
  const tokens = queryTokens(q);
  if (tokens.length === 0) return 1;
  const need = tokens.length <= 2 ? tokens.length : Math.ceil(tokens.length * 0.6);
  let hits = 0, score = 0;
  for (const t of tokens) {
    const s = tokenScore(t, doc.words);
    if (s > 0) { hits++; score += s + (tokenScore(t, doc.title) > 0 ? 2 : 0); }
  }
  return hits >= need ? score : 0;
}

/** For each query word the catalogue does not know, the closest word it does ("negotation" gives "negotiation"). */
export function suggestWords(q: string, vocab: Iterable<string>): { from: string; to: string }[] {
  const list = [...new Set(vocab)].filter(w => w.length >= 4 && !STOP.has(w));
  const out: { from: string; to: string }[] = [];
  for (const t of queryTokens(q)) {
    if (t.length < 4 || list.includes(t)) continue;
    const max = Math.max(1, allowedTypos(t.length));
    let best: string | null = null, bestD = max + 1;
    for (const w of list) {
      const d = editDistance(t, w, max);
      if (d < bestD) { best = w; bestD = d; }
    }
    if (best) out.push({ from: t, to: best });
  }
  return out;
}
