/**
 * Charts (`word/charts/chartN.xml`).
 *
 * Resolved separately from body parsing because doing so needs the package's
 * relationships, which `body.ts`'s pure XML-string parsing does not have —
 * see `DrawingContent.chartRelId`'s doc comment. Mirrors `resolveMedia` in
 * `parts.ts`: scan every relationship of the right type reachable from the
 * document part, and resolve/parse each target eagerly (chart parts are a
 * few KB of cached values, not media bytes, so there is no reason to defer).
 */

import {
  parseRelationships,
  partText,
  relsPathFor,
  resolveTarget,
  type OpcPackage,
} from '../package/opc.js';
import { childElements, scanXml, type XmlElement, type XmlNode } from '../xml/scan.js';
import type { ChartModel, ChartSeries, ChartType } from '@agmx/ooxml-model';

const REL_TYPE_CHART = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart';

/** Every chart the document part references, keyed by relationship id. */
export function resolveCharts(pkg: OpcPackage, documentPart: string): Map<string, ChartModel> {
  const out = new Map<string, ChartModel>();
  const relsXml = partText(pkg, relsPathFor(documentPart));
  if (relsXml === undefined) return out;

  for (const rel of parseRelationships(relsXml)) {
    if (rel.type !== REL_TYPE_CHART) continue;
    const path = resolveTarget(documentPart, rel.target);
    const xml = partText(pkg, path);
    if (xml === undefined) continue;
    try {
      out.set(rel.id, importChart(xml));
    } catch {
      // A chart we cannot parse still leaves the drawing's bounding box in
      // place (see `ChartView`) — it just shows nothing inside it, same as
      // every chart did before this feature existed.
    }
  }

  return out;
}

/** local name -> chart type, for the plot area's chart-kind child. */
const CHART_KIND: Readonly<Record<string, ChartType>> = {
  barChart: 'bar',
  bar3DChart: 'bar',
  lineChart: 'line',
  line3DChart: 'line',
  pieChart: 'pie',
  pie3DChart: 'pie',
};

/**
 * Reads a `c:chartSpace` for the three common chart types, from the values
 * Word cached in `c:numCache`/`c:strCache` — never the backing spreadsheet.
 * A chart type outside the three (scatter, area, combo, ...) reads as
 * `'unsupported'` with an empty series list, the same graceful shape a chart
 * we failed to parse at all gets from `resolveCharts`.
 */
export function importChart(xml: string): ChartModel {
  const doc = scanXml(xml);
  const plotArea = findFirst(doc.root, 'plotArea');
  const title = readTitle(doc.root);
  if (plotArea === undefined) {
    return { chartType: 'unsupported', series: [], ...(title === undefined ? {} : { title }) };
  }

  const kindEl = childElements(plotArea).find((c) => c.local in CHART_KIND);
  if (kindEl === undefined) {
    return { chartType: 'unsupported', series: [], ...(title === undefined ? {} : { title }) };
  }

  const chartType = CHART_KIND[kindEl.local] ?? 'unsupported';
  const series = childElements(kindEl)
    .filter((c) => c.local === 'ser')
    .map(readSeries);

  return { chartType, series, ...(title === undefined ? {} : { title }) };
}

function readSeries(ser: XmlElement): ChartSeries {
  const tx = findFirst(ser, 'tx');
  const name = tx === undefined ? undefined : readCache(tx).strings[0];

  const cat = findFirst(ser, 'cat');
  const categories = cat === undefined ? [] : readCache(cat).strings;

  const valEl = findFirst(ser, 'val');
  const values = valEl === undefined ? [] : readCache(valEl).numbers;

  return { categories, values, ...(name === undefined ? {} : { name }) };
}

/** Reads whichever of `c:strCache`/`c:numCache` is nested under a ref element. */
function readCache(el: XmlElement): { strings: string[]; numbers: number[] } {
  const source = findFirst(el, 'strCache') ?? findFirst(el, 'numCache');
  const strings: string[] = [];
  const numbers: number[] = [];
  if (source !== undefined) {
    for (const pt of childElements(source)) {
      if (pt.local !== 'pt') continue;
      const v = childElements(pt).find((c) => c.local === 'v');
      if (v === undefined) continue;
      const text = textOf(v);
      strings.push(text);
      const n = Number(text);
      if (Number.isFinite(n)) numbers.push(n);
    }
  }
  return { strings, numbers };
}

function readTitle(chartSpace: XmlElement): string | undefined {
  const title = findFirst(chartSpace, 'title');
  if (title === undefined) return undefined;

  let text = '';
  const walk = (n: XmlNode): void => {
    if (n.type === 'element' && n.local === 't') {
      text += textOf(n);
      return;
    }
    if (n.type !== 'element') return;
    for (const c of n.children) walk(c);
  };
  walk(title);

  const trimmed = text.trim();
  return trimmed === '' ? undefined : trimmed;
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
