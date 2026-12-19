/**
 * Node identity.
 *
 * Ids must be *deterministic* for an unchanged document: re-importing the same
 * bytes has to produce the same ids. Two things depend on it. The round-trip
 * diff would otherwise report a change on every node for every run, and field
 * binding anchors captured against one import would dangle against the next.
 *
 * So import assigns ids from a monotonic counter in document order, and only
 * nodes created later — by an editor session — get random ids.
 */

/** Short type tags keep ids compact; they land in Postgres jsonb and CRDT state. */
export type IdPrefix =
  | 'doc'
  | 'bdy'
  | 'hf'
  | 'p'
  | 'tbl'
  | 'tr'
  | 'tc'
  | 'r'
  | 'txt'
  | 'brk'
  | 'tab'
  | 'drw'
  | 'fld'
  | 'lnk'
  | 'sdt'
  | 'fsm'
  | 'bms'
  | 'bme'
  | 'cms'
  | 'cme'
  | 'cmr'
  | 'ftn'
  | 'edn'
  | 'ftr'
  | 'edr'
  | 'ole'
  | 'ins'
  | 'del'
  | 'raw';

/**
 * Deterministic id generator, one instance per import.
 *
 * Counters are per-prefix so ids read usefully in diagnostics (`p17` is the
 * seventeenth paragraph) rather than being one opaque global sequence.
 */
export class IdFactory {
  readonly #counters = new Map<IdPrefix, number>();

  next(prefix: IdPrefix): string {
    const n = (this.#counters.get(prefix) ?? 0) + 1;
    this.#counters.set(prefix, n);
    return `${prefix}${n}`;
  }

  /** Total ids issued, for the import report. */
  get issued(): number {
    let total = 0;
    for (const n of this.#counters.values()) total += n;
    return total;
  }
}

/**
 * Id for a node created during editing.
 *
 * Prefixed with `~` so it is immediately obvious in a diff or a CRDT dump that
 * this node did not come from the source file. Collision-resistant rather than
 * cryptographically random — these only need to be unique within one document.
 */
export function editorId(prefix: IdPrefix): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `~${prefix}${rand}`;
}

export const isEditorId = (id: string): boolean => id.startsWith('~');
