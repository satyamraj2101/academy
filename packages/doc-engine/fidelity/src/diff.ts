/**
 * Structural diff over canonicalised XML trees.
 *
 * The alignment strategy is the part that matters. Comparing children strictly
 * by position means a single inserted paragraph reports every subsequent
 * paragraph in the document as changed, which turns one real finding into two
 * thousand fake ones. So children are aligned by longest-common-subsequence over
 * a signature, after trimming the common prefix and suffix — which is near-linear
 * for the localised edits that dominate a round-trip suite, and still correct
 * when the change is large.
 */

import {
  elementQName,
  qname,
  serializeCanon,
  type CanonAttr,
  type CanonElement,
  type CanonNode,
} from './canonicalize.js';

export type DiffKind =
  | 'element-removed'
  | 'element-added'
  | 'element-moved'
  | 'element-replaced'
  | 'attr-removed'
  | 'attr-added'
  | 'attr-changed'
  | 'text-changed'
  | 'text-removed'
  | 'text-added';

export interface DiffEntry {
  readonly kind: DiffKind;
  /** Location in the source tree, e.g. `/w:document/w:body/w:p[3]/w:r[1]`. */
  readonly path: string;
  /** Qualified name of the element the difference concerns. */
  readonly element: string;
  /** Attribute name, for attribute-level differences. */
  readonly attr?: string;
  readonly before?: string;
  readonly after?: string;
}

export interface DiffOptions {
  /** Stop after this many differences. Guards against a pathological blow-up. */
  readonly maxEntries?: number;
}

/** Compare two canonical trees. Entries are in document order. */
export function diffTrees(
  source: CanonElement,
  output: CanonElement,
  options: DiffOptions = {},
): DiffEntry[] {
  const max = options.maxEntries ?? 5000;
  const entries: DiffEntry[] = [];
  diffElement(source, output, '', entries, max);
  return entries;
}

function diffElement(
  a: CanonElement,
  b: CanonElement,
  parentPath: string,
  out: DiffEntry[],
  max: number,
): void {
  if (out.length >= max) return;

  const path = `${parentPath}/${elementQName(a)}`;

  if (a.ns !== b.ns || a.local !== b.local) {
    out.push({
      kind: 'element-replaced',
      path,
      element: elementQName(a),
      before: elementQName(a),
      after: elementQName(b),
    });
    return;
  }

  diffAttrs(a.attrs, b.attrs, path, elementQName(a), out, max);
  diffChildren(a.children, b.children, path, out, max);
}

function diffAttrs(
  a: readonly CanonAttr[],
  b: readonly CanonAttr[],
  path: string,
  element: string,
  out: DiffEntry[],
  max: number,
): void {
  const bByName = new Map(b.map((x) => [qname(x.ns, x.local), x] as const));
  const seen = new Set<string>();

  for (const attr of a) {
    if (out.length >= max) return;
    const name = qname(attr.ns, attr.local);
    seen.add(name);
    const other = bByName.get(name);
    if (other === undefined) {
      out.push({ kind: 'attr-removed', path, element, attr: name, before: attr.value });
    } else if (other.value !== attr.value) {
      out.push({
        kind: 'attr-changed',
        path,
        element,
        attr: name,
        before: attr.value,
        after: other.value,
      });
    }
  }

  for (const attr of b) {
    if (out.length >= max) return;
    const name = qname(attr.ns, attr.local);
    if (!seen.has(name)) {
      out.push({ kind: 'attr-added', path, element, attr: name, after: attr.value });
    }
  }
}

/**
 * Coarse key: element type only. Used to decide whether an unmatched removal and
 * an unmatched insertion are plausibly the same node, edited.
 */
function signature(n: CanonNode): string {
  return n.type === 'text' ? '#text' : elementQName(n);
}

/**
 * Content-sensitive key: element type plus a hash of the whole subtree.
 *
 * Alignment needs both keys, and using either alone breaks a case the suite
 * cares about. Aligning on the coarse key alone fails whenever siblings share a
 * name — which for `w:p` is *always* — because LCS then has nothing to tell one
 * paragraph from another, pairs them off positionally, and turns one inserted
 * paragraph into a cascade of spurious text changes. Aligning on content alone
 * fails the opposite way: a one-character edit changes the hash, so the
 * paragraph reports as deleted-and-re-added instead of edited, and the diff no
 * longer says what actually happened.
 *
 * So: LCS on content to lock down the parts that are genuinely identical, then a
 * second pass over the leftovers using the coarse key to recover edits.
 */
const contentSigCache = new WeakMap<object, string>();

function contentSignature(n: CanonNode): string {
  if (n.type === 'text') return `#text:${hash(n.text)}`;
  const cached = contentSigCache.get(n);
  if (cached !== undefined) return cached;

  let acc = elementQName(n);
  for (const a of n.attrs) acc += `${qname(a.ns, a.local)}=${a.value}`;
  for (const c of n.children) acc += `${contentSignature(c)}`;

  const sig = `${elementQName(n)}:${hash(acc)}`;
  contentSigCache.set(n, sig);
  return sig;
}

/** FNV-1a. Fast, and collisions only cost a slightly worse diff, never a wrong one. */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

function diffChildren(
  a: readonly CanonNode[],
  b: readonly CanonNode[],
  path: string,
  out: DiffEntry[],
  max: number,
): void {
  // Index occurrences so paths read as `w:p[3]` rather than an opaque offset.
  const counters = new Map<string, number>();
  const childPath = (n: CanonNode): string => {
    const key = signature(n);
    const idx = (counters.get(key) ?? 0) + 1;
    counters.set(key, idx);
    return n.type === 'text' ? `${path}/text()[${idx}]` : `${path}`;
  };

  for (const op of alignSequences(a, b)) {
    if (out.length >= max) return;

    if (op.kind === 'move') {
      const node = a[op.aIndex];
      if (node === undefined || node.type !== 'element') continue;
      out.push({
        kind: 'element-moved',
        path: indexedPath(path, a, op.aIndex),
        element: elementQName(node),
        before: serializeCanon(node, 1),
      });
      continue;
    }

    switch (op.kind) {
      case 'equal': {
        const left = a[op.aIndex];
        const right = b[op.bIndex];
        if (left === undefined || right === undefined) break;
        const p = childPath(left);
        if (left.type === 'element' && right.type === 'element') {
          diffElement(left, right, indexedPath(path, a, op.aIndex), out, max);
        } else if (left.type === 'text' && right.type === 'text') {
          if (left.text !== right.text) {
            out.push({
              kind: 'text-changed',
              path: p,
              element: '#text',
              before: left.text,
              after: right.text,
            });
          }
        }
        break;
      }
      case 'remove': {
        const left = a[op.aIndex];
        if (left === undefined) break;
        out.push(
          left.type === 'text'
            ? { kind: 'text-removed', path, element: '#text', before: left.text }
            : {
                kind: 'element-removed',
                path: indexedPath(path, a, op.aIndex),
                element: elementQName(left),
                before: serializeCanon(left, 1),
              },
        );
        break;
      }
      case 'insert': {
        const right = b[op.bIndex];
        if (right === undefined) break;
        out.push(
          right.type === 'text'
            ? { kind: 'text-added', path, element: '#text', after: right.text }
            : {
                kind: 'element-added',
                path,
                element: elementQName(right),
                after: serializeCanon(right, 1),
              },
        );
        break;
      }
    }
  }
}

/** Build `/…/w:p[3]` by counting same-named siblings up to `index`. */
function indexedPath(parentPath: string, siblings: readonly CanonNode[], index: number): string {
  const node = siblings[index];
  if (node === undefined || node.type === 'text') return parentPath;
  const name = elementQName(node);
  let ordinal = 0;
  for (let i = 0; i <= index; i++) {
    const s = siblings[i];
    if (s !== undefined && s.type === 'element' && elementQName(s) === name) ordinal++;
  }
  return `${parentPath}/${name}[${ordinal}]`;
}

// ---------------------------------------------------------------------------
// Sequence alignment
// ---------------------------------------------------------------------------

type AlignOp =
  | { kind: 'equal'; aIndex: number; bIndex: number }
  | { kind: 'remove'; aIndex: number }
  | { kind: 'insert'; bIndex: number }
  | { kind: 'move'; aIndex: number; bIndex: number };

/**
 * Reclassify remove/insert pairs with identical content as moves.
 *
 * Without this, reordering an element reports as a deletion *and* an addition —
 * two findings, both saying "data lost", for a change that lost nothing. On the
 * corpus this was not a minor inaccuracy: it accounted for the large majority of
 * apparent regressions, because our serialiser emits `w:rPr` and `w:pPr`
 * children in the ECMA-376 canonical sequence while some producers do not.
 *
 * The distinction matters because the two have opposite severity. A dropped
 * element is data loss. A reordered property inside `w:rPr` is Word's own
 * required ordering being applied, and the file means exactly the same thing.
 * Conflating them buries real losses under noise, which is how a fidelity suite
 * stops being read.
 *
 * Matching is on full content signature, so only a genuinely identical subtree
 * counts as moved — an element that was reordered *and* altered still reports as
 * a change.
 */
function detectMoves(
  a: readonly CanonNode[],
  b: readonly CanonNode[],
  ops: readonly AlignOp[],
): AlignOp[] {
  const removes = ops.filter((o): o is { kind: 'remove'; aIndex: number } => o.kind === 'remove');
  const inserts = ops.filter((o): o is { kind: 'insert'; bIndex: number } => o.kind === 'insert');
  if (removes.length === 0 || inserts.length === 0) return [...ops];

  const insertsBySig = new Map<string, number[]>();
  for (const ins of inserts) {
    const node = b[ins.bIndex];
    if (node === undefined || node.type !== 'element') continue;
    const sig = contentSignature(node);
    const list = insertsBySig.get(sig);
    if (list === undefined) insertsBySig.set(sig, [ins.bIndex]);
    else list.push(ins.bIndex);
  }

  const movedInserts = new Set<number>();
  const movedRemoves = new Map<number, number>();

  for (const rem of removes) {
    const node = a[rem.aIndex];
    if (node === undefined || node.type !== 'element') continue;
    const candidates = insertsBySig.get(contentSignature(node));
    if (candidates === undefined) continue;
    const match = candidates.find((i) => !movedInserts.has(i));
    if (match === undefined) continue;
    movedInserts.add(match);
    movedRemoves.set(rem.aIndex, match);
  }

  const out: AlignOp[] = [];
  for (const op of ops) {
    if (op.kind === 'remove') {
      const to = movedRemoves.get(op.aIndex);
      out.push(to === undefined ? op : { kind: 'move', aIndex: op.aIndex, bIndex: to });
    } else if (op.kind === 'insert') {
      if (!movedInserts.has(op.bIndex)) out.push(op);
    } else {
      out.push(op);
    }
  }
  return out;
}

/**
 * Align two child sequences.
 *
 * Trims the common prefix and suffix first. In a round-trip suite almost every
 * difference is localised, so this reduces the quadratic LCS to a handful of
 * elements in the overwhelming majority of cases — and keeps the whole corpus
 * runnable in CI rather than becoming something nobody waits for.
 */
export function alignSequences(a: readonly CanonNode[], b: readonly CanonNode[]): AlignOp[] {
  const ops: AlignOp[] = [];

  // Trim the identical head and tail. Round-trip differences are overwhelmingly
  // localised, so this collapses the quadratic step to a handful of nodes in
  // almost every case and keeps the corpus runnable in CI.
  let start = 0;
  while (start < a.length && start < b.length) {
    const x = a[start];
    const y = b[start];
    if (x === undefined || y === undefined || contentSignature(x) !== contentSignature(y)) break;
    start++;
  }

  let endA = a.length - 1;
  let endB = b.length - 1;
  while (endA >= start && endB >= start) {
    const x = a[endA];
    const y = b[endB];
    if (x === undefined || y === undefined || contentSignature(x) !== contentSignature(y)) break;
    endA--;
    endB--;
  }

  for (let i = 0; i < start; i++) ops.push({ kind: 'equal', aIndex: i, bIndex: i });

  const midA: number[] = [];
  const midB: number[] = [];
  for (let i = start; i <= endA; i++) midA.push(i);
  for (let i = start; i <= endB; i++) midB.push(i);

  // Order matters. Exact-content pairs are claimed as moves first, then the
  // leftovers are paired by element type as edits. Running these the other way
  // round lets the coarse pass consume a reordered pair and report it as three
  // unrelated text changes, which is both wrong and unreadable.
  ops.push(...recoverEdits(a, b, detectMoves(a, b, lcsAlign(a, b, midA, midB))));

  for (let i = endA + 1, j = endB + 1; i < a.length && j < b.length; i++, j++) {
    ops.push({ kind: 'equal', aIndex: i, bIndex: j });
  }

  return ops;
}

/**
 * Third alignment pass: pair leftover removals with insertions of the same
 * element type and re-mark them `equal` so the diff recurses into them.
 *
 * Without this, editing a word inside a paragraph reports the whole paragraph as
 * deleted and a new one added — technically true, useless in review. With it,
 * the same edit reports as a single `text-changed` at the exact path, which is
 * what makes a regression readable at a glance.
 *
 * Pairing spans the whole child list rather than a contiguous run of non-equal
 * ops. Contiguity looked like a safe way to stop a removal at the top of a
 * document matching an unrelated insertion at the bottom, but it is the wrong
 * constraint: a single `equal` op landing between a removal and its insertion
 * splits the run and defeats the pairing entirely. That is not hypothetical — on
 * the corpus it was every remaining `w:rPr` and `w:trPr` finding, where the
 * reordered container sat on the far side of an unchanged sibling.
 *
 * The safeguard is nearest-match instead: each removal takes the unused
 * insertion of the same element name closest to it. Within one parent's child
 * list that is unambiguous in the case that matters — OOXML property containers
 * permit at most one child of each name — and elsewhere it prefers the local
 * pairing over a distant one.
 */
function recoverEdits(
  a: readonly CanonNode[],
  b: readonly CanonNode[],
  ops: readonly AlignOp[],
): AlignOp[] {
  const removals: number[] = [];
  const insertions: number[] = [];
  for (const op of ops) {
    if (op.kind === 'remove') removals.push(op.aIndex);
    else if (op.kind === 'insert') insertions.push(op.bIndex);
  }
  if (removals.length === 0 || insertions.length === 0) return [...ops];

  const usedInsert = new Set<number>();
  const pairedRemoval = new Map<number, number>();

  for (const aIndex of removals) {
    const left = a[aIndex];
    if (left === undefined) continue;
    const wanted = signature(left);

    let best: number | undefined;
    let bestDistance = Infinity;
    for (const bIndex of insertions) {
      if (usedInsert.has(bIndex)) continue;
      const right = b[bIndex];
      if (right === undefined || signature(right) !== wanted) continue;
      const distance = Math.abs(bIndex - aIndex);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = bIndex;
      }
    }

    if (best !== undefined) {
      usedInsert.add(best);
      pairedRemoval.set(aIndex, best);
    }
  }

  const out: AlignOp[] = [];
  for (const op of ops) {
    if (op.kind === 'remove') {
      const bIndex = pairedRemoval.get(op.aIndex);
      out.push(bIndex === undefined ? op : { kind: 'equal', aIndex: op.aIndex, bIndex });
    } else if (op.kind === 'insert') {
      if (!usedInsert.has(op.bIndex)) out.push(op);
    } else {
      out.push(op);
    }
  }
  return out;
}

/**
 * Longest-common-subsequence alignment over the non-trivial middle.
 *
 * Falls back to a plain remove-all/insert-all when the region is large enough
 * that the DP table would be a memory problem. A diff that big is already a
 * "something went badly wrong" signal; there is nothing gained by computing the
 * optimal edit script for it.
 */
const LCS_CELL_BUDGET = 4_000_000;

function lcsAlign(
  a: readonly CanonNode[],
  b: readonly CanonNode[],
  aIdx: readonly number[],
  bIdx: readonly number[],
): AlignOp[] {
  const n = aIdx.length;
  const m = bIdx.length;
  if (n === 0 && m === 0) return [];
  if (n === 0) return bIdx.map((bIndex) => ({ kind: 'insert', bIndex }) as const);
  if (m === 0) return aIdx.map((aIndex) => ({ kind: 'remove', aIndex }) as const);

  if (n * m > LCS_CELL_BUDGET) {
    return [
      ...aIdx.map((aIndex) => ({ kind: 'remove', aIndex }) as const),
      ...bIdx.map((bIndex) => ({ kind: 'insert', bIndex }) as const),
    ];
  }

  // Content signatures, not the coarse element-name key. With the coarse key
  // every `w:p` looks alike, so LCS has nothing to align on and simply pairs
  // them off positionally — which silently defeats the whole two-pass design.
  // Coarse matching still happens, but afterwards, in `recoverEdits`.
  const sigA = aIdx.map((i) => {
    const node = a[i];
    return node === undefined ? '' : contentSignature(node);
  });
  const sigB = bIdx.map((j) => {
    const node = b[j];
    return node === undefined ? '' : contentSignature(node);
  });

  // table[i][j] = LCS length of sigA[i..] and sigB[j..]
  const width = m + 1;
  const table = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i * width + j] =
        sigA[i] === sigB[j]
          ? (table[(i + 1) * width + (j + 1)] ?? 0) + 1
          : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + (j + 1)] ?? 0);
    }
  }

  const ops: AlignOp[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    const ai = aIdx[i];
    const bj = bIdx[j];
    if (ai === undefined || bj === undefined) break;
    if (sigA[i] === sigB[j]) {
      ops.push({ kind: 'equal', aIndex: ai, bIndex: bj });
      i++;
      j++;
    } else if ((table[(i + 1) * width + j] ?? 0) >= (table[i * width + (j + 1)] ?? 0)) {
      ops.push({ kind: 'remove', aIndex: ai });
      i++;
    } else {
      ops.push({ kind: 'insert', bIndex: bj });
      j++;
    }
  }
  for (; i < n; i++) {
    const ai = aIdx[i];
    if (ai !== undefined) ops.push({ kind: 'remove', aIndex: ai });
  }
  for (; j < m; j++) {
    const bj = bIdx[j];
    if (bj !== undefined) ops.push({ kind: 'insert', bIndex: bj });
  }
  return ops;
}
