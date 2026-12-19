// @vitest-environment node
// The engine's zip and XML code compares Uint8Arrays across realms, which
// jsdom breaks, so this file runs in Node like the engine's own tests.
import { describe, expect, it } from 'vitest';
import { parseDocx, serializeDocx } from '@agmx/editor/server';
import { createSampleContractDocx } from '../practice-sandbox/sampleContract';

function textOf(node: unknown): string {
  if (node === null || typeof node !== 'object') return '';
  const n = node as { kind?: string; text?: string; children?: unknown[]; content?: unknown[] };
  if (n.kind === 'text' && typeof n.text === 'string') return n.text;
  return [...(n.children ?? []), ...(n.content ?? [])].map(textOf).join('');
}

describe('practice sandbox sample contract', () => {
  it('opens in the document engine with every paragraph intact', () => {
    const core = parseDocx(createSampleContractDocx());
    const text = core.body.children.map(textOf).join('\n');
    expect(text).toContain('Mutual Non-Disclosure Agreement');
    expect(text).toContain('Acme Example Supplies Pvt Ltd');
    expect(text).toContain('courts of Hyderabad');
    expect(core.body.children.length).toBeGreaterThanOrEqual(10);
  });

  it('saves back to a .docx the engine can open again', () => {
    const core = parseDocx(createSampleContractDocx());
    const saved = serializeDocx(core, core.body.children);
    const again = parseDocx(saved);
    expect(again.body.children.map(textOf).join('\n')).toContain('two (2) years');
  });
});
