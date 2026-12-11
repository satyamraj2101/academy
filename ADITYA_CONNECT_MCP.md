# Connecting Claude to the Academy MCP server (for Aditya and Aditya's Claude)

Written 2026-12-11 by Satyam's Claude. Read this top to bottom before doing anything. **Do not put any key, token or secret into a chat, a commit, a file in the repository or a screenshot.**

## What you are connecting to

An MCP server that lets Claude build and manage courses on the **studio** (the dev site, `https://spotclm-academy.pages.dev`). 123 tools: plans, courses, modules, lessons and blocks, quizzes, assignments, templates, learning paths, prerequisites, file upload, video scripts and languages, merging and splitting lessons, learner feedback, grading, coupons, notifications, zip in and out, checks. 47 only read, 15 are destructive and refuse without `confirm: true`.

It works on the studio only. It cannot see or change API keys, payments, refunds or student credit, cannot delete a course, and cannot publish to production.

There are two ways to connect. **Use Path A today. Path B is for later** (Satyam has to finish one setup step first, and he will tell you).

| | Path A: on your computer | Path B: the online connector |
|---|---|---|
| Works today | yes | not yet, waiting for Satyam's Cloudflare step |
| Who you act as | the service key you were given (shown in the audit log as that key) | you, by your own admin login |
| Files | reads and writes files on your computer | web addresses only |
| Where it is configured | Claude Code or the Claude desktop file | Claude Settings > Connectors |

---

## Path A: run it on your computer

### A1. Get the code

```powershell
cd <your repository folder>
git fetch origin
git switch main
git pull
```

Check that `mcp-server/src/tools/content.ts` exists. If it does not, `main` does not have the new server yet: tell Satyam, he has to push it.

### A2. Build it

Needs Node 20 or newer.

```powershell
cd mcp-server
npm install
npm run build
```

`mcp-server/dist/index.js` must exist afterwards. Rebuild after every `git pull` that touches `mcp-server/`.

### A3. Get your three values from Satyam, privately

Ask Satyam to send these **outside any chat that is stored or shared with Claude** (a password manager, or in person):

1. **A service key for you** (`sk_...`). Satyam creates it on the admin's **Service Keys** page with the label "Aditya", permissions `academy`. It is shown once. It must be your own key, not Satyam's, so it can be revoked on its own.
2. **The Cloudflare Access client id** and
3. **the Cloudflare Access client secret.** The dev site is behind Cloudflare Access; a program can only get in with this service token.

Store them in a file **outside the repository**, for example `C:\Users\<you>\academy-mcp.env`:

```
ACADEMY_SERVICE_API_KEY=sk_...
CF_ACCESS_CLIENT_ID=...
CF_ACCESS_CLIENT_SECRET=...
ACADEMY_ADMIN_BASE_URL=https://spotclm-academy.pages.dev/api/admin
```

> **Rule for Claude:** never open, print, quote or summarise that file. The commands below read it without showing it.

### A4. Tell Claude about the server

**Claude Code** (one command, PowerShell; change the two paths):

```powershell
$repo = "C:\path\to\your\repository"; $e = @{}; Get-Content "C:\Users\<you>\academy-mcp.env" | ForEach-Object { $l = $_.TrimStart([char]0xFEFF).Trim(); if ($l -match '^([A-Z_]+)=(.*)$') { $e[$Matches[1]] = $Matches[2].Trim('"') } }; claude mcp add spotclm-academy --scope user -e "ACADEMY_SERVICE_API_KEY=$($e['ACADEMY_SERVICE_API_KEY'])" -e "CF_ACCESS_CLIENT_ID=$($e['CF_ACCESS_CLIENT_ID'])" -e "CF_ACCESS_CLIENT_SECRET=$($e['CF_ACCESS_CLIENT_SECRET'])" -e "ACADEMY_ADMIN_BASE_URL=$($e['ACADEMY_ADMIN_BASE_URL'])" -- node "$repo\mcp-server\dist\index.js"
```

Then `claude mcp list` must show `spotclm-academy` as connected. **Start a new session** afterwards: a server added mid-conversation is not picked up.

**Claude desktop app** (`%APPDATA%\Claude\claude_desktop_config.json`): add under `mcpServers`:

```json
"spotclm-academy": {
  "command": "node",
  "args": ["C:\\path\\to\\your\\repository\\mcp-server\\dist\\index.js"],
  "env": { "ACADEMY_SERVICE_API_KEY": "...", "CF_ACCESS_CLIENT_ID": "...", "CF_ACCESS_CLIENT_SECRET": "...", "ACADEMY_ADMIN_BASE_URL": "https://spotclm-academy.pages.dev/api/admin" }
}
```

Keep the other keys in that file. Back it up first. Fully quit the app (tray icon > Quit) and reopen it.

### A5. Check it works

In a new chat ask:

1. "List your Academy tools." You should see **123** (counts differ only if `main` has moved on).
2. "List the courses." You should see real courses, not an error.
3. "Read the Academy guide." It should describe plans, courses, lessons and the order to build in.

Optional, but only after telling Satyam: `cd mcp-server; npm run test:live` builds a throwaway course on the dev site and checks 66 things. It leaves unpublished courses named `[MCP TEST] ...` that someone has to delete in the admin, so do not run it casually.

---

## Path B: the online connector (when Satyam says it is ready)

Satyam is finishing one Cloudflare step (a sign-in application). When he confirms, you do **not** need a key, a token or a build.

1. Check that you are an **active admin with the academy permission** in the admin panel, and that you can open the admin panel at all (the connector uses the same login). If not, ask Satyam to add you.
2. In Claude: **Settings > Connectors > Add custom connector.**
   - Name: `SpotCLM Academy`
   - Address: `https://spotclm-academy-mcp.aroy86606.workers.dev/mcp`
3. Connect. A page asks whether the app may work on the Academy as you: choose **Continue and sign in**, log in with your usual admin login.
4. Ask "List your Academy tools." and "List the courses."

Everything it does is recorded under **your** email in the admin audit log, with **your** permissions. To disconnect, remove the connector in Claude.

If sign-in ends with "No access to courses": you are not an active admin with the academy permission, or Access does not include you. If it ends with an error page right after the login, tell Satyam what the page says (it is a setup problem on his side, not yours).

You can have both paths connected. Use one at a time in a given chat; two servers with the same tool names confuse the assistant, so give them different names if you keep both.

---

## Rules for Aditya's Claude once connected

1. **Start with `get_academy_guide`**, and `get_course_overview` for any course you have not seen. Build in the order the guide gives.
2. **Drafts first.** Never publish a course, never approve a video script (it starts a render and spends Modal credit), never send a notification (it cannot be recalled), and never delete anything unless the person you work for asked for exactly that, in this conversation.
3. **Destructive tools need `confirm: true`.** Do not add it on your own. Say what will be lost, wait for a yes, then set it. `merge_lessons` also needs `accept_learner_progress_loss: true` when learners have progress; ask first.
4. **Read back every change** (`get_lesson`, `get_quiz`, `check_course`) before saying it is done.
5. **Use only facts from the person's material.** Do not invent companies, prices, dates or clauses.
6. **Test on a throwaway course**, named `[TEST] ...`, and tell the person which one to delete. Courses cannot be deleted through the API.
7. **Never ask for, print or store a secret.** If a tool error mentions a key, report the error text, not the value.
8. **AI suggestion tools only suggest** (`suggest_text_edit`, `suggest_quiz_edit`). Apply a suggestion only when the person accepts it.
9. If something fails twice, stop and report the tool name, the arguments (without secrets) and the exact error. Do not retry in a loop and do not work around a refusal.

---

## When something does not work

| You see | Cause and fix |
|---|---|
| "The Academy connection is not set up" | a value is missing in A3/A4: the key, or only one of the two Access values |
| "The site asked for a login (Cloudflare Access)" | the Access client id and secret are missing, wrong, or this token is not in the Access policy: ask Satyam |
| "the service key is missing, wrong or revoked" | your key was revoked or mistyped: ask Satyam for a new one |
| "the key may not have the academy permission" | the key was made without `academy` |
| the tools list is empty or has fewer than expected | you did not restart the client after `claude mcp add` or after `npm run build` |
| `npm run build` fails | run `npm install` in `mcp-server` first; Node must be 20 or newer |
| a tool you expect is missing | `main` is behind: `git pull`, rebuild, restart |

## If you change the server

- Tools live in `mcp-server/src/tools/`. Add a tool with `tool({...})`: plain description, a zod input, `readOnly` or `destructive`.
- Run `npm test` from the repository root. `src/test/mcpTools.test.ts` fails if a tool calls an address the site does not answer, if a read-only tool writes, or if a destructive tool does not refuse without `confirm`.
- A new function file under `functions/` needs a rule in `deploy/targets.json`; run `npm run check:split` and `npm run stage:school` before opening a pull request.
- Work on a branch and open a pull request. Do not push to `main`.
- Documentation: `mcp-server/README.md`, `mcp-server/TESTING.md` (prompts to try), `mcp-remote/README.md` (the online connector).

## Please report back to Satyam

- Which path you used, and whether `List your Academy tools` showed the expected number.
- The result of "List the courses."
- Anything in this document that was wrong, unclear, or that you had to guess. Say which step.
