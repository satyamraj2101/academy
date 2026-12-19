# Student UI audit: space and backdrop

Date 2026-12-19. Branch `claude/student-ui-space-82adc9` (starts from the fluid page frame of PR 65).
How: Vite on :3000 with the fake-data API in `scripts/ui-mock-api.mjs` (made-up learner, made-up courses, the real Redline engine with its invented company), screenshots by `scripts/ui-shots.mjs`.
Screens are half size, in `docs/screens/before/<page>-<width>-light.jpg`, for 1280, 1512, 1920 and 2560 px. Dark mode was looked at on the same pages at 1512.
No horizontal overflow was found at any of the four widths on any page.

## What is wrong everywhere

1. **The backdrop is almost nothing.** `body.academy-ui` paints three faint radial lights and a 44px grid that fades out after 34rem. Below the first screen the page is flat pale blue (`--bg`), so the long pages (home, catalogue, course) look unfinished and the side bands read as blank. `background-attachment: fixed` also repaints on every scroll and is known to stutter on phones.
2. **The header and the hero do not join.** The site bar is white, the navy band or hero card starts a few pixels below it, with a pale strip between them (visible on catalogue, certifications, help).
3. **Cards float on nothing.** The glass cards have almost no contrast against the flat page, so there is no layering: the sides, the gaps between cards and the area under short pages all look the same.
4. **The sidebar sits 40px inside the frame and is 236px wide, with 32 to 40px of gap before the content.** At 1512 it still looks pushed in. It scrolls away with the page header because it is only sticky inside its own grid cell (works, but the panel looks detached from the left edge).
5. **No right-hand use of space.** Anything that is a left column plus content leaves everything right of the content empty from about 1600px: the dashboard course grid (2 cards in a row of room for 4), wallet, leaderboard, peer reviews, settings.

## Page by page

| Page | 1280 | 1512 | 1920 | 2560 |
|---|---|---|---|---|
| Home (signed out) | Hero fine. Empty tail under "Who it's for" cards. | Same | Hero text column and the community diagram leave a wide gap; sections stop at 1780px so 2 bands of flat blue each side. | Same, bands about 390px each side. |
| Catalogue | 3 cards per row with filter sidebar, fine | 3 to 4 | 4 per row, filters rail at 170px, large empty bottom-left under the short rail | 5 columns would fit; stays 4 so 600px+ of flat page each side |
| Course page | Single column plus 22rem enrol card, OK | OK | Enrol card is the only element in the right column below the fold: the right 40% of the page below it is empty | Same |
| Dashboard | Good | Hero card fine; "My courses" grid 3 per row | Grid 4 per row but only 2 courses in a group: right half empty | 1400px content with 2 cards then nothing; no right rail |
| Dashboard certificates tab | Two sheets, fine | OK | Two sheets then empty | Empty right half |
| My learning (catalogue tab) | OK | OK | OK | Same flat sides |
| Certifications | Band and verify form OK | OK | Verify block and steps do not use the width | Same |
| Wallet | Cards stop at about 720px | Same | Content column 700px inside a 1400px column: right half empty | Same |
| Leaderboard | Table 700px | Same | Right half empty | Same |
| Peer reviews | Fine | Fine | Right half empty | Same |
| Settings | Form stretches to full column width at 1920 (900px inputs) | Same | Inputs too wide, no rail | Same |
| Help | Two columns | OK | OK | Same flat sides |
| Practice lobby | Missions grid stops at `max-w-6xl` (1152px), centred, flat sides | Same | 1152px content in a 1780 frame: 300px empty each side | Same |
| Redline desk | Paper plus 400px rail, good | Good | Good; sides flat | Same |
| Redline results | `max-w-6xl` | Same | Same | Same |
| Preview lesson | 1fr + 22rem | OK | OK | Right column short, rest empty |
| Lesson player | Full-height app layout; fine | Fine | Reading column centred | Same |
| Quiz | Centred card | Same | Same | Same |
| Checkout | Narrow centred on purpose | Same | Same | Same |
| Sign-in dialog | Centred dialog | Same | Same | Same |

## Weak spots to fix

- Backdrop (above), header to hero join, side bands.
- `PageBand` is a hard navy rectangle with no edge treatment, a different language from the dashboard hero card.
- Cards use three different looks: glass (`.glass`), plain `border-slate-200 bg-white` (wallet, leaderboard, peer reviews: glass is applied by a global rule) and hand-written shadows. Radius is mostly 16px but some are 12px or 24px.
- Empty states are a bare centred sentence in a card.
- Sidebar group labels are uppercase and tracked (`LEARN`, `COMMUNITY`).
- Dashboard right side has no use at 1600px and wider.

## After (verification, 2026-12-19)

- Screens: `docs/screens/after/` (light at 1280, 1512, 1920, 2560; dark at 1512 and 1920; phone 390 in both themes). No horizontal overflow on any page (the checkout grid at 390px overflowed by 12px and is fixed).
- Contrast, measured on the real rendered desk with the page content hidden (`scripts/ui-contrast.mjs`, content column): muted text #4f5f77 is 5.1:1 in light mode; in dark mode muted #A3B1C6 is at least 7.4:1 and subtle #8D9CB4 at least 5.8:1. Body text is 6.4:1 or better.
- Keyboard order on the dashboard at 1920 (`scripts/ui-a11y.mjs`): site bar, sidebar, content, rail. Every focused element in the first 45 tab stops shows a ring, in light and dark.
- Not verified: the real dev site (behind login). All screens use made-up data from `scripts/ui-mock-api.mjs`.

## Combined design (supersedes #72 and #74)

Two threads fixed the same problem. This branch (`claude/student-ui-combined`, from latest `main` plus #72 plus the `claude/project-thread-xrdh81` commits) keeps one system.

| Kept from the SpotCLM thread (#74) | Kept from the layout thread (#72) |
|---|---|
| Clean white light theme, solid white panels with a hairline | Sticky 248px sidebar at the frame edge |
| Pale SpotCLM band under the site bar with the contract-motif texture (`public/textures/*.svg`) | 320px right rail with real learner data, container-query columns |
| Navy footer, bolder h1 and h2 on the white page | Fluid frame (already in main via #65), 5-per-row grids at 1920 |
| Dark-mode blue lights and the motif repeat | Backdrop as scrolling layers, not fixed (no repaint on scroll, no phone jank) |
| More opaque glass panels (80% and 72%) so texture never competes with text | Soft navy side edges, one card radius, dashed empty states, ruled navy bands |
| | Checkout overflow fix, measured contrast, focus and keyboard-order checks |

Rules that fought, and the choice: both defined `body.academy-ui` background layers. #74's `background-attachment: fixed` lights and fixed `::after` texture were replaced by absolute layers on `::before` and `::after` (same look, scrolls with the page). #72's full-height ruled lines and navy wash were dropped in light mode (the white page plus band is cleaner, two textures would be busy) and the ruled lines stay only on the navy bands. One set of tokens: #72's darker muted text (`#4f5f77`) is kept because the band is tinted.

Contrast measured on the rendered backdrop (`scripts/ui-contrast.mjs`, content column, 390 to 2560): light muted 4.8:1 or better, body 7.6:1 or better; dark muted 5.6:1 or better, subtle 4.75:1 or better. Dark lights were softened once to get there. Keyboard order and focus rings re-checked (`scripts/ui-a11y.mjs`): site bar, sidebar, content, rail, a ring on every stop.

Screens: `docs/screens/aditya/` is #74's branch as it was, `docs/screens/after-72/` is #72, `docs/screens/after/` is the combined design.
