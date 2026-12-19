import type { BlockNode } from '@agmx/ooxml-model';
import { computeDataManifest, resolveDocument, type ResolveInput, type ResolveOutput } from '@agmx/resolution';
import { canonicalJson, fnv1a } from './hash.js';
import type { GenerationResult, HostContext } from './types.js';

export interface GenerateDocumentInput {
  /** The template body, before resolution — conditions/variants/fields still in place. */
  readonly blocks: readonly BlockNode[];
  readonly hostContext: HostContext;
  /**
   * Host-supplied identifier for which template version this is. The engine
   * has no concept of template identity or versioning of its own — that is
   * platform state (`DESIGN.md` §1's table), passed through unexamined.
   */
  readonly templateVersion: string;
  /**
   * Serializes resolved blocks back to a real `.docx` package. Injected
   * rather than implemented here: the actual OPC-package rewrite
   * (source-slicing, comment/numbering part planning, relationship
   * allocation) needs the loaded package context (`OpcPackage`, source XML,
   * the body's byte span) that this package deliberately does not own —
   * `apps/studio/src/engine.ts`'s `saveDocx` is the existing, tested
   * implementation. A host supplies that (or an equivalent) here rather than
   * this package re-implementing OPC serialization a second time next to it.
   */
  readonly serialize: (blocks: readonly BlockNode[]) => Uint8Array;
}

export interface GenerateDocumentOutput {
  readonly result: GenerationResult;
  /**
   * Resolution's own issues and decisions. A generation is never blocked by
   * these — `@agmx/resolution` is total by design (`CONVENTIONS.md`) — but a
   * host that skipped `computeValidationReport` beforehand can still see
   * what happened during this specific run (which conditions were included,
   * what went to a conservative default and why).
   */
  readonly resolution: ResolveOutput;
}

/**
 * `HostContext` in, `GenerationResult` out (`DESIGN.md` §2). The one thing
 * `@agmx/resolution`'s `resolveDocument` does not do on its own: turn its
 * resolved `blocks` into actual document bytes, and report the two pieces of
 * metadata a host needs to trust a "same inputs, same output" claim.
 */
export function generateDocument(input: GenerateDocumentInput): GenerateDocumentOutput {
  const resolveInput: ResolveInput = {
    values: input.hostContext.values,
    fieldCatalog: input.hostContext.fieldCatalog,
    ...(input.hostContext.conditions === undefined ? {} : { conditions: input.hostContext.conditions }),
    ...(input.hostContext.functions === undefined ? {} : { functions: input.hostContext.functions }),
  };
  const resolution = resolveDocument(input.blocks, resolveInput);

  const manifest = computeDataManifest(
    input.blocks,
    input.hostContext.fieldCatalog,
    input.hostContext.conditions ?? {},
  );
  const manifestVersion = fnv1a(canonicalJson(manifest.requirements));

  const document = input.serialize(resolution.blocks);

  return {
    result: {
      document,
      resolvedValues: input.hostContext.values,
      templateVersion: input.templateVersion,
      manifestVersion,
    },
    resolution,
  };
}
