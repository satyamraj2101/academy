# Aditya: make your Modal workspace work (one step)

**Give this file to your Claude Code and say:** "Read `ADITYA_MODAL_WORKSPACE_STEP.md` and do it. Report what you saw at each check. Do not print secret values."

## Why
The dev site wakes **both** Modal workspaces (Satyam's `satyamraj620` and yours `adiroy12266`). Your workspace has an older `academy-video` app and **no voice apps**, so when it takes a video render it fails in about 10 seconds with:

`Lookup failed for Function 'speak' from the 'academy-studio-tts' app ... App 'academy-studio-tts' not found in environment 'main'`

Two renders of "What is a contract" failed this way on 2026-12-06. Satyam's workspace already has everything.

## Before you start
1. `git pull origin main` (you need commit `f3fdb60` or newer; it contains the worker guard and the new voice code).
2. `cd oracle-runner` and check you are in **your** workspace: `python -m modal profile current` must show `adiroy12266`. If it shows anything else, run `python -m modal profile activate adiroy12266` (or `python -m modal token new` to sign in). Never deploy while another workspace is active.
3. Check the secrets exist in your workspace: `python -m modal secret list`. You need **`academy-cloud`** and **`academy-llm`**. They hold the Academy address, the service API key, the Cloudflare Access token and `MODAL_JOBS_TOKEN` (the same names as in Satyam's). **If either is missing, stop and ask Satyam.** Do not invent values and do not print them.

## Do
```powershell
cd oracle-runner
python -X utf8 -m modal deploy cloud/studio_tts.py
python -X utf8 -m modal deploy cloud/studio_tts_lang.py
python -X utf8 -m modal deploy cloud/modal_app.py
python -X utf8 -m modal app list
```
Deploy the two voice apps **first**, then `modal_app.py`.

## Check (all three must be true)
- `app list` shows `academy-video`, `academy-studio-tts` and `academy-studio-tts-lang`, each `deployed`.
- Open the logs of `academy-video` (Modal dashboard, or `python -m modal app logs academy-video`). The lines `academy-studio-tts is not deployed in this workspace` and `academy-studio-tts-lang is not deployed in this workspace` must **not** appear. (They are printed by the new guard when a voice app is missing; they show the guard works, but they mean the deploy of that app did not succeed.)
- The first deploy of `studio_tts_lang.py` builds a GPU image with `chatterbox-tts 0.1.7` and can take several minutes. If the build fails, copy the last 20 lines of the error and give them to Satyam.

## Then
1. Tell Satyam the three app ids from `app list` so he can tick ISS-064 in the tracker (Google Sheet `1AzQUoIIm2T3qQURruJ1Z6oq7gvnFjViZ_QRsbH0mOPY`, Tracker tab, row 75), or update that row yourself: status `Done`, note what you checked.
2. **Do not queue or approve any video** as a test. Satyam will render one lesson himself once both workspaces are ready (a render costs about $0.62 of Modal credit).

## Rules
Dev only. Never print or commit keys, tokens or `.env` files. If anything here does not match what you see, stop and ask instead of guessing.
