/**
 * `CollabTransport` (`DESIGN.md` §9, `PROJECT-PLAN.md` Phase D item 1,
 * `PHASE_D_SCOPE.md` D2) — the interface a live session syncs document state
 * and awareness over.
 *
 * **The decision was recorded before this package existed; the interface
 * was not.** `DESIGN.md` §9 and `PROJECT-PLAN.md` described `CollabTransport`
 * as "already designed... an early, correct decision," and both were wrong
 * — verified 2026-08-02, zero occurrences anywhere in the tree, no Yjs
 * dependency. This is that interface, designed now, not implemented behind
 * something that already existed.
 *
 * **Yjs-shaped on purpose, not CRDT-library-agnostic.** D1's whole gate was
 * "does this AST survive *a* CRDT" — implicitly Yjs, the library actually
 * spiked and proven (`tools/d1-spike`, kept on `spike/d1-crdt-viability`).
 * Abstracting over a hypothetical second CRDT library nobody has asked for
 * would be exactly the speculative abstraction `CONVENTIONS.md` warns
 * against. What genuinely needs to be swappable — and what "an early,
 * correct decision" actually meant — is the *network/hosting* layer: a
 * local WebSocket relay in dev, a platform-hosted one or Cloudflare Durable
 * Objects in production, all speaking to the same `Y.Doc`. That is the
 * abstraction boundary this interface draws.
 *
 * **Ownership split (issue #21, decided 2026-08-02, mirrors how
 * `HostContext`/`EditorCapabilities` already split CLM-decides from
 * engine-enforces):**
 *
 * | Concern | Owner |
 * |---|---|
 * | Who may join, with what permission; session lifecycle; auth | CLM |
 * | CRDT merge, convergence; transport; presence | Doc engine (this package) |
 *
 * This package's job stops at "sync a `Y.Doc` and an `Awareness` instance
 * over some transport." Who gets a `CollabTransportConfig` in the first
 * place — a valid `documentId`, a `ClientIdentity` the platform already
 * authenticated — is entirely the caller's (Platform's) concern; nothing
 * here checks authorization or issues tokens.
 */

import type { Awareness } from 'y-protocols/awareness';
import type * as Y from 'yjs';

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';

/**
 * Who this client is, in *this* live session — carried in `Awareness` state
 * from the first connection, not retrofitted later. D3's per-user undo
 * (`y-prosemirror`'s `UndoManager` scopes by transaction origin, keyed off
 * this), D5's presence surface, and the eventual audit-trail attribution
 * requirement (requirements §5.7) all need a client identity to exist in
 * the awareness shape by the time they're built; adding it after those are
 * already using an established shape is the avoidable work `PHASE_D_SCOPE.md`
 * calls out explicitly.
 *
 * `role` deliberately mirrors `@agmx/embed`'s `EditorCapabilities['mode']`
 * by value (`'author' | 'review' | 'readOnly'`) rather than importing that
 * type — this package has no reason to depend on `@agmx/embed` for one
 * literal union, and the two are allowed to diverge if a real reason shows
 * up (a live-session-only role, say) without that meaning a cross-package
 * type break.
 */
export interface ClientIdentity {
  /** Opaque, stable for the lifetime of one connection. Not a security credential — the platform has already authenticated whoever this represents before a CollabTransportConfig is ever constructed. */
  readonly clientId: string;
  readonly name: string;
  readonly role: 'author' | 'review' | 'readOnly';
}

export interface CollabTransportConfig {
  /**
   * Which document/room to join. An opaque string as far as this package is
   * concerned — validating that this client may join *this* document is
   * CLM's job (issue #21), done before this config is ever constructed, not
   * inside this package.
   */
  readonly documentId: string;
  readonly identity: ClientIdentity;
}

/**
 * One live connection: a synced `Y.Doc`, an `Awareness` instance carrying
 * every connected client's `ClientIdentity` (this client's own state is set
 * from `identity` the moment `connect()` succeeds), and connection
 * lifecycle. `y-prosemirror`'s `ySyncPlugin`/`yCursorPlugin` (D3/D5) attach
 * directly to `doc`/`awareness` — this interface does not wrap or
 * re-abstract Yjs's own APIs past the point of choosing a transport.
 */
export interface CollabTransport {
  readonly doc: Y.Doc;
  readonly awareness: Awareness;
  readonly status: ConnectionStatus;
  connect(): void;
  disconnect(): void;
  /** Releases the underlying transport and the `Y.Doc`/`Awareness` instances. Call once; the transport is not reusable after. */
  destroy(): void;
  /** Returns an unsubscribe function. */
  onStatusChange(listener: (status: ConnectionStatus) => void): () => void;
  /**
   * `status === 'connected'` means the WebSocket opened, not that this
   * client has actually received the peer's document state — a client can
   * be `'connected'` for a full round trip before `SyncStep2` lands. D3
   * needs to distinguish the two: deciding "am I the first client to open
   * this document, so I should seed it" before sync has genuinely completed
   * risks two simultaneous joiners both deciding they're first. Fires with
   * `false` again on disconnect. Returns an unsubscribe function.
   */
  onSynced(listener: (synced: boolean) => void): () => void;
}

/** Constructs one `CollabTransport` for one client joining one document. */
export type CollabTransportFactory = (config: CollabTransportConfig) => CollabTransport;
