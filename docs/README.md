# SpotCLM Academy documentation

Project documentation, written from the code and checked against it. Each page says at the bottom what was and was not verified.

## Written

| Document | What it is |
|---|---|
| [Studio database: ERD](database/erd.md) | Entity-relationship diagrams of the studio D1 database (97 tables, split into 11 domains plus an overview), a purpose/key/foreign-key line for every table, a table index with the migration each came from, and known quirks. |

## Planned, in order of value

| # | Document | What it will cover |
|---|---|---|
| 1 | Architecture overview | Front end, Pages Functions, D1, R2, KV, Workers AI, the Modal engine, Cloudflare Access, and the studio/school split, with one diagram. |
| 2 | API reference for `functions/api/**` | Every route with its methods, who may call it, which build ships it and which tables it touches; how learner, admin and service-key authentication work. |
| 3 | The AI engine and review pipeline (`oracle-runner/`) | The job queue, provider routing and quota, the script → review → render → publish flow, the Modal workspaces and the review gates. |
| 4 | Environments and deployment rules | Which Cloudflare account and database each environment is, how migrations are applied by hand, the studio/school checks, and what must never be run against production. |
| 5 | Glossary | Studio, school, discovery, plan change, publish package, draft, lesson section, workspace, slot and the other words the code and the team use. |

## Keeping these pages true

- The ERD is built from the SQL in `migrations/` read in order. When a migration adds or changes a table, update the diagram, the domain table and the index in the same pull request.
- The API reference is generated from the source tree (route, methods, build, auth guard); it should be re-generated when routes are added.
- Do not paste secrets, tokens, account emails or key values into any page.
