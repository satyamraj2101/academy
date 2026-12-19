/**
 * Compare two versions of a document into a single redlined one.
 *
 * The other half of tracked changes, and the half that matters when the
 * counterparty sends back a clean draft instead of a marked-up one — which, in
 * practice, is most of the time. Word calls it Compare Documents. Given the
 * version we sent and the version that came back, this produces one document
 * whose differences are ordinary `w:ins` and `w:del` revisions, so everything
 * built for tracked changes — rendering, accept, reject — works on it unchanged
 * rather than needing a second pipeline.
 *
 * Two levels, because one is not enough. Diffing whole paragraphs finds that a
 * clause changed but redlines the entire clause, which is unreadable on a
 * paragraph of any length. Diffing every word across the document finds
 * spurious matches between unrelated clauses. So paragraphs are matched first,
 * then words are diffed inside each matched pair.
 *
 * Matching is by text, not by identity. Two versions of a contract that have
 * been through Word have no stable ids in common — the second is usually a
 * saved copy of the first — so anything relying on `w:id` or on this engine's
 * own node ids would match nothing.
 */

import type { BlockNode, InlineNode, Paragraph, Table } from '@agmx/ooxml-model';

export interface CompareOptions {
  /** Recorded as the author of every revision produced. */
  readonly author?: string;
  /** Recorded as the date. Defaults to now, in the format Word writes. */
  readonly date?: string;
  /**
   * How alike two paragraphs must be to count as the same one edited, rather
   * than one deleted and another inserted. Raising it produces cleaner but
   * blunter redlines; lowering it finds edits between clauses that merely
   * resemble each other.
   */
  readonly matchThreshold?: number;
}

let counter = 0;
/** Revision ids only have to be unique within the document. */
const nextId = (): string => `cmp${++counter}`;

// ---------------------------------------------------------------------------
// Text extraction
// ---------------------------------------------------------------------------

function textOf(nodes: readonly InlineNode[]): string {
  let out = '';
  for (const node of nodes) {
    const n = node as unknown as { kind: string; text?: string; children?: readonly InlineNode[] };
    if (n.kind === 'text' && typeof n.text === 'string') out += n.text;
    if (n.children !== undefined) out += textOf(n.children);
  }
  return out;
}

/**
 * Split into words, keeping the whitespace attached to the word before it.
 *
 * Keeping separators inside the tokens is what makes a reassembled paragraph
 * read correctly: diffing bare words and rejoining with single spaces quietly
 * rewrites every run of whitespace in the document, and on a contract that is a
 * diff against itself the next time anyone compares.
 */
export function tokenize(text: string): string[] {
  return text.match(/\S+\s*|\s+/g) ?? [];
}

// ---------------------------------------------------------------------------
// Diff
// ---------------------------------------------------------------------------

export type Op = { readonly op: 'same' | 'ins' | 'del'; readonly tokens: string[] };

/**
 * Longest common subsequence over tokens, emitted as runs of same/ins/del.
 *
 * Quadratic in the token count, which is fine per paragraph — a long clause is
 * a few hundred tokens — and is why paragraphs are matched first rather than
 * running one diff over the whole document.
 */
export function diffTokens(before: readonly string[], after: readonly string[]): Op[] {
  const n = before.length;
  const m = after.length;

  // lcs[i][j] = length of the longest common subsequence of before[i..], after[j..]
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i]![j] =
        before[i] === after[j]
          ? lcs[i + 1]![j + 1]! + 1
          : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }

  const ops: Op[] = [];
  const push = (op: Op['op'], token: string): void => {
    const last = ops[ops.length - 1];
    if (last !== undefined && last.op === op) last.tokens.push(token);
    else ops.push({ op, tokens: [token] });
  };

  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (before[i] === after[j]) {
      push('same', before[i]!);
      i++;
      j++;
    } else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) {
      push('del', before[i]!);
      i++;
    } else {
      push('ins', after[j]!);
      j++;
    }
  }
  while (i < n) push('del', before[i++]!);
  while (j < m) push('ins', after[j++]!);
  return ops;
}

/** 0 to 1: how much of the two token sequences is common. */
export function similarity(before: readonly string[], after: readonly string[]): number {
  if (before.length === 0 && after.length === 0) return 1;
  const ops = diffTokens(before, after);
  const same = ops.filter((o) => o.op === 'same').reduce((n, o) => n + o.tokens.length, 0);
  return (2 * same) / (before.length + after.length);
}

// ---------------------------------------------------------------------------
// Building revised content
// ---------------------------------------------------------------------------

interface Ctx {
  readonly author: string;
  readonly date: string;
}

const runOf = (text: string, deleted = false): InlineNode =>
  ({
    kind: 'run',
    id: nextId(),
    children: [{ kind: 'text', id: nextId(), text, ...(deleted ? { deleted: true } : {}) }],
  }) as unknown as InlineNode;

const wrap = (kind: 'ins' | 'del', ctx: Ctx, children: InlineNode[]): InlineNode =>
  ({
    kind,
    id: nextId(),
    revisionId: nextId(),
    author: ctx.author,
    date: ctx.date,
    children,
  }) as unknown as InlineNode;

/** One paragraph's worth of inline content, redlined against another's. */
function redlineInline(before: string, after: string, ctx: Ctx): InlineNode[] {
  const out: InlineNode[] = [];
  for (const op of diffTokens(tokenize(before), tokenize(after))) {
    const text = op.tokens.join('');
    if (text === '') continue;
    if (op.op === 'same') out.push(runOf(text));
    else if (op.op === 'ins') out.push(wrap('ins', ctx, [runOf(text)]));
    else out.push(wrap('del', ctx, [runOf(text, true)]));
  }
  return out;
}

/** Mark every run in a subtree as inserted or deleted, keeping its formatting. */
function markWhole(nodes: readonly InlineNode[], kind: 'ins' | 'del', ctx: Ctx): InlineNode[] {
  const inner = kind === 'del' ? markDeletedText(nodes) : nodes;
  return [wrap(kind, ctx, [...inner])];
}

/** A deletion's text has to become `w:delText`, or it exports as live text. */
function markDeletedText(nodes: readonly InlineNode[]): InlineNode[] {
  return nodes.map((node) => {
    const n = node as unknown as { kind: string; children?: readonly InlineNode[] };
    if (n.kind === 'text') return { ...(node as object), deleted: true } as unknown as InlineNode;
    if (n.children !== undefined) {
      return { ...(node as object), children: markDeletedText(n.children) } as unknown as InlineNode;
    }
    return node;
  });
}

// ---------------------------------------------------------------------------
// Comparing documents
// ---------------------------------------------------------------------------

interface Entry {
  readonly block: BlockNode;
  readonly text: string;
  readonly tokens: string[];
}

const entryOf = (block: BlockNode): Entry => {
  const text = block.kind === 'paragraph' ? textOf(block.children) : blockText(block);
  return { block, text, tokens: tokenize(text) };
};

function blockText(block: BlockNode): string {
  if (block.kind === 'paragraph') return textOf(block.children);
  if (block.kind === 'table') {
    const parts: string[] = [];
    for (const row of (block as Table).rows) {
      for (const cell of row.cells) for (const b of cell.children) parts.push(blockText(b));
    }
    return parts.join('\n');
  }
  if (block.kind === 'contentControlBlock') {
    return block.children.map((b) => blockText(b)).join('\n');
  }
  return '';
}

/**
 * Compare two document bodies, returning one body with the differences tracked.
 *
 * Blocks are aligned by their text — a subsequence match on exact equality
 * first, so unchanged clauses are recognised for free — and what falls between
 * two anchors is then paired up by similarity. A pair that is alike enough is
 * one paragraph edited and gets a word-level redline; anything else is a
 * deletion followed by an insertion, which is what Word shows when a clause is
 * replaced rather than amended.
 */
export function compareVersions(
  before: readonly BlockNode[],
  after: readonly BlockNode[],
  options: CompareOptions = {},
): BlockNode[] {
  const ctx: Ctx = {
    author: options.author ?? 'Comparison',
    date: options.date ?? new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
  };
  const threshold = options.matchThreshold ?? 0.5;

  const a = before.map(entryOf);
  const b = after.map(entryOf);

  // Anchor on identical blocks first. Most of a negotiated draft is untouched,
  // and matching those exactly keeps the expensive similarity pass to the parts
  // that actually differ.
  const ops = diffTokens(
    a.map((e) => e.text),
    b.map((e) => e.text),
  );

  const out: BlockNode[] = [];
  let ai = 0;
  let bi = 0;
  let pendingDeleted: Entry[] = [];

  /** Pair up what sits between two anchors, by how alike the two sides are. */
  const flush = (inserted: Entry[]): void => {
    const dels = pendingDeleted;
    pendingDeleted = [];
    const used = new Set<number>();

    for (const ins of inserted) {
      let best = -1;
      let bestScore = threshold;
      for (let k = 0; k < dels.length; k++) {
        if (used.has(k)) continue;
        const score = similarity(dels[k]!.tokens, ins.tokens);
        if (score > bestScore) {
          bestScore = score;
          best = k;
        }
      }

      if (best === -1) {
        out.push(insertedBlock(ins.block, ctx));
        continue;
      }
      used.add(best);
      const from = dels[best]!;
      // Both sides are paragraphs: redline word by word. Anything else is
      // replaced wholesale, since a table diffed against a paragraph has no
      // meaningful word-level answer.
      if (from.block.kind === 'paragraph' && ins.block.kind === 'paragraph') {
        out.push({
          ...(ins.block as Paragraph),
          children: redlineInline(from.text, ins.text, ctx),
        } as Paragraph);
      } else {
        out.push(deletedBlock(from.block, ctx));
        out.push(insertedBlock(ins.block, ctx));
      }
    }

    for (let k = 0; k < dels.length; k++) {
      if (!used.has(k)) out.push(deletedBlock(dels[k]!.block, ctx));
    }
  };

  for (const op of ops) {
    if (op.op === 'same') {
      flush([]);
      for (let k = 0; k < op.tokens.length; k++) out.push(b[bi++]!.block), ai++;
    } else if (op.op === 'del') {
      for (let k = 0; k < op.tokens.length; k++) pendingDeleted.push(a[ai++]!);
    } else {
      const inserted: Entry[] = [];
      for (let k = 0; k < op.tokens.length; k++) inserted.push(b[bi++]!);
      flush(inserted);
    }
  }
  flush([]);

  return out;
}

function insertedBlock(block: BlockNode, ctx: Ctx): BlockNode {
  if (block.kind !== 'paragraph') return block;
  return { ...block, children: markWhole(block.children, 'ins', ctx) } as Paragraph;
}

function deletedBlock(block: BlockNode, ctx: Ctx): BlockNode {
  if (block.kind !== 'paragraph') return block;
  return { ...block, children: markWhole(block.children, 'del', ctx) } as Paragraph;
}
