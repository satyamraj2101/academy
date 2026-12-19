/**
 * The embeddable editor (issue #28, `DESIGN.md` §2's definition of done):
 * `HostContext` + document bytes in, a real editing surface out. No
 * `apps/studio` import, no dev-panel state, no corpus plugin — this file's
 * only local imports are the editor cluster itself (`EditorView.tsx`,
 * `engine.ts`), moved into this package rather than duplicated.
 *
 * Deliberately thin: it owns exactly the state a host cannot reasonably own
 * itself — parsing the `.docx` into a `LoadedDocument`, tracking the edited
 * `BlockNode[]` as `EditorSurface` reports changes, and turning that into
 * `GenerationResult` bytes on request. Everything else (mode chrome, ribbons,
 * panels) is `EEDITOR_UX_ANALYSIS.md`'s U1+ and stays out of this component.
 */

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { JSX } from 'react';
import type { BlockNode } from '@agmx/ooxml-model';
import { generateDocument, type GenerationResult, type HostContext } from '@agmx/embed';
import { EditorSurface } from './EditorView.js';
import { loadDocx, releaseDocument, serializeDocx, type LoadedDocument } from './engine.js';
import type { CollabTransport } from '@agmx/collab';

export interface AgmxEditorProps {
  /** The template `.docx`, before resolution — conditions/variants/fields still in place. */
  readonly document: Uint8Array;
  /** Used only for diagnostics (import report, error messages) — not read for content. */
  readonly fileName?: string;
  readonly host: HostContext;
  /**
   * Passed straight through to `GenerationResult.templateVersion` on
   * `generate()`. This component has no concept of template identity or
   * versioning of its own — that's platform state (`DESIGN.md` §1), same as
   * `@agmx/embed`'s own `generateDocument` treats it.
   */
  readonly templateVersion?: string;
  /** Fires on every edit, already invalidated and safe to hand to `generate()` or lay out. */
  readonly onChange?: (blocks: readonly BlockNode[]) => void;
  /** Fires after a successful `generate()` call, for hosts that want to react as an event. */
  readonly onGenerate?: (result: GenerationResult) => void;
  /** Surfaces a load failure (corrupt package, unreadable `w:body`) instead of throwing during render. */
  readonly onError?: (error: Error) => void;
  /** D3: present only for a live collaborative session. Absent is the ordinary local-only path. */
  readonly collab?: CollabTransport;
  /**
   * #90's `LogicPanel` calls this with the full, updated `HostContext.
   * conditions` map on any edit. This component doesn't persist it —
   * `conditions` itself is read-only platform data in (`DESIGN.md` §1);
   * a host that wants edits to matter merges this back into the `host`
   * it supplies on the next render/generate.
   */
  readonly onConditionsChange?: (next: Record<string, string>) => void;
  /**
   * Wires the ribbon's `versionHistory` control (#89) — version history is
   * platform data (`DESIGN.md` §1), so this just tells the host "the user
   * asked to see it"; the host owns fetching and rendering it.
   */
  readonly onVersionHistory?: () => void;
}

/**
 * Imperative because generation is host-initiated (a "Generate" button lives
 * in the host's own chrome, not this component — U1+ territory) rather than
 * a spontaneous event this component could just emit on its own.
 */
export interface AgmxEditorHandle {
  /** Throws if the document hasn't finished loading yet. */
  generate: () => GenerationResult;
}

export const AgmxEditor = forwardRef<AgmxEditorHandle, AgmxEditorProps>(function AgmxEditor(
  { document: documentBytes, fileName = 'document.docx', host, templateVersion = '0', onChange, onGenerate, onError, collab, onConditionsChange, onVersionHistory },
  ref,
): JSX.Element | null {
  const [doc, setDoc] = useState<LoadedDocument | null>(null);
  const [loadError, setLoadError] = useState<Error | null>(null);
  const blocksRef = useRef<readonly BlockNode[] | undefined>(undefined);
  const docRef = useRef<LoadedDocument | null>(null);

  useEffect(() => {
    let cancelled = false;
    try {
      const loaded = loadDocx(fileName, documentBytes);
      if (cancelled) {
        releaseDocument(loaded);
        return;
      }
      blocksRef.current = undefined;
      docRef.current = loaded;
      setDoc(loaded);
      setLoadError(null);
    } catch (e) {
      const err = e instanceof Error ? e : new Error(String(e));
      if (!cancelled) {
        setLoadError(err);
        onError?.(err);
      }
    }
    return () => {
      cancelled = true;
      releaseDocument(docRef.current);
      docRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-load only on a genuinely new document, not on every host/callback identity change
  }, [documentBytes, fileName]);

  useImperativeHandle(
    ref,
    (): AgmxEditorHandle => ({
      generate: () => {
        if (docRef.current === null) {
          throw new Error('AgmxEditor.generate() called before the document finished loading');
        }
        const currentDoc = docRef.current;
        const { result } = generateDocument({
          blocks: blocksRef.current ?? currentDoc.body.children,
          hostContext: host,
          templateVersion,
          serialize: (blocks) => serializeDocx(currentDoc, blocks),
        });
        onGenerate?.(result);
        return result;
      },
    }),
    [host, templateVersion, onGenerate],
  );

  const capabilities = useMemo(() => host.capabilities, [host.capabilities]);

  // No fallback chrome here deliberately — an embedded component shouldn't
  // invent host-facing error/loading UI. onError/onLoad-via-doc-presence are
  // the signal; the host decides what "still loading" or "failed" looks like.
  if (loadError !== null || doc === null) {
    return null;
  }

  return (
    <div className="agmx-editor">
      <EditorSurface
        doc={doc}
        onChange={(blocks) => {
          blocksRef.current = blocks;
          onChange?.(blocks);
        }}
        fieldCatalog={host.fieldCatalog}
        fieldValues={host.values}
        capabilities={capabilities}
        {...(host.conditions === undefined ? {} : { conditions: host.conditions })}
        {...(onConditionsChange === undefined ? {} : { onConditionsChange })}
        {...(host.clauseLibrary === undefined ? {} : { clauseLibrary: host.clauseLibrary })}
        {...(host.review === undefined ? {} : { review: host.review })}
        {...(host.history === undefined ? {} : { history: host.history })}
        {...(collab === undefined ? {} : { collab })}
        {...(onVersionHistory === undefined ? {} : { onVersionHistory })}
      />
    </div>
  );
});
