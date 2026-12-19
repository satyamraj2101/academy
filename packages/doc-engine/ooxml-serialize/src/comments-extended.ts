/**
 * Write `word/commentsExtended.xml` — resolved state and reply threading.
 *
 * The second part comment authoring needs, and the one that carries the two
 * things a reviewer actually changes: `w15:done` when a note is resolved, and
 * `w15:paraIdParent` when one is a reply to another.
 *
 * Small enough to rebuild rather than splice. `comments.xml` slices because it
 * holds paragraphs of prose and can run to 266 KB; this part is one empty
 * element per comment, so the whole thing is a few hundred bytes and rebuilding
 * it costs nothing. That also means it needs no source spans, which is why
 * `CommentExtended` has none.
 *
 * The threading key is worth stating because it surprises people: a reply names
 * its parent by `w14:paraId` — the id of the *last paragraph* of the parent
 * comment's body — not by the parent's `w:id`. So allocating a paraId is part
 * of adding a comment, not an afterthought, and a comment whose body gains a
 * paragraph changes which paraId its replies must point at.
 */

/**
 * What this part records, structurally.
 *
 * Declared here rather than imported from `@agmx/ooxml-parse`: the serialiser
 * does not depend on the parser and must not start, or the two halves of the
 * round trip stop being independently testable. Structural typing means the
 * parser's own `CommentExtended` satisfies this without either side knowing
 * about the other.
 */
export interface CommentExtendedLike {
  readonly paraId: string;
  readonly done: boolean;
  readonly paraIdParent?: string;
}

export interface CommentsExtendedOptions {
  /** The root open tag from the source, carried rather than regenerated. */
  readonly rootOpenTag?: string;
  /** Everything before the root element, carried verbatim. */
  readonly prolog?: string;
}

const DEFAULT_PROLOG = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n`;

const DEFAULT_ROOT =
  '<w15:commentsEx ' +
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
  'xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" ' +
  'xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml">';

/**
 * Serialise the part.
 *
 * `w15:done` is always written, including when false. Word writes it either
 * way, and omitting it on the grounds that absent means unresolved is the kind
 * of equivalent-but-different output that shows up in every diff forever.
 */
export function emitCommentsExtendedXml(
  entries: readonly CommentExtendedLike[],
  options: CommentsExtendedOptions = {},
): string {
  const prolog = options.prolog ?? DEFAULT_PROLOG;
  const open = options.rootOpenTag ?? DEFAULT_ROOT;

  const body = entries
    .map((entry) => {
      const attrs = [
        `w15:paraId="${entry.paraId}"`,
        ...(entry.paraIdParent === undefined ? [] : [`w15:paraIdParent="${entry.paraIdParent}"`]),
        `w15:done="${entry.done ? '1' : '0'}"`,
      ].join(' ');
      return `<w15:commentEx ${attrs}/>`;
    })
    .join('');

  if (body === '' && open.endsWith('/>')) return `${prolog}${open}`;
  // An emptied part arrives self-closing; writing entries into one has to open
  // the root, or the whole body lands outside it. See `emitCommentsXml`.
  const openTag = open.endsWith('/>') ? `${open.slice(0, -2)}>` : open;
  return `${prolog}${openTag}${body}</w15:commentsEx>`;
}

/** Mark a comment resolved, or unresolved, leaving everything else alone. */
export function setResolved(
  entries: readonly CommentExtendedLike[],
  paraId: string,
  done: boolean,
): CommentExtendedLike[] {
  let found = false;
  const out = entries.map((entry) => {
    if (entry.paraId !== paraId) return entry;
    found = true;
    return { ...entry, done };
  });
  // A comment with no entry here has simply never been resolved either way;
  // recording the decision means adding one rather than dropping it.
  if (!found) out.push({ paraId, done });
  return out;
}
