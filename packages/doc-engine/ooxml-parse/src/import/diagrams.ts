/**
 * SmartArt (`word/diagrams/*.xml`).
 *
 * See `DrawingContent.diagramDataRelId`'s doc comment and `DiagramModel`'s for
 * why this resolves the pre-baked `dsp:drawing` fallback rather than
 * reimplementing SmartArt's real layout algorithm. Two hops from the document
 * part: `dgm:relIds/@r:dm` (already captured on the `DrawingContent` at parse
 * time) names the data part; the data part's own `dsp:dataModelExt/@relId`
 * names the drawing — but that id is scoped to the *document* part's own
 * relationships, not a `_rels` file belonging to the data part (SmartArt data
 * parts do not carry their own `_rels` in the producers seen so far).
 */

import {
  parseRelationships,
  partText,
  relsPathFor,
  resolveTarget,
  type OpcPackage,
} from '../package/opc.js';
import { attrByLocal, childElements, scanXml, type XmlElement, type XmlNode } from '../xml/scan.js';
import { parseEmu, type DiagramModel, type DiagramShape } from '@agmx/ooxml-model';

const REL_TYPE_DIAGRAM_DATA =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/diagramData';

/** Every SmartArt diagram the document part references, keyed by the `dm` relationship id. */
export function resolveDiagrams(pkg: OpcPackage, documentPart: string): Map<string, DiagramModel> {
  const out = new Map<string, DiagramModel>();
  const relsXml = partText(pkg, relsPathFor(documentPart));
  if (relsXml === undefined) return out;

  const rels = parseRelationships(relsXml);

  for (const rel of rels) {
    if (rel.type !== REL_TYPE_DIAGRAM_DATA) continue;

    const dataPath = resolveTarget(documentPart, rel.target);
    const dataXml = partText(pkg, dataPath);
    if (dataXml === undefined) continue;

    const drawingRelId = findDataModelExtRelId(dataXml);
    if (drawingRelId === undefined) continue;

    const drawingRel = rels.find((r) => r.id === drawingRelId);
    if (drawingRel === undefined) continue;

    const drawingPath = resolveTarget(documentPart, drawingRel.target);
    const drawingXml = partText(pkg, drawingPath);
    if (drawingXml === undefined) continue;

    try {
      out.set(rel.id, importDiagram(drawingXml));
    } catch {
      // Same graceful degrade as `resolveCharts`: the graphicFrame's bounding
      // box still reserves the right space either way.
    }
  }

  return out;
}

function findDataModelExtRelId(dataXml: string): string | undefined {
  const doc = scanXml(dataXml);
  let found: string | undefined;
  const walk = (el: XmlElement): void => {
    if (found !== undefined) return;
    if (el.local === 'dataModelExt') {
      found = attrByLocal(el, 'relId')?.value;
      return;
    }
    for (const c of childElements(el)) walk(c);
  };
  walk(doc.root);
  return found;
}

/** Reads a `dsp:drawing` fallback as a flat list of positioned, filled, labelled boxes. */
export function importDiagram(xml: string): DiagramModel {
  const doc = scanXml(xml);
  const shapes: DiagramShape[] = [];

  const walk = (el: XmlElement): void => {
    if (el.local === 'sp') {
      const shape = readShape(el);
      if (shape !== undefined) shapes.push(shape);
      return; // Shapes do not nest inside shapes in `dsp:spTree`.
    }
    for (const c of childElements(el)) walk(c);
  };
  walk(doc.root);

  return { shapes };
}

function readShape(sp: XmlElement): DiagramShape | undefined {
  const xfrm = findFirst(sp, 'xfrm');
  if (xfrm === undefined) return undefined;
  const off = childElements(xfrm).find((c) => c.local === 'off');
  const ext = childElements(xfrm).find((c) => c.local === 'ext');
  if (off === undefined || ext === undefined) return undefined;

  const x = parseEmu(attrByLocal(off, 'x')?.value);
  const y = parseEmu(attrByLocal(off, 'y')?.value);
  const cx = parseEmu(attrByLocal(ext, 'cx')?.value);
  const cy = parseEmu(attrByLocal(ext, 'cy')?.value);
  if (x === null || y === null || cx === null || cy === null) return undefined;

  const fill = readSolidFill(sp);
  const text = readTextParagraphs(sp);

  return {
    x: x.value,
    y: y.value,
    cx: cx.value,
    cy: cy.value,
    text,
    ...(fill === undefined ? {} : { fill }),
  };
}

/** Only a literal `a:srgbClr` resolves — see `DiagramShape.fill`'s doc comment. */
function readSolidFill(sp: XmlElement): string | undefined {
  const spPr = childElements(sp).find((c) => c.local === 'spPr');
  if (spPr === undefined) return undefined;
  const solidFill = childElements(spPr).find((c) => c.local === 'solidFill');
  if (solidFill === undefined) return undefined;
  const srgb = childElements(solidFill).find((c) => c.local === 'srgbClr');
  const hex = srgb === undefined ? undefined : attrByLocal(srgb, 'val')?.value;
  return hex === undefined ? undefined : `#${hex}`;
}

function readTextParagraphs(sp: XmlElement): string[] {
  const txBody = childElements(sp).find((c) => c.local === 'txBody');
  if (txBody === undefined) return [];

  const out: string[] = [];
  for (const p of childElements(txBody)) {
    if (p.local !== 'p') continue;
    let text = '';
    const walk = (n: XmlNode): void => {
      if (n.type === 'element' && n.local === 't') {
        text += textOf(n);
        return;
      }
      if (n.type !== 'element') return;
      for (const c of n.children) walk(c);
    };
    walk(p);
    if (text.trim() !== '') out.push(text);
  }
  return out;
}

function textOf(el: XmlElement): string {
  let out = '';
  for (const c of el.children) if (c.type === 'text' || c.type === 'cdata') out += c.text;
  return out;
}

/** First descendant with this local name, depth-first. */
function findFirst(el: XmlElement, local: string): XmlElement | undefined {
  for (const c of childElements(el)) {
    if (c.local === local) return c;
    const found = findFirst(c, local);
    if (found !== undefined) return found;
  }
  return undefined;
}
