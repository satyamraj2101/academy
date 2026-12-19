/**
 * Diff classification.
 *
 * A raw structural diff answers "what changed". The question that gates a
 * release is "does this change mean we lost something", and those are not the
 * same question. Word rewrites plenty of its own bookkeeping on every save, and
 * an edit we deliberately applied is supposed to show up.
 *
 * So every difference is sorted into exactly one of three buckets:
 *
 *   REGRESSION  Evidence of data loss or corruption. CI fails on any of these.
 *   BENIGN      Derived or cached state that carries no document semantics.
 *   INTENDED    A change the test declared it was going to make.
 *
 * The default is REGRESSION. A difference is only demoted by a rule that says
 * why, which keeps the suite honest — nothing gets quietly excused.
 */

import type { DiffEntry } from './diff.js';

export type Classification = 'REGRESSION' | 'BENIGN' | 'INTENDED';

export interface ClassifiedDiff extends DiffEntry {
  readonly classification: Classification;
  /** Why it was demoted. Absent for regressions. */
  readonly reason?: string;
}

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const w = (local: string): string => `{${W_NS}}${local}`;

interface BenignRule {
  readonly reason: string;
  readonly matches: (d: DiffEntry) => boolean;
}

/**
 * Elements Word derives rather than authors.
 *
 * `w:lastRenderedPageBreak` is Word's cache of where *it* broke pages last time
 * it laid the document out. It is advisory, regenerated on next open, and
 * differs between Word versions — treating it as loss would fail every file in
 * the corpus while telling us nothing.
 *
 * `w:proofErr` marks spell- and grammar-check ranges. `_GoBack` is the bookmark
 * Word drops at the last edit position. Both are session state.
 */
const DERIVED_ELEMENTS = new Set<string>([
  w('lastRenderedPageBreak'),
  w('proofErr'),
  w('noProof'),
]);

/**
 * Property containers, where child order is fixed by the schema.
 *
 * ECMA-376 defines a required sequence for the children of these elements, so
 * reordering within one is not a semantic change — it is the canonical order
 * being applied. Producers vary in how closely they follow it, and our
 * serialiser emits the canonical sequence, so a rebuilt `w:rPr` legitimately
 * differs in child order from one written by, say, Aspose.
 *
 * A move *outside* these containers is a different matter entirely: relocating a
 * paragraph or a table row changes the document, and stays a regression.
 */
const ORDERED_PROPERTY_CONTAINERS = [
  'pPr',
  'rPr',
  'tblPr',
  'trPr',
  'tcPr',
  'sectPr',
  'tblPrEx',
  'numPr',
].map((local) => `{${W_NS}}${local}`);

const isInsidePropertyContainer = (path: string): boolean =>
  ORDERED_PROPERTY_CONTAINERS.some((c) => path.includes(c));

const DEFAULT_BENIGN_RULES: readonly BenignRule[] = [
  {
    reason:
      'reordered within a schema-ordered property container; ECMA-376 fixes this ' +
      'sequence, so the content is identical and the order is the canonical one',
    matches: (d) => d.kind === 'element-moved' && isInsidePropertyContainer(d.path),
  },
  {
    reason: "Word-derived layout cache, regenerated on open and version-dependent",
    matches: (d) => DERIVED_ELEMENTS.has(d.element),
  },
  {
    reason: "Word's last-edit-position bookmark, not document content",
    matches: (d) =>
      (d.element === w('bookmarkStart') || d.element === w('bookmarkEnd')) &&
      (d.before?.includes('_GoBack') === true || d.after?.includes('_GoBack') === true),
  },
  {
    reason: 'Revision-save identifier: Word edit-session bookkeeping, no semantics',
    matches: (d) => d.attr?.startsWith(`{${W_NS}}rsid`) === true || d.element.includes('}rsid'),
  },
];

/**
 * A declared intentional change, matched against the diff.
 *
 * Written by whichever test applied the edit. Requiring the test to describe the
 * change up front — rather than reviewing the diff afterwards and waving through
 * whatever appears — is what stops "intended" from becoming a place to hide
 * regressions.
 */
export interface IntendedChange {
  /** Path prefix the change is confined to. */
  readonly pathPrefix?: string;
  readonly element?: string;
  readonly kind?: DiffEntry['kind'];
  /** Exact expected `after` text, when the test knows it. */
  readonly after?: string;
  readonly reason: string;
}

export interface ClassifyOptions {
  readonly intended?: readonly IntendedChange[];
  /** Extra benign rules for a specific corpus file. Use sparingly and explain. */
  readonly extraBenign?: readonly BenignRule[];
}

function matchesIntent(d: DiffEntry, i: IntendedChange): boolean {
  if (i.pathPrefix !== undefined && !d.path.startsWith(i.pathPrefix)) return false;
  if (i.element !== undefined && d.element !== i.element) return false;
  if (i.kind !== undefined && d.kind !== i.kind) return false;
  if (i.after !== undefined && d.after !== i.after) return false;
  return true;
}

export function classifyDiff(d: DiffEntry, options: ClassifyOptions = {}): ClassifiedDiff {
  for (const intent of options.intended ?? []) {
    if (matchesIntent(d, intent)) {
      return { ...d, classification: 'INTENDED', reason: intent.reason };
    }
  }
  for (const rule of [...DEFAULT_BENIGN_RULES, ...(options.extraBenign ?? [])]) {
    if (rule.matches(d)) {
      return { ...d, classification: 'BENIGN', reason: rule.reason };
    }
  }
  return { ...d, classification: 'REGRESSION' };
}

export function classifyAll(
  diffs: readonly DiffEntry[],
  options: ClassifyOptions = {},
): ClassifiedDiff[] {
  return diffs.map((d) => classifyDiff(d, options));
}

export interface DiffSummary {
  readonly total: number;
  readonly regressions: number;
  readonly benign: number;
  readonly intended: number;
  /** The only field that decides pass or fail. */
  readonly clean: boolean;
}

export function summarize(diffs: readonly ClassifiedDiff[]): DiffSummary {
  let regressions = 0;
  let benign = 0;
  let intended = 0;
  for (const d of diffs) {
    if (d.classification === 'REGRESSION') regressions++;
    else if (d.classification === 'BENIGN') benign++;
    else intended++;
  }
  return { total: diffs.length, regressions, benign, intended, clean: regressions === 0 };
}
