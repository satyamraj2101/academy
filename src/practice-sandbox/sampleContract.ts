// A short practice contract with made-up parties, built in the browser so the
// sandbox has something to open without a file upload. It reuses the engine's
// blank document (styles, settings, page size) and swaps in the body, so the
// package stays as Word would expect. Real exercise contracts come later with
// ISS-192; this one only proves the editor opens, edits and saves a contract.
import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate';
import { createBlankDocx } from '@agmx/editor';

const PARAGRAPHS: ReadonlyArray<{ readonly text: string; readonly heading?: boolean }> = [
  { text: 'Mutual Non-Disclosure Agreement', heading: true },
  { text: 'This Agreement is made on 1 January 2027 between Acme Example Supplies Pvt Ltd ("Supplier") and Sample Buyer Ltd ("Customer").' },
  { text: '1. Purpose', heading: true },
  { text: 'The parties wish to share confidential information to evaluate a possible supply arrangement.' },
  { text: '2. Confidential Information', heading: true },
  { text: 'Confidential Information means any business, technical or financial information disclosed by one party to the other, whether in writing or orally.' },
  { text: '3. Term', heading: true },
  { text: 'This Agreement starts on the date above and continues for two (2) years. The duty of confidentiality survives for three (3) years after it ends.' },
  { text: '4. Governing Law', heading: true },
  { text: 'This Agreement is governed by the laws of India, and the courts of Hyderabad have exclusive jurisdiction.' },
];

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function paragraphXml(p: { readonly text: string; readonly heading?: boolean }): string {
  const runProps = p.heading ? '<w:rPr><w:b/></w:rPr>' : '';
  return `<w:p><w:r>${runProps}<w:t xml:space="preserve">${escapeXml(p.text)}</w:t></w:r></w:p>`;
}

export const SAMPLE_CONTRACT_FILE_NAME = 'practice-nda.docx';

export function createSampleContractDocx(): Uint8Array {
  const files = unzipSync(createBlankDocx('Practice NDA'));
  const documentXml = strFromU8(files['word/document.xml']!);
  const body = PARAGRAPHS.map(paragraphXml).join('');
  files['word/document.xml'] = strToU8(documentXml.replace('<w:body>\n<w:p/>', `<w:body>\n${body}`));
  return zipSync(files);
}
