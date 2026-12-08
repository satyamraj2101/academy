# Two builds from one repository: studio and school

The **studio** is the dev account: where courses are made, checked and improved. The **school** is the prod account: where students learn and pay. They are built from this one repository, but each build contains only what it needs. Nothing is hidden in prod; the authoring screens, endpoints and tables are simply not there. Background: `PRODUCTION_PLAN.md` part 2b.

## Commands

| Command | What it does |
|---|---|
| `npm run check:split` | Lists anything wrong with the split. Exit code 1 if there is. Fast, no build. |
| `npm run stage:studio` | Builds the studio into `.deploy/studio` (front end, only its function files, `wrangler.toml`). |
| `npm run stage:school` | Same for the school, then scans the built front end and the school functions for any studio endpoint, screen or secret name. Fails if it finds one. |
| `npm run deploy:dev` | Stages the studio and deploys it to the dev Pages project from inside `.deploy/studio`. |
| `npm run deploy:prod` | Disabled until the promotion plan is approved (ISS-009). The school stage refuses to deploy for the same reason. |

`.deploy/` is not committed. Tests run as the studio by default; `APP_TARGET=school` switches the front-end constant.

## How a file is placed

- **Front end.** `__TARGET__` (`'studio'` or `'school'`) is set by `vite.config.ts` and replaced with a literal at build time, so code behind `__TARGET__ === 'studio'` is removed from the school bundle. Use it for imports, routes and menu items. Declared in `src/target.d.ts`.
- **Functions.** `deploy/targets.json` has ordered rules (first match wins) that give every file under `functions/` one of `studio`, `school` or `both`. A file no rule covers fails the check.
- **A different file at the same address.** `name.school.ts` is the school's own version of `name.ts`: when the school is staged it is copied over `name.ts`, and the studio never sees it. Example: `courses.school.ts` lets the school list courses and change only price, live state and the certificate switch, while `courses.ts` (studio) edits everything. `name.studio.ts` works the same way.
- **Imports.** The check follows imports, so a file in the school build that reaches a studio file, even through a shared helper, fails. Fix it by moving the shared part into a file both can use (see `functions/api/academy/_feedbackRules.ts`).
- **Database.** `deploy/migrations.json` lists the migrations the school database does not get. The files are not moved, because they are applied by hand with `npx wrangler d1 execute <db> --remote --file migrations/<file>`. The check fails if school code mentions a table only a studio migration creates. `0037_video_workflow.sql` is mixed (one shared table, two studio tables) and is applied in both for now.

## Adding a new endpoint or screen

1. Add the file. If no rule covers it, `check:split` tells you; add a rule with a one-line reason.
2. If it is authoring or AI engine work, make it `studio`. If the school needs it, `both`. If only the school needs it, name the rule `school`.
3. A new studio screen goes in `AdminApp.tsx` the way the others do: imported only when `__TARGET__ === 'studio'`, and its menu entry in `AdminLayout.tsx` the same way.
4. Run `npm run check:split`, then `npm run stage:school` before opening a pull request that touches the admin.

## Decisions taken in step 1 that can be changed

- The whole **instructor** area (student-facing instructor pages, `api/academy/instructor/*`, Instructor Apps in the admin) is studio only for now, because instructors author courses.
- **Learner feedback inbox** (`content-feedback.ts`) is studio only until the prod inbox is built (ISS-069 group B). Students can still send feedback in the school build.
- The school admin has **no way to create a course or edit its text**. Courses arrive from the studio (Publish to production, ISS-068).
