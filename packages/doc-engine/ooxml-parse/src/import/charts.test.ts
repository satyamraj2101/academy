import { describe, expect, it } from 'vitest';
import { importChart, resolveCharts } from './charts.js';
import { textToBytes, type OpcPackage } from '../package/opc.js';

/** A minimal in-memory `OpcPackage` — no zip involved, `resolveCharts` only reads `parts`/`order`. */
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

const CHART_NS = 'xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"';
const A_NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';

function barChartXml(opts: { title?: string } = {}): string {
  const titleXml =
    opts.title === undefined
      ? ''
      : `<c:title><c:tx><c:rich><a:p><a:r><a:t>${opts.title}</a:t></a:r></a:p></c:rich></c:tx></c:title>`;
  return `<c:chartSpace ${CHART_NS} ${A_NS}><c:chart>${titleXml}<c:plotArea><c:barChart><c:ser>
    <c:idx val="0"/>
    <c:tx><c:strRef><c:f>Sheet1!$B$1</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>Series 1</c:v></c:pt></c:strCache></c:strRef></c:tx>
    <c:cat><c:strRef><c:f>Sheet1!$A$2:$A$4</c:f><c:strCache><c:ptCount val="3"/><c:pt idx="0"><c:v>Cat 1</c:v></c:pt><c:pt idx="1"><c:v>Cat 2</c:v></c:pt><c:pt idx="2"><c:v>Cat 3</c:v></c:pt></c:strCache></c:strRef></c:cat>
    <c:val><c:numRef><c:f>Sheet1!$B$2:$B$4</c:f><c:numCache><c:ptCount val="3"/><c:pt idx="0"><c:v>1.5</c:v></c:pt><c:pt idx="1"><c:v>2.5</c:v></c:pt><c:pt idx="2"><c:v>3.5</c:v></c:pt></c:numCache></c:numRef></c:val>
  </c:ser></c:barChart></c:plotArea></c:chart></c:chartSpace>`;
}

describe('importChart', () => {
  it('reads a bar chart series with categories and values', () => {
    const model = importChart(barChartXml());
    expect(model.chartType).toBe('bar');
    expect(model.series).toHaveLength(1);
    expect(model.series[0]).toEqual({
      name: 'Series 1',
      categories: ['Cat 1', 'Cat 2', 'Cat 3'],
      values: [1.5, 2.5, 3.5],
    });
  });

  it('reads the chart title when present', () => {
    const model = importChart(barChartXml({ title: 'Quarterly Revenue' }));
    expect(model.title).toBe('Quarterly Revenue');
  });

  it('leaves title undefined when absent', () => {
    const model = importChart(barChartXml());
    expect(model.title).toBeUndefined();
  });

  it('reads a pie chart as chartType pie', () => {
    const xml = `<c:chartSpace ${CHART_NS} ${A_NS}><c:chart><c:plotArea><c:pieChart><c:ser>
      <c:idx val="0"/>
      <c:cat><c:strRef><c:strCache><c:pt idx="0"><c:v>A</c:v></c:pt><c:pt idx="1"><c:v>B</c:v></c:pt></c:strCache></c:strRef></c:cat>
      <c:val><c:numRef><c:numCache><c:pt idx="0"><c:v>40</c:v></c:pt><c:pt idx="1"><c:v>60</c:v></c:pt></c:numCache></c:numRef></c:val>
    </c:ser></c:pieChart></c:plotArea></c:chart></c:chartSpace>`;
    const model = importChart(xml);
    expect(model.chartType).toBe('pie');
    expect(model.series[0].categories).toEqual(['A', 'B']);
    expect(model.series[0].values).toEqual([40, 60]);
  });

  it('reads a line chart as chartType line', () => {
    const xml = `<c:chartSpace ${CHART_NS} ${A_NS}><c:chart><c:plotArea><c:lineChart><c:ser>
      <c:idx val="0"/>
      <c:val><c:numRef><c:numCache><c:pt idx="0"><c:v>10</c:v></c:pt></c:numCache></c:numRef></c:val>
    </c:ser></c:lineChart></c:plotArea></c:chart></c:chartSpace>`;
    const model = importChart(xml);
    expect(model.chartType).toBe('line');
  });

  it('reads multiple series in document order', () => {
    const xml = `<c:chartSpace ${CHART_NS} ${A_NS}><c:chart><c:plotArea><c:barChart>
      <c:ser><c:idx val="0"/><c:tx><c:strRef><c:strCache><c:pt idx="0"><c:v>S1</c:v></c:pt></c:strCache></c:strRef></c:tx><c:val><c:numRef><c:numCache><c:pt idx="0"><c:v>1</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser>
      <c:ser><c:idx val="1"/><c:tx><c:strRef><c:strCache><c:pt idx="0"><c:v>S2</c:v></c:pt></c:strCache></c:strRef></c:tx><c:val><c:numRef><c:numCache><c:pt idx="0"><c:v>2</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser>
    </c:barChart></c:plotArea></c:chart></c:chartSpace>`;
    const model = importChart(xml);
    expect(model.series.map((s) => s.name)).toEqual(['S1', 'S2']);
  });

  it('reports unsupported for a chart type outside bar/line/pie', () => {
    const xml = `<c:chartSpace ${CHART_NS} ${A_NS}><c:chart><c:plotArea><c:scatterChart><c:ser><c:idx val="0"/></c:ser></c:scatterChart></c:plotArea></c:chart></c:chartSpace>`;
    const model = importChart(xml);
    expect(model.chartType).toBe('unsupported');
    expect(model.series).toEqual([]);
  });

  it('reports unsupported when there is no plot area at all', () => {
    const model = importChart(`<c:chartSpace ${CHART_NS}><c:chart/></c:chartSpace>`);
    expect(model.chartType).toBe('unsupported');
    expect(model.series).toEqual([]);
  });
});

describe('resolveCharts', () => {
  const RELS_NS = 'xmlns="http://schemas.openxmlformats.org/package/2006/relationships"';
  const CHART_REL =
    'http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart';

  it('resolves a chart part via the document relationship id', () => {
    const pkg = fakePackage({
      'word/_rels/document.xml.rels': `<Relationships ${RELS_NS}><Relationship Id="rId4" Type="${CHART_REL}" Target="charts/chart1.xml"/></Relationships>`,
      'word/charts/chart1.xml': barChartXml({ title: 'Sales' }),
    });
    const charts = resolveCharts(pkg, 'word/document.xml');
    expect(charts.size).toBe(1);
    expect(charts.get('rId4')?.title).toBe('Sales');
    expect(charts.get('rId4')?.chartType).toBe('bar');
  });

  it('returns an empty map when the document has no chart relationships', () => {
    const pkg = fakePackage({
      'word/_rels/document.xml.rels': `<Relationships ${RELS_NS}></Relationships>`,
    });
    expect(resolveCharts(pkg, 'word/document.xml').size).toBe(0);
  });

  it('skips a chart relationship whose target part is missing', () => {
    const pkg = fakePackage({
      'word/_rels/document.xml.rels': `<Relationships ${RELS_NS}><Relationship Id="rId4" Type="${CHART_REL}" Target="charts/chart1.xml"/></Relationships>`,
    });
    expect(resolveCharts(pkg, 'word/document.xml').size).toBe(0);
  });

  it('resolves multiple charts, each keyed by its own relationship id', () => {
    const pkg = fakePackage({
      'word/_rels/document.xml.rels': `<Relationships ${RELS_NS}><Relationship Id="rId4" Type="${CHART_REL}" Target="charts/chart1.xml"/><Relationship Id="rId5" Type="${CHART_REL}" Target="charts/chart2.xml"/></Relationships>`,
      'word/charts/chart1.xml': barChartXml({ title: 'First' }),
      'word/charts/chart2.xml': barChartXml({ title: 'Second' }),
    });
    const charts = resolveCharts(pkg, 'word/document.xml');
    expect(charts.get('rId4')?.title).toBe('First');
    expect(charts.get('rId5')?.title).toBe('Second');
  });
});
