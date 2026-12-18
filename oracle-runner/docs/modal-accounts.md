# Choosing the Modal account for a job

Every screen that starts work on Modal has a **Run on** dropdown: the outline draft (discovery), writing a script, revising it, approving it
(which makes the video), making a video again, translating a video, making a language voice, and building a course from a prompt or document.
The dropdown lists every Modal account the site can wake and "Any account". The choice is remembered in the browser.

## How it works

- A site secret pair `MODAL_JOBS_URL` / `MODAL_JOBS_TOKEN` (and `_2` to `_5`) is one account. The account's name is the first part of its
  address: `https://satyamraj620--academy-video-web.modal.run/kick` is the account `satyamraj620`.
- A job started with an account gets `account` in its payload. Starting it wakes only that account's worker, and the claim step gives it
  only to a worker that says it runs in that account. Nobody else can take it, so it waits (queued) until that account's worker runs.
- A job with no account is taken by whichever account claims it first, as before.
- A worker knows its account from `ACADEMY_MODAL_ACCOUNT`, which `cloud/modal_app.py` sets in the image when you deploy (the active Modal
  profile, i.e. what `modal profile current` prints). Redeploy each account's app after this change, from the same checkout:
  `python -X utf8 -m modal deploy cloud/modal_app.py` with that account's profile active. If the profile name differs from the first part
  of the wake address, set `ACADEMY_MODAL_ACCOUNT` yourself before deploying.
- A worker that does not name its account (an older deploy, or a runner started by hand) takes only jobs with no account.

## Through Claude (MCP)

`list_modal_accounts` shows the names. `draft_plan_outline`, `write_video_script(s)`, `approve_video_script`, `add_video_language` and
`approve_video_language` take an optional `account`.

## Adding another account (all on the AI Engine page)

Open AI Engine, then the **Modal workspaces** tab, and fill in "Add a workspace or replace its tokens" (superadmin only). It works like adding an AI key:

- **Workspace name** and **wake address** (`https://<name>--academy-video-web.modal.run`; not a secret).
- **Wake token**: the `MODAL_JOBS_TOKEN` in that workspace's `academy-cloud` secret. It is how the site wakes the worker.
- **Modal token ID and secret** (optional, but needed for automatic deploys): the owner makes them in Modal, Settings, API tokens, and shares them
  through a password manager or one-time link. They give full control of that workspace, so make them for this alone and rotate them (make a new
  one, replace it here, delete the old in Modal) when anyone who knew them leaves.

Everything is stored encrypted under the site's `KEYVAULT_MASTER_KEY` (migration 0050), shown only as its last four characters, never sent back to a
browser. Saving tests the address at once. The workspace is then in every "Run on" list. Nothing is set on the Pages project or per workspace in GitHub.
"Replace tokens" and "Remove workspace" are in the row's Deploy panel. A workspace that is already a Pages setting (`MODAL_JOBS_URL_n`) can have a Modal
token stored here too; its wake address and token stay where they are.

## Deploying automatically

`.github/workflows/deploy-modal.yml` runs when `oracle-runner/` changes on main, or by hand (Actions tab, "Deploy video worker to Modal"). It runs the engine
tests, then deploys to every workspace that has a Modal token stored, one at a time, stopping at the first failure. For each workspace it:

1. asks the site for that workspace's tokens (they are masked in the log and never stored in GitHub),
2. creates the Modal secrets `academy-cloud` and `academy-llm` if they are missing (from the site address and service key, and the wake token above),
3. deploys the two voice apps, then the video app, so a brand new workspace comes up complete.

GitHub needs four repository secrets, **once, not per workspace**, so the workflow can ask the site: `ACADEMY_ADMIN_BASE_URL`, `ACADEMY_SERVICE_API_KEY`
(a service key with the academy permission), `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET`.

The worker reports its build: `GET <wake address>/version` returns `{"sha", "deployedAt", "account"}` and needs no token. The tab compares the build with
the one the site was built with ("Behind main"). A daily workflow (`check-modal-versions.yml`, 06:17 UTC) does the same check for every workspace, starts the
deploy if one is behind or was never deployed (a workspace added today is deployed by tomorrow's check at the latest, or at once by running the deploy
workflow), and fails so GitHub notifies you.

**Deploy at once from the page.** On the Modal workspaces tab, "Automatic deploys" holds one GitHub token (a superadmin enters it once). Make it on GitHub as a
fine-grained token for this repository only, with Actions set to Read and write; it can run workflows and nothing else. It is stored encrypted like the other
tokens and tested when saved. With it stored, saving a workspace that has a Modal token starts the deploy straight away, "Deploy all now" starts one on demand,
and the card shows the newest run (waiting, deploying, succeeded or failed, with a link to the log). Without it everything still works, but deploys wait for
the daily check or a push that changes the worker.

From this machine instead: `powershell -File scripts/deploy-modal-all.ps1 -Profiles satyamraj620,adiroy12266` deploys with each Modal profile in turn.
That script deploys only the video app; use the three commands in `ADITYA_MODAL_WORKSPACE_STEP.md` for a workspace that has no voice apps yet.
