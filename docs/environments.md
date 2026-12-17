# Environments and deployment rules

This page records only what the repository itself shows (scripts, `wrangler.toml`, `deploy/`, the workflows and the handover notes). Where the repository does not settle something, it is listed under [open items](#open-items) and **not** resolved here.

## Rules that are written down in the repo

1. **Dev only.** `npm run deploy:prod` is disabled in `package.json` and prints "disabled until the prod promotion plan is approved (ISS-009)". The school stage refuses to deploy for the same reason (`scripts/stage-deploy.mjs`). Production promotion is a decision for the production owner (`HANDOVER_ADITYA_2026-12-07.md`, Part F), and that includes a separate **production** key-vault master key before any provider key is stored there.
2. **Never commit secrets**: `.env`, `.dev.vars`, tokens, provider keys. Secrets are set per environment with `wrangler pages secret put <NAME>` (`--env production` for the production block); `wrangler.toml` only lists their names in comments.
3. **Run the three checks before every push** (handover Part H): `tsc` (`npm run lint`; the notes say a baseline of 72 existing errors), the app tests (`vitest`), and the engine tests (`npm test` in `oracle-runner/`). `npm run check:split` must also be clean; `npm run stage:school` runs it again and additionally scans the built school bundle.
4. **Push to a branch and open a pull request**; the repository has no workflow that tests the app on a pull request, so the checks above are run by hand. The only workflows are the three Modal ones below.
5. Tell the truth about what was and was not verified; costly live checks (paid AI, video renders) only with the owner's yes (handover Part E).

## The two builds

| | Studio | School |
|---|---|---|
| Purpose | Make, check and improve courses (authoring, AI engine) | Students learn and pay |
| Account | The dev Cloudflare account | The production Cloudflare account |
| Build | `npm run stage:studio` → `.deploy/studio` | `npm run stage:school` → `.deploy/school` |
| Deploy | `npm run deploy:dev` (runs `wrangler pages deploy dist --project-name spotclm-academy --branch main` from inside `.deploy/studio`) | Not possible: disabled |
| Functions | `studio` + `both` files | `school` + `both` files; `name.school.ts` replaces `name.ts` |
| Migrations | All 60 | 36: all except the studio-only list in `deploy/migrations.json` |

The staging command first runs the split checks (every `functions/` file has a rule in `deploy/targets.json`; school code imports no studio file; school code names no table created only by a studio-only migration), builds the front end with `APP_TARGET`, copies only that target's function files and, for the school, fails if the bundle or school functions mention studio-only things (`modal.com`, `KEYVAULT_MASTER_KEY`, `academy_ai_jobs`, `oracle-runner`, studio endpoints). Full explanation: [`deploy/README.md`](../deploy/README.md).

## Local development

- `npm run dev` (`scripts/dev.mjs`) starts Vite on `http://localhost:3000` (the app, with hot reload) and Wrangler Pages Functions on `http://localhost:8788` with local D1, R2 and KV; Vite proxies `/api` to it.
- Local secrets come from `.dev.vars` (not committed): e.g. `ACADEMY_JWT_SECRET`, `CERTIFICATE_SECRET`.
- The local database is created with `npx wrangler d1 migrations apply spotclm-academy-dev --local` (comment in `scripts/dev.mjs`). `.env.example` lists only `GEMINI_API_KEY` and `APP_URL`.

## Bindings and variables (names only)

From `wrangler.toml`, repeated in a default block and in `[env.production]`:

| Binding / var | Kind | Value in the default block | Value in `[env.production]` |
|---|---|---|---|
| `DB` | D1 | database `spotclm-academy-dev` | database `spotclm-admin` |
| `ASSETS_BUCKET` | R2 | bucket `spotclm-assets` | bucket `spotclm-assets` |
| `ENQUIRY_KV` | KV | a namespace | **the same namespace id** as the default block |
| `AI` | Workers AI | yes | yes |
| `ENV` | var | `development` | `production` |
| `CF_ACCESS_TEAM_DOMAIN` | var | the Access team domain | the same domain |
| `RESEND_TO_EMAIL`, `RESEND_FROM_EMAIL` | var | the info mailbox | the same |

Secrets named in comments, to be set with `wrangler pages secret put`: `RESEND_API_KEY`, `TAWK_WEBHOOK_SECRET`, `ADMIN_JWT_AUDIENCE` (the Access audience tag), `ACADEMY_JWT_SECRET`, `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET`, `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET`; others used in code include `CERTIFICATE_SECRET`, `KEYVAULT_MASTER_KEY` (studio only), `MODAL_JOBS_URL` / `MODAL_JOBS_TOKEN` (and `_2` to `_5`).

## Database migrations

- Files in `migrations/` are numbered `0001`..`0060` and applied **by hand**: `npx wrangler d1 execute <db> --remote --file migrations/<file>` (`deploy/README.md`). They are not applied by the Pages build.
- The school database gets every migration except those in `deploy/migrations.json` (`studioOnly`); `0037_video_workflow.sql` is "mixed" and is applied to both for now.
- Many files say "safe to run twice" (`IF NOT EXISTS`); the ones that add a column say "run once", because SQLite cannot add a column conditionally. Check before re-running.
- Because migrations are applied by hand, wrangler's history table is not a reliable record. The project owner reports that the studio database `spotclm-admin` has migrations 0024 to 0053 applied without being recorded; this was **not** re-checked here, and `wrangler d1 migrations list` was deliberately not used. The ERD's schema was instead compared with the live dev database table by table and column by column ([ERD](database/erd.md#what-was-and-was-not-verified)).
- Never apply a migration or write to a database as part of documentation work, and never run any command against the production account.

## Modal workers (the AI engine)

Three GitHub workflows, all about Modal (`.github/workflows/`):

| Workflow | When | What |
|---|---|---|
| `deploy-modal.yml` "Deploy video worker to Modal" | push to `main` that changes `oracle-runner/**`, or by hand | Runs the engine tests, then deploys to every workspace with a stored Modal token, one at a time, stopping at the first failure. |
| `check-modal-versions.yml` | daily 06:17 UTC, or by hand | Compares each workspace's deployed build (`GET <wake address>/version`) with the site's, starts a deploy if one is behind, and fails so GitHub notifies. |
| `modal-billing.yml` "Read Modal spend" | hourly (minute 7), or by hand | Reads real spend per workspace and posts it to the site (`academy_modal_billing`). |

They need four repository secrets (once, not per workspace): `ACADEMY_ADMIN_BASE_URL`, `ACADEMY_SERVICE_API_KEY`, `CF_ACCESS_CLIENT_ID`, `CF_ACCESS_CLIENT_SECRET`. Per-workspace tokens are asked of the site at run time and stored encrypted in `academy_modal_workspaces`. Details and the manual route (`scripts/deploy-modal-all.ps1`): [AI engine](ai-engine.md#run-on-choosing-the-modal-account) and `oracle-runner/docs/modal-accounts.md`.

## Open items

These are things the repository does not settle. They are listed so nobody builds on a guess.

1. **Which environment name is which account.** `wrangler.toml` labels its default block "DEV" and its `[env.production]` block "PROD". A read-only query run with `--env production` for the database `spotclm-admin` (after `wrangler whoami`) reached the account whose id starts `4bffca0f`, which is the dev account named by the project owner. So `--env production` in this file does not by itself mean the production account, and the studio database `spotclm-admin` is reached through it. Which block, token and account each deployment uses is not resolved here and should be confirmed with the production owner before any deployment is documented or run.
2. **Where the school's database and Pages project are configured.** The production school's D1, KV and Pages project are not described by any file in the repo (`deploy:prod` is disabled and no school deploy configuration exists). Not documented.
3. **Stale comments.** The `wrangler.toml` header comments describe the default block as an individual's own account and the production block as a "new" account; they may be out of date.
4. **Migration history.** Hand-applied migrations leave the history table incomplete (see above). Whether to record them, and how, is undecided.
5. **Pages project name.** `deploy:dev` deploys to a Pages project named `spotclm-academy` on branch `main`; the script comment calls it the dev Pages project. Whether a project of that name also exists on the production account was not checked.
6. **Shared KV namespace id.** Both blocks of `wrangler.toml` give `ENQUIRY_KV` the same namespace id. Whether that is intended, and which account that namespace belongs to, is not settled by the file (KV holds rate-limit counters and password-reset tokens).
7. **Production key vault.** A production `KEYVAULT_MASTER_KEY` must exist before any key is stored there; whether it does is not visible from the repo.

## What was not verified

Everything above is read from files. No deploy, migration, secret or workflow was run, and the GitHub repository settings (branch protection, repository secrets, required checks) were not inspected.
