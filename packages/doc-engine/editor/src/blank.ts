/**
 * A minimal, real, valid `.docx` — the seed for a template that has never
 * existed as a file before.
 *
 * Every other entry point into this engine (`loadDocx`, `saveDocx`,
 * `generateDocument`'s `serialize` callback) starts from bytes that already
 * came from somewhere: a real upload, or an edit to a document already
 * loaded. Creating a brand-new template in a host UI has no such source —
 * until now that gap was routed around by keeping a second, non-engine
 * editor (rich-text HTML, no `.docx` at all) for exactly this one moment.
 * This closes it: a host can call `createBlankDocx()`, upload the result the
 * same way it uploads any other `.docx`, and open it in `AgmxEditor`
 * immediately, with no separate "new document" code path anywhere in the
 * pipeline. `loadDocx(fileName, createBlankDocx())` round-trips cleanly.
 *
 * Deliberately hand-authored XML, not built through `@agmx/ooxml-serialize`
 * — there is no AST to serialize yet, this *produces* the first one. Every
 * part a real Word-authored `.docx` carries is included (not just the parts
 * this engine's own readers tolerate being absent) specifically so the
 * output is unremarkable to Word itself if a user downloads and opens it
 * there, not just to this engine.
 */

import { textToBytes, writeOpcPackage, type WritePart } from '@agmx/ooxml-parse';

const CONTENT_TYPES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
<Override PartName="/word/fontTable.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.fontTable+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`;

const ROOT_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`;

const DOCUMENT_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/fontTable" Target="fontTable.xml"/>
</Relationships>`;

// US Letter, 1" margins — the same defaults `@agmx/layout` falls back to
// when a document's own `w:sectPr` is absent, so a document that never gets
// its page geometry touched still measures consistently with one that does.
const DOCUMENT_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<w:body>
<w:p/>
<w:sectPr>
<w:pgSz w:w="12240" w:h="15840"/>
<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>
</w:sectPr>
</w:body>
</w:document>`;

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults>
<w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault>
<w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault>
</w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal">
<w:name w:val="Normal"/>
<w:qFormat/>
</w:style>
</w:styles>`;

const SETTINGS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>`;

const FONT_TABLE_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:fonts xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>`;

const APP_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>SpotCLM Academy</Application></Properties>`;

/** `&`, `<`, `>` are the three characters `dc:title`'s text content cannot carry unescaped. */
function escapeXmlText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function coreXml(title: string): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<dc:title>${escapeXmlText(title)}</dc:title>
</cp:coreProperties>`;
}

/**
 * A blank `.docx`: one empty paragraph, US Letter, 1" margins, Word's own
 * default font metrics. `title` becomes `docProps/core.xml`'s `dc:title` —
 * cosmetic (Word shows it in File > Info), not read by this engine anywhere.
 */
export function createBlankDocx(title = 'Untitled Document'): Uint8Array {
  const parts: WritePart[] = [
    { path: '[Content_Types].xml', bytes: textToBytes(CONTENT_TYPES_XML) },
    { path: '_rels/.rels', bytes: textToBytes(ROOT_RELS_XML) },
    { path: 'word/document.xml', bytes: textToBytes(DOCUMENT_XML) },
    { path: 'word/_rels/document.xml.rels', bytes: textToBytes(DOCUMENT_RELS_XML) },
    { path: 'word/styles.xml', bytes: textToBytes(STYLES_XML) },
    { path: 'word/settings.xml', bytes: textToBytes(SETTINGS_XML) },
    { path: 'word/fontTable.xml', bytes: textToBytes(FONT_TABLE_XML) },
    { path: 'docProps/core.xml', bytes: textToBytes(coreXml(title)) },
    { path: 'docProps/app.xml', bytes: textToBytes(APP_XML) },
  ];
  return writeOpcPackage(parts, parts.map((p) => p.path));
}
