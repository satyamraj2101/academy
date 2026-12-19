import { describe, expect, it } from 'vitest';
import type {
  BlockNode,
  ContentControlBlock,
  ContentControlInline,
  FieldCatalog,
  Paragraph,
  SdtProperties,
} from '@agmx/ooxml-model';
import { generateDocument } from './generate.js';
import type { HostContext } from './types.js';

let seq = 0;
const id = (p: string): string => `${p}${++seq}`;

const sdtProps = (overrides: Partial<SdtProperties> = {}): SdtProperties => ({ children: [], ...overrides });
const run = (s: string) => ({ kind: 'run' as const, id: id('r'), children: [{ kind: 'text' as const, id: id('t'), text: s }] });
const para = (...inline: unknown[]): Paragraph => ({ kind: 'paragraph', id: id('p'), children: inline as never });

const field = (tag: string): ContentControlInline => ({
  kind: 'contentControlInline',
  id: id('sdt'),
  children: [run(`UNRESOLVED-${tag}`)],
  sdtPr: sdtProps({ tag }),
});

const condRegion = (tag: string, children: readonly BlockNode[]): ContentControlBlock => ({
  kind: 'contentControlBlock',
  id: id('sdt'),
  children,
  sdtPr: sdtProps({ tag }),
});

const catalog: FieldCatalog = {
  fields: [{ key: 'contract.value', label: 'Contract Value', type: 'currency', source: 'clm' }],
};

const hostContext = (overrides: Partial<HostContext> = {}): HostContext => ({
  fieldCatalog: catalog,
  values: { 'contract.value': 500 },
  capabilities: { mode: 'author' },
  ...overrides,
});

// A fake, deterministic "serializer" — this package deliberately does not own
// real OPC serialization (see generate.ts), so tests exercise the injection
// point rather than a real .docx writer.
const fakeSerialize = (blocks: readonly BlockNode[]): Uint8Array =>
  new TextEncoder().encode(JSON.stringify(blocks.map((b) => b.id)));

describe('generateDocument', () => {
  it('produces a GenerationResult carrying the host-supplied values and template version', () => {
    const blocks = [para(field('contract.value'))];
    const { result } = generateDocument({
      blocks,
      hostContext: hostContext(),
      templateVersion: 'tmpl-v1',
      serialize: fakeSerialize,
    });
    expect(result.resolvedValues).toEqual({ 'contract.value': 500 });
    expect(result.templateVersion).toBe('tmpl-v1');
    expect(result.document).toBeInstanceOf(Uint8Array);
  });

  it('calls serialize with the resolved blocks, not the pre-resolution template', () => {
    const included = condRegion('cond.eu-only', [para(run('EU clause.'))]);
    const excluded = para(run('outside any condition'));
    let seen: readonly BlockNode[] | undefined;
    generateDocument({
      blocks: [included, excluded],
      hostContext: hostContext({ conditions: { 'cond.eu-only': 'contract.value > 0' } }),
      templateVersion: 'v1',
      serialize: (blocks) => {
        seen = blocks;
        return new Uint8Array();
      },
    });
    // The condition holds (500 > 0), so its wrapper is gone and its child
    // survives in the resolved tree passed to serialize.
    expect(seen).toBeDefined();
    expect(JSON.stringify(seen)).toContain('EU clause.');
  });

  it('surfaces resolution issues without throwing (total, per CONVENTIONS.md)', () => {
    const blocks = [condRegion('cond.missing', [para(run('x'))])];
    const { resolution } = generateDocument({
      blocks,
      hostContext: hostContext(), // no `conditions` supplied at all
      templateVersion: 'v1',
      serialize: fakeSerialize,
    });
    expect(resolution.issues).toContainEqual(expect.objectContaining({ kind: 'condition-missing' }));
  });

  it('manifestVersion is identical across two calls with the same template and catalog', () => {
    const blocks = [para(field('contract.value'))];
    const a = generateDocument({ blocks, hostContext: hostContext(), templateVersion: 'v1', serialize: fakeSerialize });
    const b = generateDocument({ blocks, hostContext: hostContext(), templateVersion: 'v1', serialize: fakeSerialize });
    expect(a.result.manifestVersion).toBe(b.result.manifestVersion);
  });

  it('manifestVersion changes when the field catalog changes', () => {
    const blocks = [para(field('contract.value'))];
    const a = generateDocument({ blocks, hostContext: hostContext(), templateVersion: 'v1', serialize: fakeSerialize });
    const differentCatalog: FieldCatalog = {
      fields: [{ key: 'contract.value', label: 'Renamed Label', type: 'currency', source: 'clm' }],
    };
    const b = generateDocument({
      blocks,
      hostContext: hostContext({ fieldCatalog: differentCatalog }),
      templateVersion: 'v1',
      serialize: fakeSerialize,
    });
    expect(a.result.manifestVersion).not.toBe(b.result.manifestVersion);
  });

  it('manifestVersion is independent of values, since values are not part of the manifest', () => {
    const blocks = [para(field('contract.value'))];
    const a = generateDocument({ blocks, hostContext: hostContext({ values: { 'contract.value': 1 } }), templateVersion: 'v1', serialize: fakeSerialize });
    const b = generateDocument({ blocks, hostContext: hostContext({ values: { 'contract.value': 999 } }), templateVersion: 'v1', serialize: fakeSerialize });
    expect(a.result.manifestVersion).toBe(b.result.manifestVersion);
  });
});
