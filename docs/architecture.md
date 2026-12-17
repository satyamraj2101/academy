# Architecture overview

SpotCLM Academy is a course platform with a separate studio for making the courses. One repository builds two sites ("the studio" and "the school"), one Cloudflare back end per site, and a video/AI engine that runs outside Cloudflare.

> Scope and honesty: this page describes how the repository is put together, from the code, `wrangler.toml`, `deploy/` and the READMEs. Things that live only in a dashboard (Cloudflare Access policies, Modal secrets, DNS) are named but not described, because they cannot be seen from the code. See [what was not verified](#what-was-not-verified).

## The pieces

```mermaid
flowchart LR
  subgraph Browser
    SPA["React single-page app<br/>learner screens + /admin studio screens"]
  end
  subgraph CF["Cloudflare (Pages project per site)"]
    FN["Pages Functions<br/>functions/api/**"]
    D1[("D1 database<br/>binding DB")]
    R2[("R2 bucket<br/>binding ASSETS_BUCKET")]
    KV[("KV namespace<br/>binding ENQUIRY_KV")]
    WAI["Workers AI<br/>binding AI"]
    ACC["Cloudflare Access<br/>(sign-in for /api/admin)"]
  end
  subgraph Engine["AI and video engine (outside Cloudflare)"]
    MODAL["Modal app<br/>oracle-runner/cloud/modal_app.py"]
    ORA["oracle-runner/src<br/>job runner, AI router, video renderer"]
  end
  MCP["MCP server / connector<br/>mcp-server, mcp-remote"]
  EXT["Stripe, Razorpay, Resend,<br/>Tawk.to, AI providers"]

  SPA -->|"/api/academy/*  learner token"| FN
  SPA -->|"/api/admin/*  via Access"| ACC --> FN
  FN --> D1
  FN --> R2
  FN --> KV
  FN --> WAI
  FN <--> EXT
  MODAL -->|"outbound HTTPS, service key"| FN
  ORA -->|"outbound HTTPS, service key"| FN
  MCP -->|"admin API"| FN
```

| Piece | Where in the repo | What it does |
|---|---|---|
| Front end | [`src/`](../src), entry `src/main.tsx`, routes in `src/App.tsx` | React 19 + React Router 7 + Vite 6 + Tailwind 4 + TanStack Query. Learner pages under `src/pages/academy`, instructor pages under `src/pages/instructor`, and the whole studio under `/admin/*` (`src/admin`, `AdminApp.tsx`). Built to static files and served by Cloudflare Pages. |
| Back end | [`functions/api/`](../functions/api) | Cloudflare Pages Functions: one file per route, path = URL. About 160 routes. See the [API reference](api-reference.md). |
| Database | [`migrations/`](../migrations), binding `DB` | D1 (SQLite). Schema in the [ERD](database/erd.md). Migrations are applied by hand with `wrangler d1 execute`, not by the Pages build. |
| Files | R2 bucket `spotclm-assets`, binding `ASSETS_BUCKET` | Uploaded files, instructor assets, discovery resources, video and audio output. Served through `/api/assets/*` and `/api/academy/media/*`. |
| Key/value | KV namespace, binding `ENQUIRY_KV` | Short-lived state: rate limits (login, the learner "ask" helper) and password-reset tokens (`auth/login.ts`, `ai/ask.ts`, `auth/forgot-password.ts`). |
| Workers AI | binding `AI` | Small in-house AI calls (the learner "ask" helper, the prompt improver, discovery text). The heavy authoring and video work does not run here. |
| Sign-in for staff | Cloudflare Access | Fronts `/admin` and `/api/admin`. The function checks the Access JWT again (`verifyAccessJwt.ts`) and maps the email to a row in `admin_users`. |
| Sign-in for learners | `functions/api/academy/auth/` | Email + password, HS256 token (`ACADEMY_JWT_SECRET`), refresh tokens in `academy_refresh_tokens`, optional TOTP. |
| AI and video engine | [`oracle-runner/`](../oracle-runner) | See below. |
| MCP connector | [`mcp-server/`](../mcp-server), [`mcp-remote/`](../mcp-remote) | Lets Claude build and manage courses on the studio by calling the admin API. `mcp-remote` is the hosted connector (its own Worker config, `wrangler.jsonc`). |
| Express server | [`server.ts`](../server.ts), `npm run build`/`start` | A Node server (Express + Vite middleware + Gemini) from the original app template. The Cloudflare Pages build (`build:pages`) does not use it. |

## Studio and school

The same code is built twice (full detail: [`deploy/README.md`](../deploy/README.md)):

| | **Studio** (dev account) | **School** (prod account) |
|---|---|---|
| For | Making, checking and improving courses | Students learning and paying |
| Front end | Everything, including `/admin` authoring screens | Same app with the authoring screens removed at build time (`__TARGET__ === 'school'`) |
| Functions | `studio` and `both` files | `school` and `both` files; `name.school.ts` replaces `name.ts` where the school needs a narrower version |
| Database | Every migration | Every migration except the "studio only" ones in `deploy/migrations.json` |
| AI engine | Uses it (job queue, keys, Modal) | Has none of it |

Courses move from studio to school as a **publish package**: the studio builds a locked snapshot (`academy_publish_packages`, `direction = out`), sends it, and the school stores it (`direction = in`), reviews it and makes it live. Guard rails: `npm run check:split` fails if a file has no studio/school rule, if school code imports a studio file, or if school code names a studio-only table; `npm run stage:school` additionally scans the built school bundle for studio endpoints and secret names. `deploy:prod` is deliberately disabled until the promotion plan is approved.

## How a course gets made (the AI path)

1. A creator writes a **discovery** (the course plan) in the studio; changes to the plan wait for an admin's approval (`academy_plan_changes`).
2. A request to write or render something becomes a row in `academy_ai_jobs` (the function returns in a few milliseconds).
3. The **runner** (`oracle-runner/src`, or a Modal worker from `oracle-runner/cloud/modal_app.py`) polls the admin API with a service key (`Bearer sk_...`, stored hashed in `service_api_keys`), claims a job with a lease, does the work, and reports progress back. Only outbound HTTPS: no inbound port or tunnel. If the runner is down, jobs wait.
4. The runner routes each AI step through `src/ai.mjs` by role to Gemini, Anthropic, OpenAI-compatible hosts or Workers AI, with retries and fall-through; quota is tracked in `academy_ai_quota` and `academy_ai_usage_daily`, and keys entered on the AI Engine page are stored encrypted in `academy_ai_keys`.
5. Lesson text is saved into `academy_lessons` / `academy_lesson_sections`. For video: script (`academy_video_drafts`) → human review → render (scenes rendered in parallel on Modal, cached by content hash) → publish into the lesson as an `interactive_video` section.

## Environments

| Environment | Cloudflare account | Database | How it is deployed |
|---|---|---|---|
| Studio (dev) | The dev account, id starts `4bffca0f` | `spotclm-admin` | `npm run deploy:dev` (stages `.deploy/studio` and deploys it) |
| School (prod) | Satyam's production account | Its own D1 | **Not deployable from here**: `npm run deploy:prod` is disabled |

Two things in `wrangler.toml` look odd and are worth knowing: the file's default environment is labelled "dev" and binds a D1 named `spotclm-academy-dev`, while `[env.production]` binds `spotclm-admin`; and a read-only query with `--env production` reached the dev account (id starting `4bffca0f`), so the studio database is the one named `spotclm-admin` there. Which environment name maps to which account is a convention to confirm before any deployment doc is written.

Secrets (Resend, Stripe, Razorpay, JWT secrets, the key-vault master key, Access audience) are set per environment with `wrangler pages secret put`; none is in the repository.

## What was not verified

- Cloudflare Access applications and policies, Pages project settings, DNS, Modal secrets and apps, and the Oracle VM are not visible from the repository, so how they are configured is not described.
- The KV usage line comes from three files that use `ENQUIRY_KV` (login, ask, forgot-password); other uses were not searched for.
- The Express `server.ts` is described from its imports only; whether anything still runs it was not checked.
- The route count (about 160) is from the [API reference](api-reference.md), which is generated from the source tree.
