# SpotCLM Academy documentation

Project documentation, written from the code and checked against it. Each page says at the bottom what was and was not verified.

## Written

| Document | What it is |
|---|---|
| [Studio database: ERD](database/erd.md) | Entity-relationship diagrams of the studio D1 database (97 tables, split into 11 domains plus an overview), a purpose/key/foreign-key line for every table, a table index with the migration each came from, and known quirks. |
| [Architecture overview](architecture.md) | Front end, Pages Functions, D1, R2, KV, Workers AI, the Modal engine, Cloudflare Access, the studio/school split, the AI course path and the environments, with one diagram. |
| [API reference](api-reference.md) | Every route under `functions/api/**` with methods, build (studio/school), auth guard and tables touched, plus how the three kinds of sign-in work. Generated from the source tree. |
| [AI engine and review pipeline](ai-engine.md) | The `academy_ai_jobs` queue (claim, lease, attempts), the course runner and Modal worker, the "Run on" account choice, providers and quota, plan to published video, and the one-pass script review. |
| [Environments and deployment rules](environments.md) | The written-down rules, the studio and school builds, local development, bindings and secret names, how migrations are applied, the Modal workflows, and the open items that the repo does not settle (including which environment is which account). |
| [Glossary](glossary.md) | The words the code, the database and the team use: sites and builds, people and accounts, courses, planning, the AI engine and video, publishing, and the item codes in migration comments. |

## Planned

Nothing is queued. Candidates for later: a runbook for the studio admin screens, a data-flow page for payments and referral commissions, and a page on the learner player and its progress tracking.

## Keeping these pages true

- The ERD is built from the SQL in `migrations/` read in order. When a migration adds or changes a table, update the diagram, the domain table and the index in the same pull request.
- The API reference is generated from the source tree (route, methods, build, auth guard); it should be re-generated when routes are added.
- Do not paste secrets, tokens, account emails or key values into any page.
