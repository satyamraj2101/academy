/**
 * Dangling cross-references (`PROJECT-PLAN.md` Phase B item 7): "a dangling
 * cross-reference after conditional exclusion is a hard validation failure,
 * not a warning" — checked here, against whatever survived resolution, never
 * before it (a `REF` pointing at a bookmark that a later condition excludes
 * is exactly the bug this exists to catch).
 *
 * Word encodes a field two ways, and a `REF`/`PAGEREF` can arrive as either:
 *
 *   `w:fldSimple`   one element, `w:instr` attribute, cached-result children.
 *   `w:fldChar`     begin -> instruction runs -> separate -> cached result -> end,
 *                   spread across ordinary sibling runs (`fields.ts` describes
 *                   the same shape for `PAGE`/`NUMPAGES`).
 *
 * so both are read here rather than only the simpler one.
 */

import {
  fieldKeyword,
  type BlockNode,
  type InlineNode,
  type RunContent,
} from '@agmx/ooxml-model';
import type { ResolveIssue } from './types.js';

const REF_KEYWORDS = new Set(['REF', 'PAGEREF']);

/** The bookmark name out of an instruction like ` REF _Ref12345 \h `, ignoring `\`-prefixed switches. */
function targetOf(instruction: string): string | undefined {
  const parts = instruction.trim().split(/\s+/).slice(1);
  return parts.find((p) => !p.startsWith('\\'));
}

function collectBookmarksInline(nodes: readonly InlineNode[], into: Set<string>): void {
  for (const node of nodes) {
    switch (node.kind) {
      case 'bookmarkStart':
        into.add(node.name);
        break;
      case 'hyperlink':
      case 'ins':
      case 'del':
      case 'contentControlInline':
      case 'fieldSimple':
        collectBookmarksInline(node.children, into);
        break;
      case 'run':
      case 'bookmarkEnd':
      case 'commentRangeStart':
      case 'commentRangeEnd':
        break;
    }
  }
}

/** Every bookmark name starting anywhere in one paragraph. See `refTargetsInParagraph` for why this is exported. */
export function bookmarksInParagraph(children: readonly InlineNode[]): readonly string[] {
  const names = new Set<string>();
  collectBookmarksInline(children, names);
  return [...names];
}

function collectBookmarks(blocks: readonly BlockNode[], into: Set<string>): void {
  for (const block of blocks) {
    switch (block.kind) {
      case 'paragraph':
        for (const name of bookmarksInParagraph(block.children)) into.add(name);
        break;
      case 'table':
        for (const row of block.rows) for (const cell of row.cells) collectBookmarks(cell.children, into);
        break;
      case 'contentControlBlock':
        collectBookmarks(block.children, into);
        break;
      case 'rawBlock':
        break;
    }
  }
}

function collectFieldSimpleTargets(nodes: readonly InlineNode[], into: Set<string>): void {
  for (const node of nodes) {
    if (node.kind === 'fieldSimple' && REF_KEYWORDS.has(fieldKeyword(node.instruction))) {
      const t = targetOf(node.instruction);
      if (t !== undefined) into.add(t);
    }
    switch (node.kind) {
      case 'hyperlink':
      case 'ins':
      case 'del':
      case 'contentControlInline':
      case 'fieldSimple':
        collectFieldSimpleTargets(node.children, into);
        break;
      case 'run':
      case 'bookmarkStart':
      case 'bookmarkEnd':
      case 'commentRangeStart':
      case 'commentRangeEnd':
        break;
    }
  }
}

/** A paragraph's run content, flattened through every inline wrapper, in document order — the shape `w:fldChar` pairing needs, since begin/separate/end are ordinary run siblings that can sit either side of a wrapper boundary. */
function flattenRunContent(nodes: readonly InlineNode[]): RunContent[] {
  const out: RunContent[] = [];
  for (const node of nodes) {
    switch (node.kind) {
      case 'run':
        out.push(...node.children);
        break;
      case 'hyperlink':
      case 'ins':
      case 'del':
      case 'contentControlInline':
      case 'fieldSimple':
        out.push(...flattenRunContent(node.children));
        break;
      case 'bookmarkStart':
      case 'bookmarkEnd':
      case 'commentRangeStart':
      case 'commentRangeEnd':
        break;
    }
  }
  return out;
}

/** `REF`/`PAGEREF` targets out of `w:fldChar` begin/separate/end sequences already flattened by `flattenRunContent`. */
function refTargetsFromRunContent(items: readonly RunContent[]): string[] {
  const targets: string[] = [];
  let collecting = false;
  let buffer = '';

  const flush = (): void => {
    if (REF_KEYWORDS.has(fieldKeyword(buffer))) {
      const t = targetOf(buffer);
      if (t !== undefined) targets.push(t);
    }
  };

  for (const item of items) {
    if (item.kind === 'fieldChar') {
      if (item.charType === 'begin') {
        collecting = true;
        buffer = '';
      } else if (item.charType === 'separate') {
        flush();
        collecting = false;
      } else {
        // 'end' with no preceding 'separate' — a field with no cached
        // result, the instruction was still open right up to here.
        if (collecting) flush();
        collecting = false;
      }
      continue;
    }
    if (item.kind === 'instrText' && collecting) buffer += item.text;
  }

  return targets;
}

/**
 * Every `REF`/`PAGEREF` target referenced anywhere in one paragraph, either
 * encoding. Exported so `validation.ts` can reuse the same detection while
 * layering its own condition-context tracking on top — the two need the same
 * "what does this paragraph reference" answer, only one of them also asks
 * "under which conditions."
 */
export function refTargetsInParagraph(children: readonly InlineNode[]): readonly string[] {
  const targets = new Set<string>();
  collectFieldSimpleTargets(children, targets);
  for (const t of refTargetsFromRunContent(flattenRunContent(children))) targets.add(t);
  return [...targets];
}

function collectRefTargets(blocks: readonly BlockNode[], into: Set<string>): void {
  for (const block of blocks) {
    switch (block.kind) {
      case 'paragraph':
        for (const t of refTargetsInParagraph(block.children)) into.add(t);
        break;
      case 'table':
        for (const row of block.rows) for (const cell of row.cells) collectRefTargets(cell.children, into);
        break;
      case 'contentControlBlock':
        collectRefTargets(block.children, into);
        break;
      case 'rawBlock':
        break;
    }
  }
}

/** Every `REF`/`PAGEREF` in `blocks` whose target bookmark did not survive. */
export function findDanglingReferences(blocks: readonly BlockNode[]): readonly ResolveIssue[] {
  const bookmarks = new Set<string>();
  collectBookmarks(blocks, bookmarks);
  const targets = new Set<string>();
  collectRefTargets(blocks, targets);

  const issues: ResolveIssue[] = [];
  for (const target of targets) {
    if (!bookmarks.has(target)) {
      issues.push({
        kind: 'dangling-reference',
        message: `cross-reference to '${target}' has no surviving bookmark`,
      });
    }
  }
  return issues;
}
