# Document engine (practice sandbox)

The contract editor behind the practice sandbox (tracker epic ISS-183). It is a
copy of the engine packages from Satyam's private Agreemetrix repository
(`packages/doc-engine/packages/*` at commit `a02895a`, Aug 2026). This is now
its own copy: changes in either repo do not flow to the other.

Internal only. Keep the source repo's name out of anything students see.

## What is here

| Folder | What it does |
| --- | --- |
| `editor` | The React editor (`AgmxEditor`): track changes, comments, tag mode, clause library, rule builder |
| `embed` | The data contract a host passes in (`HostContext`) and `generateDocument` |
| `ooxml-model`, `ooxml-parse`, `ooxml-serialize` | Reads and writes `.docx` without losing anything it does not model |
| `pm-schema` | Converts the document model to and from the editing surface (ProseMirror) |
| `layout`, `layout-dom` | Page layout and measurement |
| `redline` | Lists, accepts and rejects tracked changes; compares two versions |
| `expression`, `resolution` | Conditions, variants and field values for templates |
| `fidelity` | XML diffing used by round-trip checks |
| `collab` | Types only, for the editor's optional live-session prop (ISS-196) |

Left in the source repo: the dev studio app, the collab demo and relay server,
the WebSocket transport, the corpus tools, and `editor/src/collab.test.ts`
(it needs the relay server).

## How the Academy uses it

No build step. `aliases.ts` points `@agmx/*` at the source folders, and Vite,
Vitest and the root `tsconfig.json` all use those paths. Import it like a package:

```ts
import { AgmxEditor } from '@agmx/editor';
import '@agmx/editor/styles.css';
import { parseDocx, serializeDocx } from '@agmx/editor/server'; // no browser APIs
```

## Checks

```bash
npm run typecheck:doc-engine   # the engine's own strict settings
npm run test:doc-engine        # its unit tests, in Node
```

The test page is `/admin/academy/doc-engine-lab` on the studio build (admins
only, not in the menu). The school build does not include the engine yet.

## Changes from the source copy

- `JSX.Element` now comes from `import type { JSX } from 'react'`, because the
  Academy is on React 19, which drops the global `JSX` type.
- Five `if (!x.ok)` checks in `resolution` became `x.ok === false`, so they
  also narrow under the Academy's looser root `tsconfig`.
- A blank document's file properties name the app as SpotCLM Academy.
- `collab` keeps only its types.
- `editor/src/styles.css`: every rule is now scoped under `.agmx-editor`. The
  source had a bare `button {}` rule and generic classes such as `.grow`,
  `.small` and `.row` that leaked onto the host page; in the Academy they made
  the lab page's own Tailwind buttons invisible.
- `editor/src/trackChanges.ts`: a run of typing or deleting by one person is
  one tracked change, and changing your own pending insertion edits it rather
  than striking it out. Before, each typed letter was its own change, and each
  typed space also left a struck-out invisible character behind. Tests are in
  `trackChanges.test.ts`.
