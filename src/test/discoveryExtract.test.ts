import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { extractText, cleanSubtitles, htmlToText, decodeEntities, extOf } from '../../functions/api/admin/academy/_extract';
import { LIMITS } from '../../functions/api/admin/academy/_discovery';

const enc = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;

describe('reading attached files for the AI', () => {
  it('reads plain text and strips a byte order mark', async () => {
    const r = await extractText('notes.txt', 'text/plain', enc('﻿First line\r\n\r\n\r\n\r\nSecond line  \n'));
    expect(r).toEqual({ text: 'First line\n\nSecond line', status: 'ok' });
  });

  it('keeps the words of subtitles and drops times, numbers and the header', async () => {
    const srt = '1\n00:00:01,000 --> 00:00:03,000\nHello there.\n\n2\n00:00:03,500 --> 00:00:05,000\n<i>Welcome</i> to the course.\n';
    expect(cleanSubtitles(srt)).toBe('Hello there. Welcome to the course.');
    const vtt = 'WEBVTT\nKind: captions\n\n00:00.000 --> 00:02.000\nOne.\n';
    expect((await extractText('t.vtt', '', enc(vtt))).text).toBe('One.');
  });

  it('turns HTML into readable text without scripts', () => {
    expect(htmlToText('<style>p{}</style><h1>Title</h1><p>Fish &amp; chips</p><script>x()</script><ul><li>One</li><li>Two</li></ul>')).toBe('Title\nFish & chips\nOne\nTwo');
  });

  it('reads a Word file paragraph by paragraph', async () => {
    const zip = new JSZip();
    zip.file('word/document.xml', '<w:document><w:body><w:p><w:r><w:t>Heading</w:t></w:r></w:p><w:p><w:r><w:t xml:space="preserve">Fish </w:t></w:r><w:r><w:t>&amp; chips</w:t></w:r></w:p><w:p></w:p></w:body></w:document>');
    const r = await extractText('brief.docx', '', await zip.generateAsync({ type: 'arraybuffer' }));
    expect(r).toEqual({ text: 'Heading\nFish & chips', status: 'ok' });
  });

  it('reads a PowerPoint file slide by slide in numeric order, with speaker notes', async () => {
    const zip = new JSZip();
    const slide = (t: string) => `<p:sld><a:p><a:r><a:t>${t}</a:t></a:r></a:p></p:sld>`;
    zip.file('ppt/slides/slide10.xml', slide('Ten'));
    zip.file('ppt/slides/slide2.xml', slide('Two'));
    zip.file('ppt/notesSlides/notesSlide2.xml', '<p:notes><a:p><a:r><a:t>Say this aloud</a:t></a:r></a:p><a:p><a:r><a:t>2</a:t></a:r></a:p></p:notes>');
    const r = await extractText('deck.pptx', '', await zip.generateAsync({ type: 'arraybuffer' }));
    expect(r.status).toBe('ok');
    expect(r.text).toBe('Slide 2\nTwo\nSpeaker notes: Say this aloud\n\nSlide 10\nTen');
  });

  it('reports a damaged Office file as failed, not as an empty success', async () => {
    expect(await extractText('x.docx', '', enc('not a zip'))).toEqual({ text: '', status: 'failed' });
  });

  it('sends a PDF to the document converter and says so when it is not available', async () => {
    expect(await extractText('a.pdf', 'application/pdf', enc('%PDF'))).toEqual({ text: '', status: 'failed' });
    const ai = { toMarkdown: async () => [{ name: 'a.pdf', format: 'markdown', data: '# Title\n\nBody' }] };
    expect(await extractText('a.pdf', 'application/pdf', enc('%PDF'), ai)).toEqual({ text: '# Title\n\nBody', status: 'ok' });
    const bad = { toMarkdown: async () => [{ name: 'a.pdf', format: 'error', error: 'nope' }] };
    expect((await extractText('a.pdf', '', enc('%PDF'), bad)).status).toBe('failed');
  });

  it('stores other files without text', async () => {
    expect(await extractText('photo.png', 'image/png', enc('x'))).toEqual({ text: '', status: 'none' });
  });

  it('cuts very long text at the limit and says so', async () => {
    const r = await extractText('big.txt', 'text/plain', enc('word '.repeat(70_000)));
    expect(r.text.length).toBeLessThan(LIMITS.resourceText + 200);
    expect(r.text).toMatch(/The text was cut here/);
  });

  it('decodes entities and finds extensions', () => {
    expect(decodeEntities('&lt;b&gt; &#65;&#x42; &unknown;')).toBe('<b> AB &unknown;');
    expect(extOf('My.File.DOCX')).toBe('docx');
    expect(extOf('noext')).toBe('');
  });
});
