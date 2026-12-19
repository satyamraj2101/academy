/**
 * OOXML on/off properties.
 *
 * `w:b`, `w:i`, `w:keepNext` and around thirty others are `CT_OnOff`: present
 * means on, and an optional `w:val` can turn them off. The catch is that the
 * spec permits four spellings for each state — `1`/`0`, `true`/`false`,
 * `on`/`off`, and simple presence — and real producers use all of them.
 *
 * Reading these into a bare `boolean` loses which spelling arrived, so export
 * has to guess, and it rewrites `<w:b w:val="false"/>` as `<w:b w:val="0"/>` and
 * `<w:i w:val="1"/>` as `<w:i/>`. Both mean exactly the same thing to Word and
 * both show up as a change on every round-trip. On the corpus this single
 * detail accounted for 150 of 231 remaining modelling gaps.
 *
 * So toggles carry their source text, exactly as `Measured<T>` does for lengths.
 */

/** An OOXML on/off property that remembers how it was written. */
export interface Toggle {
  readonly value: boolean;
  /**
   * Original `w:val` text, retained when it is not the canonical rendering.
   * Canonical is: attribute absent for on, `"0"` for off.
   */
  readonly raw?: string;
}

/** Spellings that mean "off". Everything else present means "on". */
const OFF_VALUES = new Set(['0', 'false', 'off']);

export const toggleOn: Toggle = { value: true };
export const toggleOff: Toggle = { value: false };

/**
 * Parse a `w:val` attribute for an on/off property.
 *
 * `raw` being undefined means the attribute was absent, which is "on" — the most
 * common case by a wide margin, since Word writes a bare `<w:b/>` for bold.
 */
export function parseToggle(raw: string | undefined | null): Toggle {
  if (raw == null) return toggleOn;

  const text = raw.trim();
  const value = !OFF_VALUES.has(text.toLowerCase());
  const canonical = value ? null : '0';

  // Only carry `raw` when re-emitting it would differ from what we would write
  // anyway, so the common case stays a bare boolean.
  return canonical !== null && text === canonical ? { value } : { value, raw };
}

/**
 * Render a toggle back to its `w:val` attribute text.
 *
 * Returns null when no attribute should be emitted at all, which is the
 * canonical form for "on".
 */
export function emitToggle(t: Toggle | undefined): string | null {
  if (t === undefined) return null;
  if (t.raw !== undefined) return t.raw;
  return t.value ? null : '0';
}

/** Convenience for callers that only care about the state. */
export const isOn = (t: Toggle | undefined): boolean => t?.value === true;
