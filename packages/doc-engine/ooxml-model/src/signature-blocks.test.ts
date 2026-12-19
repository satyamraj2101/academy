import { describe, expect, it } from 'vitest';
import type { BlockNode, ContentControlBlock, Paragraph, SdtProperties } from './ast.js';
import { classifySignatureBlock, collectSignatureBlocks } from './signature-blocks.js';

const sdtProps = (overrides: Partial<SdtProperties> = {}): SdtProperties => ({
  children: [],
  ...overrides,
});

const para = (id: string, text = ''): Paragraph => ({
  kind: 'paragraph',
  id,
  children: text === '' ? [] : [{ kind: 'run', id: `${id}r`, children: [{ kind: 'text', id: `${id}t`, text }] }],
});

const block = (
  id: string,
  tag: string | undefined,
  children: readonly BlockNode[],
  sdtOverrides: Partial<SdtProperties> = {},
): ContentControlBlock => ({
  kind: 'contentControlBlock',
  id,
  children,
  sdtPr: sdtProps({ ...(tag === undefined ? {} : { tag }), ...sdtOverrides }),
});

describe('classifySignatureBlock', () => {
  it('is undefined for a control with no tag', () => {
    expect(classifySignatureBlock(block('sdt1', undefined, []))).toBeUndefined();
  });

  it('is undefined for a block-level control whose tag is not sig.-prefixed', () => {
    expect(classifySignatureBlock(block('sdt1', 'cond.eu-only', []))).toBeUndefined();
  });

  it('classifies a sig.-tagged control, deriving a label from the role when unaliased', () => {
    const result = classifySignatureBlock(block('sdt1', 'sig.company', []));
    expect(result).toEqual({ tag: 'sig.company', role: 'company', label: 'company' });
  });

  it('prefers the alias as the label when present', () => {
    const result = classifySignatureBlock(block('sdt1', 'sig.counterparty', [], { alias: 'Counterparty' }));
    expect(result).toEqual({ tag: 'sig.counterparty', role: 'counterparty', label: 'Counterparty' });
  });

  it('accepts a role beyond the three conventional ones - the vocabulary is open, not a closed enum', () => {
    const result = classifySignatureBlock(block('sdt1', 'sig.notary', [], { alias: 'Notary' }));
    expect(result).toEqual({ tag: 'sig.notary', role: 'notary', label: 'Notary' });
  });
});

describe('collectSignatureBlocks', () => {
  it('finds nothing in a document with no signature blocks', () => {
    expect(collectSignatureBlocks([para('p1', 'Plain clause.')])).toEqual([]);
  });

  it('finds a signature block', () => {
    const b = block('sdt1', 'sig.company', [para('p1', 'By: ___')]);
    const found = collectSignatureBlocks([b]);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ block: b, info: { role: 'company' } });
  });

  it('finds every signature block in document order', () => {
    const company = block('sdt1', 'sig.company', [para('p1')]);
    const counterparty = block('sdt2', 'sig.counterparty', [para('p2')]);
    const found = collectSignatureBlocks([company, counterparty]);
    expect(found.map((f) => f.info.role)).toEqual(['company', 'counterparty']);
  });

  it('does not add an ordinary content control (e.g. a field) as a signature block', () => {
    const notASignature = block('sdt3', 'clause.fees', [para('p1')]);
    expect(collectSignatureBlocks([notASignature])).toEqual([]);
  });

  it('descends into table cells', () => {
    const b = block('sdt1', 'sig.witness', [para('p1')]);
    const table: BlockNode = {
      kind: 'table',
      id: 'tbl1',
      grid: [],
      rows: [
        {
          kind: 'tableRow',
          id: 'tr1',
          cells: [{ kind: 'tableCell', id: 'tc1', children: [b] }],
        },
      ],
    };
    const found = collectSignatureBlocks([table]);
    expect(found).toHaveLength(1);
    expect(found[0]?.block).toBe(b);
  });
});
