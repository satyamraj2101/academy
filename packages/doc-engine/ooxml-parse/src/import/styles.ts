/**
 * `styles.xml` and `numbering.xml`.
 *
 * These two parts carry most of what a document actually looks like. The body
 * says "this paragraph is a Heading2 in list 7 at depth 1"; everything about
 * what that means lives here. Until they are modelled, a renderer can only show
 * direct formatting — which in a well-authored contract is almost nothing, so
 * headings render as body text and numbered clauses lose their numbers.
 *
 * Property parsing is shared with the body importer rather than duplicated: a
 * `w:pPr` inside a style is the same element as a `w:pPr` inside a paragraph,
 * and two implementations would drift.
 */

import {
  rawNode,
  type AbstractNum,
  type NumberingLevel,
  type NumberingRegistry,
  type NumInstance,
  type ParagraphProps,
  type RunProps,
  type SettingsPart,
  type Style,
  type StyleRegistry,
  type StyleType,
  parseTwips,
  type RawNode,
} from '@agmx/ooxml-model';

import {
  attrByLocal,
  childElements,
  firstChild,
  namespaceDeclarations,
  scanXml,
  sliceRaw,
  type XmlDocument,
  type XmlElement,
} from '../xml/scan.js';

import {
  createContext,
  importParagraphProps,
  importRunProps,
  importTableProps,
  importTblStylePr,
  type ImportContext,
} from './body.js';

const val = (el: XmlElement): string | undefined => attrByLocal(el, 'val')?.value;

const intVal = (el: XmlElement): number | undefined => {
  const raw = val(el);
  if (raw === undefined) return undefined;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : undefined;
};

// ---------------------------------------------------------------------------
// styles.xml
// ---------------------------------------------------------------------------

const STYLE_TYPES: ReadonlySet<string> = new Set([
  'paragraph',
  'character',
  'table',
  'numbering',
]);

export function importStyles(xml: string): StyleRegistry {
  const doc = scanXml(xml);
  const ctx = createContext(doc);

  const styles: Record<string, Style> = {};
  let docDefaults: StyleRegistry['docDefaults'] = {};
  let latentStyles: StyleRegistry['latentStyles'];

  for (const el of childElements(doc.root)) {
    switch (el.local) {
      case 'docDefaults':
        docDefaults = importDocDefaults(ctx, el);
        break;
      case 'latentStyles':
        // Hundreds of entries describing styles that do not exist yet. Nothing
        // to model; preserved whole so export keeps them.
        latentStyles = rawNode(el.name, sliceRaw(doc, el));
        break;
      case 'style': {
        const style = importStyle(ctx, el);
        if (style !== null) styles[style.styleId] = style;
        break;
      }
      default:
        break;
    }
  }

  return {
    docDefaults,
    styles,
    namespaces: { bindings: namespaceDeclarations(doc.root) },
    ...(latentStyles === undefined ? {} : { latentStyles }),
  };
}

function importDocDefaults(ctx: ImportContext, el: XmlElement): StyleRegistry['docDefaults'] {
  let pPr: ParagraphProps | undefined;
  let rPr: RunProps | undefined;

  for (const child of childElements(el)) {
    // The nesting is `w:pPrDefault/w:pPr`, not `w:pPr` directly.
    if (child.local === 'pPrDefault') {
      const inner = childElements(child).find((c) => c.local === 'pPr');
      if (inner !== undefined) pPr = importParagraphProps(ctx, inner);
    } else if (child.local === 'rPrDefault') {
      const inner = childElements(child).find((c) => c.local === 'rPr');
      if (inner !== undefined) rPr = importRunProps(ctx, inner);
    }
  }

  return {
    ...(pPr === undefined ? {} : { pPr }),
    ...(rPr === undefined ? {} : { rPr }),
  };
}

function importStyle(ctx: ImportContext, el: XmlElement): Style | null {
  const styleId = attrByLocal(el, 'styleId')?.value;
  if (styleId === undefined) return null;

  const typeAttr = attrByLocal(el, 'type')?.value;
  const type: StyleType = STYLE_TYPES.has(typeAttr ?? '')
    ? (typeAttr as StyleType)
    : 'paragraph';

  let name: string | undefined;
  let basedOn: string | undefined;
  let next: string | undefined;
  let link: string | undefined;
  let pPr: ParagraphProps | undefined;
  let rPr: RunProps | undefined;
  let tblPr: ReturnType<typeof importTableProps> | undefined;
  const tblStylePr: NonNullable<ReturnType<typeof importTblStylePr>>[] = [];

  for (const child of childElements(el)) {
    switch (child.local) {
      case 'name':
        name = val(child);
        break;
      case 'basedOn':
        basedOn = val(child);
        break;
      case 'next':
        next = val(child);
        break;
      case 'link':
        link = val(child);
        break;
      case 'pPr':
        pPr = importParagraphProps(ctx, child);
        break;
      case 'rPr':
        rPr = importRunProps(ctx, child);
        break;
      case 'tblPr':
        tblPr = importTableProps(ctx, child);
        break;
      case 'tblStylePr': {
        const overlay = importTblStylePr(ctx, child);
        if (overlay !== null) tblStylePr.push(overlay);
        break;
      }
      default:
        break;
    }
  }

  return {
    styleId,
    type,
    ...(name === undefined ? {} : { name }),
    ...(basedOn === undefined ? {} : { basedOn }),
    ...(next === undefined ? {} : { next }),
    ...(link === undefined ? {} : { link }),
    ...(attrByLocal(el, 'default')?.value === '1' ? { isDefault: true } : {}),
    ...(pPr === undefined ? {} : { pPr }),
    ...(rPr === undefined ? {} : { rPr }),
    ...(tblPr === undefined ? {} : { tblPr }),
    ...(tblStylePr.length === 0 ? {} : { tblStylePr }),
  };
}

// ---------------------------------------------------------------------------
// numbering.xml
// ---------------------------------------------------------------------------

export function importNumbering(xml: string): NumberingRegistry {
  const doc = scanXml(xml);
  const ctx = createContext(doc);

  const abstractNums: Record<string, AbstractNum> = {};
  const nums: Record<string, NumInstance> = {};
  const abstractNumOrder: string[] = [];
  const numOrder: string[] = [];
  const rawProps: RawNode[] = [];

  for (const el of childElements(doc.root)) {
    if (el.local === 'abstractNum') {
      const abstract = importAbstractNum(ctx, el);
      if (abstract !== null) {
        abstractNums[abstract.abstractNumId] = abstract;
        abstractNumOrder.push(abstract.abstractNumId);
      }
    } else if (el.local === 'num') {
      const instance = importNumInstance(ctx, el);
      if (instance !== null) {
        nums[instance.numId] = instance;
        numOrder.push(instance.numId);
      }
    } else {
      rawProps.push(rawNode(el.name, sliceRaw(doc, el)));
    }
  }

  return {
    ...(abstractNumOrder.length > 0 ? { abstractNumOrder } : {}),
    ...(numOrder.length > 0 ? { numOrder } : {}),
    abstractNums,
    nums,
    namespaces: { bindings: namespaceDeclarations(doc.root) },
    ...(rawProps.length > 0 ? { rawProps } : {}),
    source: xml,
  };
}

function importAbstractNum(ctx: ImportContext, el: XmlElement): AbstractNum | null {
  const abstractNumId = attrByLocal(el, 'abstractNumId')?.value;
  if (abstractNumId === undefined) return null;

  const xattrs: Record<string, string> = {};
  for (const a of el.attrs) {
    if (a.name !== 'w:abstractNumId' && a.name !== 'abstractNumId') xattrs[a.name] = a.value;
  }

  const levels: Record<number, NumberingLevel> = {};
  let multiLevelType: string | undefined;
  let numStyleLink: string | undefined;
  let styleLink: string | undefined;
  const rawProps: RawNode[] = [];

  for (const child of childElements(el)) {
    switch (child.local) {
      case 'multiLevelType':
        multiLevelType = val(child);
        break;
      case 'numStyleLink':
        numStyleLink = val(child);
        break;
      case 'styleLink':
        styleLink = val(child);
        break;
      case 'lvl': {
        const level = importLevel(ctx, child);
        if (level !== null) levels[level.level] = level;
        break;
      }
      default:
        rawProps.push(rawNode(child.name, sliceRaw(ctx.doc, child)));
        break;
    }
  }

  return {
    abstractNumId,
    levels,
    ...(multiLevelType === undefined ? {} : { multiLevelType }),
    ...(numStyleLink === undefined ? {} : { numStyleLink }),
    ...(styleLink === undefined ? {} : { styleLink }),
    ...(Object.keys(xattrs).length > 0 ? { xattrs } : {}),
    ...(rawProps.length > 0 ? { rawProps } : {}),
    src: el.span as [number, number],
  };
}

function importLevel(ctx: ImportContext, el: XmlElement): NumberingLevel | null {
  const ilvl = attrByLocal(el, 'ilvl')?.value;
  const level = ilvl === undefined ? 0 : Number.parseInt(ilvl, 10);
  if (!Number.isFinite(level)) return null;

  const xattrs: Record<string, string> = {};
  for (const a of el.attrs) {
    if (a.name !== 'w:ilvl' && a.name !== 'ilvl') xattrs[a.name] = a.value;
  }

  let start: number | undefined;
  let numFmt: string | undefined;
  let lvlText: string | undefined;
  let restart: number | undefined;
  let isLegal: boolean | undefined;
  let suffix: NumberingLevel['suffix'];
  let justification: NumberingLevel['justification'];
  let pPr: ParagraphProps | undefined;
  let rPr: RunProps | undefined;
  const rawProps: RawNode[] = [];

  for (const child of childElements(el)) {
    switch (child.local) {
      case 'start':
        start = intVal(child);
        break;
      case 'numFmt':
        numFmt = val(child);
        break;
      case 'lvlText':
        lvlText = val(child);
        break;
      case 'lvlRestart':
        restart = intVal(child);
        break;
      case 'isLgl':
        isLegal = true;
        break;
      case 'suff': {
        const s = val(child);
        if (s === 'tab' || s === 'space' || s === 'nothing') suffix = s;
        break;
      }
      case 'lvlJc':
        justification = val(child) as NumberingLevel['justification'];
        break;
      case 'pPr':
        pPr = importParagraphProps(ctx, child);
        break;
      case 'rPr':
        rPr = importRunProps(ctx, child);
        break;
      default:
        rawProps.push(rawNode(child.name, sliceRaw(ctx.doc, child)));
        break;
    }
  }

  return {
    level,
    ...(start === undefined ? {} : { start }),
    ...(numFmt === undefined ? {} : { numFmt }),
    ...(lvlText === undefined ? {} : { lvlText }),
    ...(restart === undefined ? {} : { restart }),
    ...(isLegal === undefined ? {} : { isLegal }),
    ...(suffix === undefined ? {} : { suffix }),
    ...(justification === undefined ? {} : { justification }),
    ...(pPr === undefined ? {} : { pPr }),
    ...(rPr === undefined ? {} : { rPr }),
    ...(Object.keys(xattrs).length > 0 ? { xattrs } : {}),
    ...(rawProps.length > 0 ? { rawProps } : {}),
    src: el.span as [number, number],
  };
}

function importNumInstance(ctx: ImportContext, el: XmlElement): NumInstance | null {
  const numId = attrByLocal(el, 'numId')?.value;
  if (numId === undefined) return null;

  const abstractRef = firstChild(el, `${el.prefix}:abstractNumId`);
  const abstractNumId = abstractRef === undefined ? undefined : val(abstractRef);
  if (abstractNumId === undefined) return null;

  const xattrs: Record<string, string> = {};
  for (const a of el.attrs) {
    if (a.name !== 'w:numId' && a.name !== 'numId') xattrs[a.name] = a.value;
  }

  const levelOverrides: Record<number, NumberingLevel> = {};
  const startOverrides: Record<number, number> = {};
  const rawProps: RawNode[] = [];

  for (const child of childElements(el)) {
    if (child.local !== 'lvlOverride') continue;

    const ilvl = attrByLocal(child, 'ilvl')?.value;
    const level = ilvl === undefined ? 0 : Number.parseInt(ilvl, 10);
    if (!Number.isFinite(level)) continue;

    for (const inner of childElements(child)) {
      if (inner.local === 'startOverride') {
        const n = intVal(inner);
        if (n !== undefined) startOverrides[level] = n;
      } else if (inner.local === 'lvl') {
        const parsed = importLevel(ctx, inner);
        if (parsed !== null) levelOverrides[level] = parsed;
      } else {
        rawProps.push(rawNode(inner.name, sliceRaw(ctx.doc, inner)));
      }
    }
  }

  return {
    numId,
    abstractNumId,
    levelOverrides,
    startOverrides,
    ...(Object.keys(xattrs).length > 0 ? { xattrs } : {}),
    ...(rawProps.length > 0 ? { rawProps } : {}),
    src: el.span as [number, number],
  };
}

// ---------------------------------------------------------------------------
// settings.xml
// ---------------------------------------------------------------------------

export function importSettings(xml: string): SettingsPart {
  const doc: XmlDocument = scanXml(xml);

  let trackChanges: boolean | undefined;
  let evenAndOddHeaders: boolean | undefined;
  let defaultTabStop: SettingsPart['defaultTabStop'];

  for (const el of childElements(doc.root)) {
    switch (el.local) {
      case 'trackChanges':
        trackChanges = val(el) !== '0' && val(el) !== 'false';
        break;
      case 'evenAndOddHeaders':
        evenAndOddHeaders = val(el) !== '0' && val(el) !== 'false';
        break;
      case 'defaultTabStop': {
        const parsed = parseTwips(val(el));
        if (parsed !== null) defaultTabStop = parsed;
        break;
      }
      default:
        break;
    }
  }

  return {
    namespaces: { bindings: namespaceDeclarations(doc.root) },
    ...(trackChanges === undefined ? {} : { trackChanges }),
    ...(evenAndOddHeaders === undefined ? {} : { evenAndOddHeaders }),
    ...(defaultTabStop === undefined ? {} : { defaultTabStop }),
  };
}
