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

## Adding another account

Deploy the three apps in that Modal workspace, then set `MODAL_JOBS_URL_n` and `MODAL_JOBS_TOKEN_n` on the Pages project. It appears in every
dropdown at the next page load.

## Deploying to every workspace automatically

Pushing a change under `oracle-runner/` to main runs `.github/workflows/deploy-modal.yml`: the engine tests first, then a deploy to each
workspace one after another (the first workspace must succeed before the next starts). You can also run it by hand from the Actions tab.

To add a workspace (the owner of that Modal workspace does steps 1 and 2):

1. In their Modal workspace, create an API token (Settings, API tokens). It has full control of the workspace, so create it only for this,
   and never paste it in chat, a file or a commit. Prefer a token made for deploying only, and rotate it when anyone who knew it leaves
   (create a new one, update the two secrets, delete the old token).
2. In the GitHub repository, Settings, Secrets and variables, Actions, add two repository secrets named after the workspace in upper
   case with `-` written as `_`: `MODAL_TOKEN_ID_<NAME>` and `MODAL_TOKEN_SECRET_<NAME>`. For `satyamraj620` they are
   `MODAL_TOKEN_ID_SATYAMRAJ620` and `MODAL_TOKEN_SECRET_SATYAMRAJ620`.
3. Add the workspace name to the repository variable `MODAL_WORKSPACES` (names separated by commas, for example `satyamraj620,adiroy12266`).
   The name is the first part of the worker's wake address and is what the worker uses as its account. This is a GitHub setting, not a code
   change, so nothing needs to be committed or pushed to add a workspace.
4. Add its wake address to the repository variable `MODAL_WAKE_URLS` (a variable, not a secret; comma separated) so the daily check covers it.

The deploy sets `DEPLOY_SHA` (the commit) in the image. `GET <wake address>/version` returns `{"sha", "account"}` and needs no token.
`node scripts/check-modal-versions.mjs <address> ...` compares each worker with main; the daily workflow `check-modal-versions.yml` runs it
and fails (GitHub notifies) when a workspace is behind. A worker deployed before this existed reports no commit and counts as behind until
it is deployed once more.

From this machine instead: `powershell -File scripts/deploy-modal-all.ps1 -Profiles satyamraj620,adiroy12266` deploys with each Modal
profile in turn and prints a pass or fail table (it never reads or prints a token).
