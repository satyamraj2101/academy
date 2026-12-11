// Files, for tools that take or give a file. On a computer (the local server) a file is a path; online (the connector) there is no disk, so a file
// is a web address. A tool asks for what it needs through the context, and says plainly when this connection cannot do it.
import type { Ctx } from './tool.js';

export const MAX_FILE = 90 * 1024 * 1024; // the site accepts request bodies up to 100 MB

/** What the host can do with files. Neither is always there. */
export interface FileAccess {
  read?: (path: string) => Promise<Uint8Array>;
  write?: (path: string, bytes: Uint8Array) => Promise<void>;
  /** Keeps bytes for a short while and returns an https address they can be fetched from (the connector). */
  share?: (bytes: Uint8Array, name: string, type: string) => Promise<string>;
}

export const baseName = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() || 'file';

/** The bytes of a file given as a path on this computer or as an https address. */
export async function fileBytes(src: { file_path?: string; url?: string }, ctx: Ctx, what = 'file'): Promise<{ bytes: Uint8Array; name: string }> {
  if (!!src.file_path === !!src.url) throw new Error(`Give either file_path or url for the ${what}, not both and not neither.`);
  let bytes: Uint8Array, name: string;
  if (src.file_path) {
    if (!ctx.files?.read) throw new Error(`This connection cannot read files from your computer. Give an https url for the ${what} instead.`);
    bytes = await ctx.files.read(src.file_path);
    name = baseName(src.file_path);
  } else {
    if (!/^https:\/\//i.test(src.url!)) throw new Error('Only https addresses can be fetched.');
    const res = await fetch(src.url!, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`The address answered ${res.status}.`);
    bytes = new Uint8Array(await res.arrayBuffer());
    name = baseName(new URL(src.url!).pathname);
  }
  if (!bytes.length) throw new Error(`The ${what} is empty.`);
  if (bytes.length > MAX_FILE) throw new Error(`The ${what} is ${(bytes.length / 1048576).toFixed(0)} MB; the limit is 90 MB.`);
  return { bytes, name };
}
