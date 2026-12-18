# SpotCLM Academy design system

Source: the frontend redesign plan, sections 4.1 to 4.6. The tokens live in `src/index.css` (`:root`, `.dark`, `@theme inline`). Dark mode is the `dark` class on `<html>`, toggled by `src/hooks/useTheme.ts`.

## Rules
- No raw hex in components. Use a token class (`bg-surface`, `text-muted`, `border-strong`, `text-link`, `bg-primary text-on-primary`).
- One solid primary button per view. The gradient (`Button variant="accent"`) is only for the hero CTA and the featured card.
- Colour never carries meaning alone: pair it with an icon or a word (selected chips show a check).
- Inter is the only sans font. The mono face is for code (`pre`, `code`, `kbd`) only. Prices, timers and scores use Inter with tabular figures (`tabular`, or `tabular-nums`).
- Smallest text is 12 px (`text-xs`). Phone inputs are 16 px.
- Sentence case on buttons. Uppercase only for short eyebrows.

## Colour tokens
| Token (utility) | Light | Dark | Use |
|---|---|---|---|
| bg | #F4F7FC | #070F22 | page |
| surface | #FFFFFF | #0E1A35 | cards, panels (in dark always with a `line` border) |
| surface-2 | #EEF3FA | #142446 | tinted sections, selected chips |
| raised | #FFFFFF | #142446 | menus, sheets |
| line | #D5DEEB | #2B3F66 | card edges, dividers (decorative) |
| strong (`border-strong`) | #7A8BA6 | #5A6F96 | inputs, search, checkboxes (3.4:1) |
| ink / body | #0B1222 / #314158 | #F3F6FB / #E6EDF7 | headings / text |
| muted | #5B6B82 | #A3B1C6 | secondary text and meta (5.4:1 / 7.9:1) |
| subtle | #5B6B82 | #8D9CB4 | tertiary text |
| primary / on-primary | #0A255C / #FFF | #38BDF8 / #061634 | primary button |
| link, focus | #0070B8 | #7DD3FC, ring #38BDF8 | links, focus ring |
| sky, cyan | #0091DC, #00B4FA | | fills and icons only, never text on light |
| success, warning, danger, xp (+ `-tint`) | #047857, #B45309, #B91C1C, #6D28D9 | #34D399, #FBBF24, #F87171, #C4B5FD | status |

## Type scale (size / line height)
`text-eyebrow` 12/16, `text-caption` 13/18, `text-small` 14/22, `text-base` 16/26, `text-body-lg` 18/30 (lesson reading, capped at 68ch), `text-h4` 20/28, `text-h3` 24/32, `text-h2` 30/38, `text-h1` 36/44, `text-display` 48/56. Headings use -0.02em tracking.

## Components
- Button (`src/components/Button.tsx`): variants primary, secondary, ghost, accent, danger; sizes sm 32, md 40, lg 48.
- Inputs: 44 px tall, `border-strong` edge, 2 px focus ring. Chips: 40 px tap area, selected = `surface-2` tint, primary text and border, check icon.

## How the student pages pick the tokens up
The student view (`.academy-ui`) still uses `slate-*` and `indigo-*` classes in many files. Those scales are re-pointed in `src/index.css` at the token values (slate-400/500 = muted, slate-200 = line, dark slate-900 = surface, and so on), so old classes already get the corrected contrast. New code should use the semantic classes.

## Left to migrate
- Tailwind's default palette is still on (`--color-*: initial;` not enabled). Turn it on once no component uses `slate-*`, `indigo-*`, `gray-*` and the other defaults directly.
- The admin app (outside `.academy-ui`) still uses the default palette and default radii.
- A few hero bands and the video overlay keep their own navy (`#0a255c`, `#0D1F4A`) on purpose: they stay navy in dark mode.
- The sort/layout controls and some inputs on non-catalogue pages still use `border-slate-*`; they pick up `border-strong` through the `.academy-ui` form rule.
- Inter is loaded from Google Fonts in `index.html`; self-hosting (`@fontsource-variable/inter`) is a follow-up.
