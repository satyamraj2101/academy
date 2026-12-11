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
