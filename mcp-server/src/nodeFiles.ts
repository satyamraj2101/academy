// Files on this computer, for the local server (stdio). The online connector does not load this file.
import { readFile, writeFile } from 'node:fs/promises';
import type { FileAccess } from './files.js';

export const nodeFiles: FileAccess = {
  read: async (path) => new Uint8Array(await readFile(path)),
  write: async (path, bytes) => { await writeFile(path, bytes); },
};
