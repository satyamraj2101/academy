import { describe, expect, it } from 'vitest';
import { importDiagram, resolveDiagrams } from './diagrams.js';
import { textToBytes, type OpcPackage } from '../package/opc.js';

/** A minimal in-memory `OpcPackage` — no zip involved, `resolveDiagrams` only reads `parts`/`order`. */
function fakePackage(parts: Record<string, string>): OpcPackage {
  const map = new Map<string, { path: string; bytes: Uint8Array; order: number }>();
  const order: string[] = [];
  let i = 0;
  for (const [path, text] of Object.entries(parts)) {
    map.set(path, { path, bytes: textToBytes(text), order: i });
    order.push(path);
    i++;
  }
  return { parts: map, order, sourceBytes: new Uint8Array() };
}

const DSP_NS = 'xmlns:dsp="http://schemas.microsoft.com/office/drawing/2008/diagram"';
const A_NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';

function shapeXml(opts: {
  x?: number;
  y?: number;
  cx?: number;
  cy?: number;
  fill?: string;
  text?: string;
}): string {
  const { x = 0, y = 0, cx = 100, cy = 100, fill, text } = opts;
  const fillXml = fill === undefined ? '' : `<a:solidFill><a:srgbClr val="${fill}"/></a:solidFill>`;
  const textXml =
    text === undefined ? '' : `<dsp:txBody><a:p><a:r><a:t>${text}</a:t></a:r></a:p></dsp:txBody>`;
  return `<dsp:sp><dsp:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>${fillXml}</dsp:spPr>${textXml}</dsp:sp>`;
}

function drawingXml(shapes: string): string {
  return `<dsp:drawing ${DSP_NS} ${A_NS}><dsp:spTree>${shapes}</dsp:spTree></dsp:drawing>`;
}

describe('importDiagram', () => {
  it('reads position, size, fill, and text of a single shape', () => {
    const xml = drawingXml(
      shapeXml({ x: 100, y: 200, cx: 300, cy: 400, fill: 'FF0000', text: 'Step 1' }),
    );
    const model = importDiagram(xml);
    expect(model.shapes).toHaveLength(1);
    expect(model.shapes[0]).toEqual({
      x: 100,
      y: 200,
      cx: 300,
      cy: 400,
      fill: '#FF0000',
      text: ['Step 1'],
    });
  });

  it('reads multiple shapes in document order', () => {
    const xml = drawingXml(shapeXml({ text: 'First' }) + shapeXml({ x: 500, text: 'Second' }));
    const model = importDiagram(xml);
    expect(model.shapes.map((s) => s.text[0])).toEqual(['First', 'Second']);
  });

  it('leaves fill undefined for a scheme color rather than guessing', () => {
    const xml = drawingXml(
      '<dsp:sp><dsp:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="10" cy="10"/></a:xfrm><a:solidFill><a:schemeClr val="accent4"/></a:solidFill></dsp:spPr></dsp:sp>',
    );
    const model = importDiagram(xml);
    expect(model.shapes[0].fill).toBeUndefined();
  });

  it('returns an empty text array for a shape with no text body', () => {
    const xml = drawingXml(shapeXml({}));
    const model = importDiagram(xml);
    expect(model.shapes[0].text).toEqual([]);
  });

  it('skips a shape with no xfrm rather than guessing a position', () => {
    const xml = drawingXml('<dsp:sp><dsp:spPr/></dsp:sp>');
    const model = importDiagram(xml);
    expect(model.shapes).toEqual([]);
  });

  it('reads an empty drawing as zero shapes', () => {
    const model = importDiagram(drawingXml(''));
    expect(model.shapes).toEqual([]);
  });

  it('concatenates multiple runs within one paragraph as one text entry', () => {
    const xml = drawingXml(
      `<dsp:sp><dsp:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="10" cy="10"/></a:xfrm></dsp:spPr><dsp:txBody><a:p><a:r><a:t>Hello </a:t></a:r><a:r><a:t>World</a:t></a:r></a:p></dsp:txBody></dsp:sp>`,
    );
    const model = importDiagram(xml);
    expect(model.shapes[0].text).toEqual(['Hello World']);
  });

  it('reads separate paragraphs as separate text entries', () => {
    const xml = drawingXml(
      `<dsp:sp><dsp:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="10" cy="10"/></a:xfrm></dsp:spPr><dsp:txBody><a:p><a:r><a:t>Line 1</a:t></a:r></a:p><a:p><a:r><a:t>Line 2</a:t></a:r></a:p></dsp:txBody></dsp:sp>`,
    );
    const model = importDiagram(xml);
    expect(model.shapes[0].text).toEqual(['Line 1', 'Line 2']);
  });
});

describe('resolveDiagrams', () => {
  const RELS_NS = 'xmlns="http://schemas.openxmlformats.org/package/2006/relationships"';
  const DATA_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/diagramData';
  const DRAWING_REL = 'http://schemas.microsoft.com/office/2007/relationships/diagramDrawing';
  const DGM_NS = 'xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram"';
  const DSP_EXT_NS = 'xmlns:dsp="http://schemas.microsoft.com/office/drawing/2008/diagram"';
  const A_NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';

  function dataXml(drawingRelId: string): string {
    return `<dgm:dataModel ${DGM_NS} ${A_NS}><dgm:extLst><a:ext><dsp:dataModelExt ${DSP_EXT_NS} relId="${drawingRelId}"/></a:ext></dgm:extLst></dgm:dataModel>`;
  }

  it('resolves the two-hop data -> dataModelExt -> drawing chain', () => {
    const pkg = fakePackage({
      'word/_rels/document.xml.rels': `<Relationships ${RELS_NS}><Relationship Id="rId4" Type="${DATA_REL}" Target="diagrams/data1.xml"/><Relationship Id="rId8" Type="${DRAWING_REL}" Target="diagrams/drawing1.xml"/></Relationships>`,
      'word/diagrams/data1.xml': dataXml('rId8'),
      'word/diagrams/drawing1.xml': drawingXml(shapeXml({ text: 'Step 1' })),
    });
    const diagrams = resolveDiagrams(pkg, 'word/document.xml');
    expect(diagrams.size).toBe(1);
    expect(diagrams.get('rId4')?.shapes[0]?.text).toEqual(['Step 1']);
  });

  it('returns an empty map when there is no diagramData relationship', () => {
    const pkg = fakePackage({
      'word/_rels/document.xml.rels': `<Relationships ${RELS_NS}></Relationships>`,
    });
    expect(resolveDiagrams(pkg, 'word/document.xml').size).toBe(0);
  });

  it('skips a diagram whose data part has no dataModelExt (drawing never generated)', () => {
    const pkg = fakePackage({
      'word/_rels/document.xml.rels': `<Relationships ${RELS_NS}><Relationship Id="rId4" Type="${DATA_REL}" Target="diagrams/data1.xml"/></Relationships>`,
      'word/diagrams/data1.xml': `<dgm:dataModel ${DGM_NS}></dgm:dataModel>`,
    });
    expect(resolveDiagrams(pkg, 'word/document.xml').size).toBe(0);
  });

  it('resolves multiple diagrams independently by their own dataModelExt', () => {
    const pkg = fakePackage({
      'word/_rels/document.xml.rels': `<Relationships ${RELS_NS}><Relationship Id="rId4" Type="${DATA_REL}" Target="diagrams/data1.xml"/><Relationship Id="rId8" Type="${DRAWING_REL}" Target="diagrams/drawing1.xml"/><Relationship Id="rId9" Type="${DATA_REL}" Target="diagrams/data2.xml"/><Relationship Id="rId10" Type="${DRAWING_REL}" Target="diagrams/drawing2.xml"/></Relationships>`,
      'word/diagrams/data1.xml': dataXml('rId8'),
      'word/diagrams/drawing1.xml': drawingXml(shapeXml({ text: 'First' })),
      'word/diagrams/data2.xml': dataXml('rId10'),
      'word/diagrams/drawing2.xml': drawingXml(shapeXml({ text: 'Second' })),
    });
    const diagrams = resolveDiagrams(pkg, 'word/document.xml');
    expect(diagrams.get('rId4')?.shapes[0]?.text).toEqual(['First']);
    expect(diagrams.get('rId9')?.shapes[0]?.text).toEqual(['Second']);
  });
});
