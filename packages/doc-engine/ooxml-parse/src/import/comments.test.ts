/**
 * Reading `word/comments.xml`.
 *
 * The corpus is the real evidence — 169 comments on the 969 KB contract — but
 * these pin the shapes that decide whether that works, including the ones a
 * corpus file happens not to contain.
 */

import { describe, expect, it } from 'vitest';
import { commentParagraphs, commentText, importComments } from './comments.js';

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const wrap = (inner: string): string => `<w:comments ${NS}>${inner}</w:comments>`;
const para = (text: string): string => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;

describe('importComments', () => {
  it('reads the author, initials, date and text of a comment', () => {
    const [comment] = importComments(
      wrap(
        `<w:comment w:id="0" w:author="Ariana Jorissen" w:initials="AJ" w:date="2026-03-31T15:11:00Z">${para('Field: Drop Down')}</w:comment>`,
      ),
    );

    expect(comment).toMatchObject({
      kind: 'comment',
      commentId: '0',
      author: 'Ariana Jorissen',
      initials: 'AJ',
      date: '2026-03-31T15:11:00Z',
    });
    expect(commentText(comment!)).toBe('Field: Drop Down');
  });

  it('keeps Word’s own id distinct from the engine’s node id', () => {
    // The body's commentRangeStart refers to `w:id`; `id` is ours and means
    // nothing to the file. Conflating them would anchor comments to the wrong
    // text the moment the two ever disagreed.
    const [comment] = importComments(wrap(`<w:comment w:id="7">${para('x')}</w:comment>`));
    expect(comment?.commentId).toBe('7');
    expect(comment?.id).not.toBe('7');
  });

  it('reads a multi-paragraph comment as multiple blocks', () => {
    const [comment] = importComments(
      wrap(`<w:comment w:id="1">${para('Speaker')}${para('Consulting')}</w:comment>`),
    );
    expect(comment?.children).toHaveLength(2);
    expect(commentText(comment!)).toBe('SpeakerConsulting');
  });

  it('returns nothing for a part that declares namespaces and holds no comments', () => {
    // Real: Word leaves comments.xml behind when every comment is deleted, and
    // one corpus file is exactly that — 2 KB of namespace declarations.
    expect(importComments(wrap(''))).toEqual([]);
  });

  it('keeps a comment whose text was deleted', () => {
    const [comment] = importComments(wrap(`<w:comment w:id="2"></w:comment>`));
    expect(comment?.commentId).toBe('2');
    expect(commentText(comment!)).toBe('');
  });

  it('keeps the author’s paragraph breaks', () => {
    // The failure this catches: joined end to end these read as
    // "SpeakerConsulting", which is how a structured note becomes a wall of
    // text. The breaks are the author's own and carry the meaning.
    const [comment] = importComments(
      wrap(`<w:comment w:id="1">${para('Speaker')}${para('Consulting')}</w:comment>`),
    );
    expect(commentParagraphs(comment!)).toEqual(['Speaker', 'Consulting']);
  });

  it('keeps a blank paragraph, because it separates one field from the next', () => {
    const [comment] = importComments(
      wrap(`<w:comment w:id="1">${para('Field: A')}<w:p/>${para('Field: B')}</w:comment>`),
    );
    expect(commentParagraphs(comment!)).toEqual(['Field: A', '', 'Field: B']);
  });

  it('drops only the blanks at the ends, which are layout not structure', () => {
    const [comment] = importComments(
      wrap(`<w:comment w:id="1"><w:p/>${para('Mandatory')}<w:p/></w:comment>`),
    );
    expect(commentParagraphs(comment!)).toEqual(['Mandatory']);
  });

  it('treats a line break inside a run as a paragraph break', () => {
    const [comment] = importComments(
      wrap(
        `<w:comment w:id="1"><w:p><w:r><w:t>One</w:t><w:br/><w:t>Two</w:t></w:r></w:p></w:comment>`,
      ),
    );
    expect(commentParagraphs(comment!)).toEqual(['One', 'Two']);
  });

  it('skips a comment with no id rather than inventing one', () => {
    // Nothing in the body could ever refer to it, so it has no anchor to keep.
    expect(importComments(wrap(`<w:comment>${para('orphan')}</w:comment>`))).toEqual([]);
  });

  it('ignores annotationRef and other bookkeeping inside the comment', () => {
    // Word's first run in a comment carries `w:annotationRef`, which is not text.
    const [comment] = importComments(
      wrap(
        `<w:comment w:id="3"><w:p><w:r><w:annotationRef/></w:r><w:r><w:t>Real text</w:t></w:r></w:p></w:comment>`,
      ),
    );
    expect(commentText(comment!)).toBe('Real text');
  });
});
