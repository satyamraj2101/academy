/**
 * `word/commentsExtended.xml` — resolved state and reply threading.
 *
 * `comments.xml` gives no hint that a comment has been dealt with, or that one
 * comment answers another. Both live here, in Word's 2012 extension part, and
 * for contract review they are not extras: on a negotiated agreement the two
 * questions a reviewer actually asks are "what is still open" and "what did
 * they say back". Of the 169 comments on the corpus contract, 27 are replies.
 *
 * The join is by paragraph, not by comment id. A `w15:commentEx` names a
 * `w15:paraId`, which matches the `w14:paraId` of the **last paragraph** of the
 * comment's body in `comments.xml` — Word's own convention, and the reason
 * `linkCommentThreads` looks at a comment's final paragraph rather than its
 * first.
 *
 * Read for display only. Nothing here feeds the serialiser: the part exports as
 * the bytes it arrived as, so reading it cannot regress fidelity.
 */

import { attrByLocal, childElements, scanXml } from '../xml/scan.js';

export interface CommentExtended {
  /** Matches the `w14:paraId` of the last paragraph of a comment's body. */
  readonly paraId: string;
  /** `w15:done` — the reviewer marked this resolved. */
  readonly done: boolean;
  /** Present when this comment is a reply; names the parent's `paraId`. */
  readonly paraIdParent?: string;
}

export function importCommentsExtended(xml: string): CommentExtended[] {
  const scanned = scanXml(xml);
  const out: CommentExtended[] = [];

  for (const el of childElements(scanned.root)) {
    if (el.local !== 'commentEx') continue;

    const paraId = attrByLocal(el, 'paraId')?.value;
    if (paraId === undefined) continue;

    const done = attrByLocal(el, 'done')?.value;
    const paraIdParent = attrByLocal(el, 'paraIdParent')?.value;

    out.push({
      paraId,
      // Absent means not done; only an explicit 1/true is resolved.
      done: done === '1' || done === 'true',
      ...(paraIdParent === undefined ? {} : { paraIdParent }),
    });
  }

  return out;
}
