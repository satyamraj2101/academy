/**
 * A deterministic, dependency-free digest for `GenerationResult.manifestVersion`
 * (`DESIGN.md` §2: "reproducibility: same inputs, same output, always"). FNV-1a
 * over a canonical JSON encoding — not a security hash, just a cheap way to make
 * "did the manifest change" a checkable equality rather than an assertion. Good
 * enough for that; swap it if a stronger guarantee (e.g. detecting a template
 * edit that leaves requirements unchanged) is ever actually needed.
 */
export function fnv1a(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Stable regardless of object key insertion order, so two structurally
 * identical requirement objects hash the same even if their properties were
 * built in a different order. Does not sort array elements — `computeDataManifest`
 * walks `blocks` the same way on every call, so requirement order is already
 * deterministic for the same input and does not need normalizing here too.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeysDeep(value));
}

function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value !== null && typeof value === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = sortKeysDeep((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}
