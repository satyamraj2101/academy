/**
 * Reading `word/footnotes.xml` / `word/endnotes.xml`.
 *
 * Same shape as `comments.test.ts` — these pin the parsing behavior directly
 * rather than relying on a corpus file alone to prove it.
 */

import { describe, expect, it } from 'vitest';
import { importEndnotes, importFootnotes } from './footnotes.js';

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const wrapFtn = (inner: string): string => `<w:footnotes ${NS}>${inner}</w:footnotes>`;
const wrapEdn = (inner: string): string => `<w:endnotes ${NS}>${inner}</w:endnotes>`;
const para = (text: string): string => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;

describe('importFootnotes', () => {
  it('reads the id, type and text of a footnote', () => {
    const [note] = importFootnotes(wrapFtn(`<w:footnote w:id="1">${para('42 U.S.C. 8287')}</w:footnote>`));
    expect(note).toMatchObject({ kind: 'footnote', footnoteId: '1', type: 'normal' });
    expect(note?.children).toHaveLength(1);
  });

  it('keeps Word’s own id distinct from the engine’s node id', () => {
    const [note] = importFootnotes(wrapFtn(`<w:footnote w:id="7">${para('x')}</w:footnote>`));
    expect(note?.footnoteId).toBe('7');
    expect(note?.id).not.toBe('7');
  });

  it('defaults to type "normal" when w:type is absent', () => {
    const [note] = importFootnotes(wrapFtn(`<w:footnote w:id="1">${para('x')}</w:footnote>`));
    expect(note?.type).toBe('normal');
  });

  it('reads the separator/continuationSeparator/continuationNotice entries every real document carries', () => {
    // Word writes these even in a document with zero authored footnotes —
    // they are not real content and must not be numbered or displayed as one.
    const notes = importFootnotes(
      wrapFtn(
        `<w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>` +
          `<w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>`,
      ),
    );
    expect(notes.map((n) => n.type)).toEqual(['separator', 'continuationSeparator']);
  });

  it('reads a multi-paragraph footnote as multiple blocks, same as a comment', () => {
    const [note] = importFootnotes(wrapFtn(`<w:footnote w:id="1">${para('First')}${para('Second')}</w:footnote>`));
    expect(note?.children).toHaveLength(2);
  });

  it('reads a table inside a footnote body', () => {
    const table = '<w:tbl><w:tblGrid><w:gridCol/></w:tblGrid><w:tr><w:tc><w:p/></w:tc></w:tr></w:tbl>';
    const [note] = importFootnotes(wrapFtn(`<w:footnote w:id="1">${table}</w:footnote>`));
    expect(note?.children).toHaveLength(1);
    expect(note?.children[0]?.kind).toBe('table');
  });

  it('returns nothing for a part with no footnote entries', () => {
    expect(importFootnotes(wrapFtn(''))).toEqual([]);
  });

  it('skips a footnote with no id rather than inventing one', () => {
    // Nothing in the body could ever refer to it, so it has no anchor to keep.
    expect(importFootnotes(wrapFtn(`<w:footnote>${para('orphan')}</w:footnote>`))).toEqual([]);
  });
});

describe('importEndnotes', () => {
  it('reads the id, type and text of an endnote — same shape as a footnote', () => {
    const [note] = importEndnotes(wrapEdn(`<w:endnote w:id="1">${para('See appendix')}</w:endnote>`));
    expect(note).toMatchObject({ kind: 'endnote', endnoteId: '1', type: 'normal' });
  });

  it('does not confuse a footnote-shaped id with an endnote one', () => {
    const [note] = importEndnotes(wrapEdn(`<w:endnote w:id="1">${para('x')}</w:endnote>`));
    expect(note).not.toHaveProperty('footnoteId');
    expect(note?.endnoteId).toBe('1');
  });
});
