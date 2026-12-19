/**
 * The template test harness (`PROJECT-PLAN.md` Phase B item 10; `DESIGN.md`
 * §7's closing argument): a template carries test cases — given these
 * values, this clause appears, this field reads that — run on every
 * publish. This is the property that makes the expression language's
 * expressiveness (§7's third rung, named functions included) safe rather
 * than a liability: an expression is held to the same standard ordinary code
 * is, not exempted from it because it lives in a template instead of a file.
 *
 * Every check is keyed by **tag**, not node id — a condition's `cond.<name>`,
 * a variant table's `variant.<field>`, a field's own tag. Tags are what an
 * author actually wrote and can write a test case against; node ids are
 * import-assigned and mean nothing across a template edit.
 *
 * A condition/variant's outcome is read from `ResolveOutput.decisions`, not
 * by searching the resolved `blocks` — the whole point of a decision is that
 * its wrapper is gone from the output once made. A field's expected text is
 * checked *without* re-resolving the whole document: `classifyField` and
 * `formatFieldValue` are pure functions of a tag, the catalog, and the test
 * case's own `values`, so a synthetic single-control lookup gives the exact
 * same answer `resolveDocument` would have produced for that field, cheaper
 * and independent of where in the document it actually sits.
 */

import {
  classifyField,
  type BlockNode,
  type ContentControlInline,
  type FieldCatalog,
  type Value,
} from '@agmx/ooxml-model';
import { formatFieldValue, resolveDocument } from './resolve.js';

export interface TemplateTestExpectation {
  /** Condition tags (`cond.<name>`) expected to be included in this run. */
  readonly conditionsIncluded?: readonly string[];
  /** Condition tags expected to be excluded in this run. */
  readonly conditionsExcluded?: readonly string[];
  /** Variant table tag to the case (`matchValue`, `'default'` for the fallback) expected to win. */
  readonly variantChosen?: Readonly<Record<string, string>>;
  /** Field tag to the exact rendered text `resolveDocument` should produce for it. */
  readonly fieldText?: Readonly<Record<string, string>>;
  /**
   * Whether `resolveDocument`'s own `issues` are allowed for this case.
   * Defaults to `false`: a template test that tolerates an unresolved field
   * or a dangling reference and calls itself passing is not evidence of
   * anything. Set `true` only for a case deliberately testing failure
   * behaviour itself.
   */
  readonly allowIssues?: boolean;
}

export interface TemplateTestCase {
  readonly name: string;
  readonly values: Readonly<Record<string, Value>>;
  /** Overrides the template-level `conditions` map for this case only, when a test needs a condition's own source to differ from production (rare — usually omitted). */
  readonly conditions?: Readonly<Record<string, string>>;
  readonly expect: TemplateTestExpectation;
}

export interface TemplateTestFailure {
  readonly message: string;
}

export interface TemplateTestResult {
  readonly name: string;
  readonly passed: boolean;
  readonly failures: readonly TemplateTestFailure[];
}

/** A minimal, position-independent control — enough for `classifyField` to answer "what does tag X resolve to," nothing else about it matters here. */
function syntheticFieldControl(tag: string): ContentControlInline {
  return { kind: 'contentControlInline', id: `harness~${tag}`, children: [], sdtPr: { tag, children: [] } };
}

export function runTemplateTest(
  blocks: readonly BlockNode[],
  fieldCatalog: FieldCatalog,
  testCase: TemplateTestCase,
  templateConditions: Readonly<Record<string, string>> = {},
): TemplateTestResult {
  const conditions = testCase.conditions ?? templateConditions;
  const output = resolveDocument(blocks, { values: testCase.values, fieldCatalog, conditions });
  const failures: TemplateTestFailure[] = [];
  const expect = testCase.expect;

  if (!(expect.allowIssues ?? false) && output.issues.length > 0) {
    failures.push({
      message: `unexpected resolution issue(s): ${output.issues.map((i) => `[${i.kind}] ${i.message}`).join('; ')}`,
    });
  }

  const included = new Set(output.decisions.conditions.filter((d) => d.included).map((d) => d.tag));
  const excluded = new Set(output.decisions.conditions.filter((d) => !d.included).map((d) => d.tag));

  for (const tag of expect.conditionsIncluded ?? []) {
    if (!included.has(tag)) failures.push({ message: `expected '${tag}' to be included, but it was not` });
  }
  for (const tag of expect.conditionsExcluded ?? []) {
    if (!excluded.has(tag)) failures.push({ message: `expected '${tag}' to be excluded, but it was not` });
  }

  const chosenByTable = new Map(output.decisions.variants.map((v) => [v.tag, v.matchValue]));
  for (const [tableTag, expectedValue] of Object.entries(expect.variantChosen ?? {})) {
    const actual = chosenByTable.get(tableTag);
    if (actual !== expectedValue) {
      failures.push({
        message: `variant table '${tableTag}': expected case '${expectedValue}', got ${
          actual === undefined ? 'no decision recorded (no match, no fallback?)' : `'${actual}'`
        }`,
      });
    }
  }

  for (const [tag, expectedText] of Object.entries(expect.fieldText ?? {})) {
    const state = classifyField(syntheticFieldControl(tag), fieldCatalog, testCase.values);
    if (state?.kind !== 'resolved') {
      failures.push({
        message: `field '${tag}': expected text '${expectedText}', but it did not resolve (${state?.kind ?? 'no matching field'})`,
      });
      continue;
    }
    const actualText = formatFieldValue(state.value);
    if (actualText !== expectedText) {
      failures.push({ message: `field '${tag}': expected '${expectedText}', got '${actualText}'` });
    }
  }

  return { name: testCase.name, passed: failures.length === 0, failures };
}

/** Run every test case against one template, in order. Never throws — a case that cannot be evaluated fails with a message, the same as any other assertion here. */
export function runTemplateTests(
  blocks: readonly BlockNode[],
  fieldCatalog: FieldCatalog,
  testCases: readonly TemplateTestCase[],
  templateConditions: Readonly<Record<string, string>> = {},
): readonly TemplateTestResult[] {
  return testCases.map((tc) => runTemplateTest(blocks, fieldCatalog, tc, templateConditions));
}
