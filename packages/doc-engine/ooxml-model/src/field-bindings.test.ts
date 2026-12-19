import { describe, expect, it } from 'vitest';
import type { BlockNode, ContentControlBlock, ContentControlInline, Paragraph, SdtProperties } from './ast.js';
import { bindField, collectFieldBindings, collectSdtIds, nextAnchorRef } from './field-bindings.js';

const sdtProps = (overrides: Partial<SdtProperties> = {}): SdtProperties => ({ children: [], ...overrides });

const inlineControl = (
  id: string,
  overrides: Partial<SdtProperties> = {},
  children: ContentControlInline['children'] = [],
): ContentControlInline => ({
  kind: 'contentControlInline',
  id,
  children,
  sdtPr: sdtProps(overrides),
});

const blockControl = (
  id: string,
  overrides: Partial<SdtProperties> = {},
  children: readonly BlockNode[] = [],
): ContentControlBlock => ({
  kind: 'contentControlBlock',
  id,
  children,
  sdtPr: sdtProps(overrides),
});

const para = (id: string, children: Paragraph['children'] = []): Paragraph => ({
  kind: 'paragraph',
  id,
  children,
});

describe('collectSdtIds', () => {
  it('is empty for a document with no content controls', () => {
    expect(collectSdtIds([para('p1')])).toEqual(new Set());
  });

  it('collects an inline control\'s id from inside a paragraph', () => {
    const control = inlineControl('sdt1', { sdtId: '42' });
    expect(collectSdtIds([para('p1', [control])])).toEqual(new Set(['42']));
  });

  it('collects a block control\'s id', () => {
    const control = blockControl('sdt1', { sdtId: '7' });
    expect(collectSdtIds([control])).toEqual(new Set(['7']));
  });

  it('collects ids from nested block controls, and from inside table cells', () => {
    const nested = blockControl('sdt2', { sdtId: '2' });
    const outer = blockControl('sdt1', { sdtId: '1' }, [nested]);
    const table: BlockNode = {
      kind: 'table',
      id: 'tbl1',
      grid: [],
      rows: [{ kind: 'tableRow', id: 'tr1', cells: [{ kind: 'tableCell', id: 'tc1', children: [outer] }] }],
    };
    expect(collectSdtIds([table])).toEqual(new Set(['1', '2']));
  });

  it('ignores a control with no id, but still descends into it', () => {
    const inner = inlineControl('sdt2', { sdtId: '9', tag: 'inner' });
    const outer = inlineControl('sdt1', { tag: 'outer' }, [inner]);
    expect(collectSdtIds([para('p1', [outer])])).toEqual(new Set(['9']));
  });
});

describe('nextAnchorRef', () => {
  it('is "0" for an empty document — nothing to avoid colliding with', () => {
    expect(nextAnchorRef(new Set())).toBe('0');
  });

  it('is one past the highest numeric id present', () => {
    expect(nextAnchorRef(new Set(['1001', '1002', '1004']))).toBe('1005');
  });

  it('ignores non-numeric ids rather than letting them break the comparison', () => {
    expect(nextAnchorRef(new Set(['not-a-number', '5']))).toBe('6');
  });
});

describe('collectFieldBindings', () => {
  it('is empty for a document with no bound fields', () => {
    expect(collectFieldBindings([para('p1')])).toEqual([]);
  });

  it('reports a tagged, id\'d control as one binding', () => {
    const control = inlineControl('sdt1', { tag: 'contract.value', sdtId: '42' });
    expect(collectFieldBindings([para('p1', [control])])).toEqual([{ anchorRef: '42', fieldKey: 'contract.value' }]);
  });

  it('skips a tagged control that has no id yet — nothing to anchor on', () => {
    const control = inlineControl('sdt1', { tag: 'contract.value' });
    expect(collectFieldBindings([para('p1', [control])])).toEqual([]);
  });

  it('skips an id\'d control with no tag — not a field at all', () => {
    const control = inlineControl('sdt1', { sdtId: '42' });
    expect(collectFieldBindings([para('p1', [control])])).toEqual([]);
  });

  it('excludes this engine\'s own reserved tag conventions (cond./variant./case.)', () => {
    const cond = blockControl('sdt1', { tag: 'cond.eu-only', sdtId: '1' });
    const variant = blockControl('sdt2', { tag: 'variant.governing-law', sdtId: '2' });
    const caseTag = blockControl('sdt3', { tag: 'case.eu', sdtId: '3' });
    const real = blockControl('sdt4', { tag: 'contract.value', sdtId: '4' });
    expect(collectFieldBindings([cond, variant, caseTag, real])).toEqual([
      { anchorRef: '4', fieldKey: 'contract.value' },
    ]);
  });

  it('reports every binding in a document with several', () => {
    const a = inlineControl('sdt1', { tag: 'contract.value', sdtId: '1' });
    const b = blockControl('sdt2', { tag: 'governing.law', sdtId: '2' });
    const found = collectFieldBindings([para('p1', [a]), b]);
    expect(found).toHaveLength(2);
    expect(found).toContainEqual({ anchorRef: '1', fieldKey: 'contract.value' });
    expect(found).toContainEqual({ anchorRef: '2', fieldKey: 'governing.law' });
  });
});

describe('bindField', () => {
  it('binds a control with no sdtPr at all — constructs one from scratch', () => {
    const control: ContentControlInline = { kind: 'contentControlInline', id: 'sdt1', children: [] };
    const { control: bound, anchorRef } = bindField(control, 'contract.value', new Set());

    expect(anchorRef).toBe('0');
    expect(bound.sdtPr?.tag).toBe('contract.value');
    expect(bound.sdtPr?.sdtId).toBe('0');
    expect(bound.sdtPr?.children).toContainEqual({ kind: 'raw', name: 'w:tag', xml: '<w:tag w:val="contract.value"/>' });
    expect(bound.sdtPr?.children).toContainEqual({ kind: 'raw', name: 'w:id', xml: '<w:id w:val="0"/>' });
  });

  it('does not mutate the input control — returns a new one', () => {
    const control = inlineControl('sdt1');
    bindField(control, 'contract.value', new Set());
    expect(control.sdtPr?.tag).toBeUndefined();
  });

  it('avoids colliding with ids already in the document', () => {
    const control = inlineControl('sdt1');
    const { anchorRef } = bindField(control, 'contract.value', new Set(['0', '1', '2']));
    expect(anchorRef).toBe('3');
  });

  it('rebinding an already-anchored control keeps its existing anchorRef', () => {
    const control = inlineControl('sdt1', {
      sdtId: '42',
      tag: 'old.key',
      children: [{ kind: 'raw', name: 'w:id', xml: '<w:id w:val="42"/>' }, { kind: 'raw', name: 'w:tag', xml: '<w:tag w:val="old.key"/>' }],
    });
    const { control: bound, anchorRef } = bindField(control, 'new.key', new Set(['42']));

    expect(anchorRef).toBe('42');
    expect(bound.sdtPr?.sdtId).toBe('42');
    expect(bound.sdtPr?.tag).toBe('new.key');
  });

  it('rebinding replaces the existing w:tag child rather than appending a second one', () => {
    const control = inlineControl('sdt1', {
      sdtId: '42',
      tag: 'old.key',
      children: [{ kind: 'raw', name: 'w:id', xml: '<w:id w:val="42"/>' }, { kind: 'raw', name: 'w:tag', xml: '<w:tag w:val="old.key"/>' }],
    });
    const { control: bound } = bindField(control, 'new.key', new Set(['42']));

    const tagChildren = bound.sdtPr?.children.filter((c) => c.name === 'w:tag') ?? [];
    expect(tagChildren).toHaveLength(1);
    expect(tagChildren[0]?.xml).toBe('<w:tag w:val="new.key"/>');
    const idChildren = bound.sdtPr?.children.filter((c) => c.name === 'w:id') ?? [];
    expect(idChildren).toHaveLength(1);
    expect(idChildren[0]?.xml).toBe('<w:id w:val="42"/>');
  });

  it('preserves other sdtPr children untouched — alias, lock, unrelated raw nodes', () => {
    const control = inlineControl('sdt1', {
      alias: 'A friendly name',
      lock: 'sdtLocked',
      children: [{ kind: 'raw', name: 'w:alias', xml: '<w:alias w:val="A friendly name"/>' }],
    });
    const { control: bound } = bindField(control, 'contract.value', new Set());

    expect(bound.sdtPr?.alias).toBe('A friendly name');
    expect(bound.sdtPr?.lock).toBe('sdtLocked');
    expect(bound.sdtPr?.children).toContainEqual({ kind: 'raw', name: 'w:alias', xml: '<w:alias w:val="A friendly name"/>' });
  });

  it('escapes XML-significant characters in the field key', () => {
    const control = inlineControl('sdt1');
    const { control: bound } = bindField(control, 'weird<&>"key', new Set());
    const tagChild = bound.sdtPr?.children.find((c) => c.name === 'w:tag');
    expect(tagChild?.xml).toBe('<w:tag w:val="weird&lt;&amp;&gt;&quot;key"/>');
  });

  it('works on a block-level control the same way', () => {
    const control: ContentControlBlock = { kind: 'contentControlBlock', id: 'sdt1', children: [] };
    const { control: bound, anchorRef } = bindField(control, 'clause.governing-law', new Set());
    expect(bound.sdtPr?.tag).toBe('clause.governing-law');
    expect(anchorRef).toBe('0');
  });

  // Every real Word-saved fixture in corpus/sdt/ uses alias, tag, id, then
  // whatever type-choice element the control carries (dataBinding,
  // w14:checkbox, w:dropDownList, ...) always last — verified directly
  // against those fixtures' raw XML, not assumed. `upsertRawChild` has to
  // insert a new tag/id *before* an already-present dataBinding/lock, not
  // after, or the emitted order deviates from anything real Word has
  // actually been observed to produce.
  describe('element order — matches real Word-saved fixtures, not just append', () => {
    it('inserts w:tag/w:id before an existing w:dataBinding, not after', () => {
      const control = inlineControl('sdt1', {
        children: [{ kind: 'raw', name: 'w:dataBinding', xml: '<w:dataBinding w:xpath="/x" w:storeItemID="{1}"/>' }],
      });
      const { control: bound } = bindField(control, 'contract.value', new Set());

      const order = bound.sdtPr?.children.map((c) => c.name);
      expect(order).toEqual(['w:tag', 'w:id', 'w:dataBinding']);
    });

    it('inserts w:tag/w:id before an existing w:lock, not after', () => {
      const control = inlineControl('sdt1', {
        children: [{ kind: 'raw', name: 'w:lock', xml: '<w:lock w:val="sdtLocked"/>' }],
      });
      const { control: bound } = bindField(control, 'contract.value', new Set());

      const order = bound.sdtPr?.children.map((c) => c.name);
      expect(order).toEqual(['w:tag', 'w:id', 'w:lock']);
    });

    it('keeps w:alias before w:tag/w:id, matching every real fixture', () => {
      const control = inlineControl('sdt1', {
        children: [{ kind: 'raw', name: 'w:alias', xml: '<w:alias w:val="A friendly name"/>' }],
      });
      const { control: bound } = bindField(control, 'contract.value', new Set());

      const order = bound.sdtPr?.children.map((c) => c.name);
      expect(order).toEqual(['w:alias', 'w:tag', 'w:id']);
    });

    it('produces alias, tag, id, dataBinding for a control with both — the exact order sdt-binding.docx uses', () => {
      const control = inlineControl('sdt1', {
        children: [
          { kind: 'raw', name: 'w:alias', xml: '<w:alias w:val="Governing law"/>' },
          { kind: 'raw', name: 'w:dataBinding', xml: '<w:dataBinding w:xpath="/x" w:storeItemID="{1}"/>' },
        ],
      });
      const { control: bound } = bindField(control, 'governing.law', new Set());

      const order = bound.sdtPr?.children.map((c) => c.name);
      expect(order).toEqual(['w:alias', 'w:tag', 'w:id', 'w:dataBinding']);
    });

    it('places an unrecognized/unranked element last, same as every fixture\'s type-choice element', () => {
      const control = inlineControl('sdt1', {
        children: [{ kind: 'raw', name: 'w14:checkbox', xml: '<w14:checkbox/>' }],
      });
      const { control: bound } = bindField(control, 'contract.value', new Set());

      const order = bound.sdtPr?.children.map((c) => c.name);
      expect(order).toEqual(['w:tag', 'w:id', 'w14:checkbox']);
    });

    it('rebinding (both already present) does not reorder anything — replace in place, not remove-and-reinsert', () => {
      const control = inlineControl('sdt1', {
        sdtId: '42',
        tag: 'old.key',
        children: [
          { kind: 'raw', name: 'w:alias', xml: '<w:alias w:val="A"/>' },
          { kind: 'raw', name: 'w:tag', xml: '<w:tag w:val="old.key"/>' },
          { kind: 'raw', name: 'w:id', xml: '<w:id w:val="42"/>' },
          { kind: 'raw', name: 'w:dataBinding', xml: '<w:dataBinding w:xpath="/x" w:storeItemID="{1}"/>' },
        ],
      });
      const { control: bound } = bindField(control, 'new.key', new Set(['42']));

      const order = bound.sdtPr?.children.map((c) => c.name);
      expect(order).toEqual(['w:alias', 'w:tag', 'w:id', 'w:dataBinding']);
    });
  });
});
