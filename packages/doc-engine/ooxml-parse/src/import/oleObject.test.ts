import { describe, expect, it } from 'vitest';
import { scanXml } from '../xml/scan.js';
import { createContext, importBody } from './body.js';
import type { OleObjectContent, Paragraph, Run } from '@agmx/ooxml-model';

const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const V_NS = 'xmlns:v="urn:schemas-microsoft-com:vml"';
const O_NS = 'xmlns:o="urn:schemas-microsoft-com:office:office"';
const R_NS = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

function bodyWithObject(objectXml: string): OleObjectContent {
  const xml = `<w:body ${W_NS} ${V_NS} ${O_NS} ${R_NS}><w:p><w:r>${objectXml}</w:r></w:p></w:body>`;
  const doc = scanXml(xml);
  const ctx = createContext(doc);
  const body = importBody(ctx, doc.root);
  const p = body.children[0] as Paragraph;
  const r = p.children[0] as Run;
  const content = r.children[0];
  if (content.kind !== 'oleObject') throw new Error(`expected oleObject, got ${content.kind}`);
  return content;
}

describe('importOleObject', () => {
  it('reads size from w:dxaOrig/w:dyaOrig', () => {
    const object = bodyWithObject(
      '<w:object w:dxaOrig="1543" w:dyaOrig="998"><v:shape/></w:object>',
    );
    expect(object.width).toBe(1543);
    expect(object.height).toBe(998);
  });

  it('reads the ProgID from the nested o:OLEObject', () => {
    const object = bodyWithObject(
      '<w:object><v:shape/><o:OLEObject Type="Embed" ProgID="Excel.Sheet.12" r:id="rId5"/></w:object>',
    );
    expect(object.progId).toBe('Excel.Sheet.12');
  });

  it('leaves progId undefined when there is no o:OLEObject', () => {
    const object = bodyWithObject('<w:object w:dxaOrig="100" w:dyaOrig="100"/>');
    expect(object.progId).toBeUndefined();
  });

  it('leaves width/height undefined when dxaOrig/dyaOrig are absent', () => {
    const object = bodyWithObject('<w:object><o:OLEObject ProgID="Excel.Sheet.12"/></w:object>');
    expect(object.width).toBeUndefined();
    expect(object.height).toBeUndefined();
  });

  it('preserves the raw subtree for round-trip export', () => {
    const object = bodyWithObject(
      '<w:object w:dxaOrig="1543" w:dyaOrig="998"><v:shape/><o:OLEObject ProgID="Excel.Sheet.12"/></w:object>',
    );
    expect(object.raw.xml).toContain('Excel.Sheet.12');
    expect(object.raw.xml).toContain('dxaOrig="1543"');
  });

  it('assigns each oleObject a distinct id', () => {
    const xml = `<w:body ${W_NS} ${V_NS} ${O_NS} ${R_NS}><w:p><w:r><w:object w:dxaOrig="1" w:dyaOrig="1"/></w:r><w:r><w:object w:dxaOrig="2" w:dyaOrig="2"/></w:r></w:p></w:body>`;
    const doc = scanXml(xml);
    const ctx = createContext(doc);
    const body = importBody(ctx, doc.root);
    const p = body.children[0] as Paragraph;
    const first = ((p.children[0] as Run).children[0] as OleObjectContent).id;
    const second = ((p.children[1] as Run).children[0] as OleObjectContent).id;
    expect(first).not.toBe(second);
  });
});
