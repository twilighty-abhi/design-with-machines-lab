---
id: 53
title: "UI revamp: easier to read, faster to learn from"
status: merged
branch: ui/revamp
base: main
closes: []
merge_commit: 2e5baa2
---

## Summary
A presentation pass over the whole web app. No content, schema, route, store or server change; every token name is
kept (visualizations and labs read them). The aim is that a learner always sees the next step, reads comfortably,
and gets feedback that teaches.

## Changes
- **Shell** (`components/Layout.tsx`): navigation grouped by intent (Learn / Practice / Look up) with a *Continue*
  card (recommended lesson and progress through its level); header chips for reviews due, streak and XP; text-size
  control; focus mode; reading-progress bar on lesson pages; keyboard shortcuts (`/`, `[` `]`, `f`, `+` `-`,
  `g` + letter, `?` for the list). Shortcuts never fire while typing or while a dialog is open.
- **Tokens** (`index.css`): `ink-3` darkened to meet 4.5:1; new `accent-ink` (accent as text), `on-accent` (text on a
  fill), `shadow-card`, `shadow-pop`; `.md` reading styles and `.card` in the components layer; root font size
  scales with `html[data-text]`. No token renamed or removed.
- **Primitives** (`components/ui.tsx`): `Button`, `buttonClass`, `Pill`, `Callout`, `Kbd`, `PageHeader`, `cx`;
  existing exports keep their signatures. New `components/icons.tsx` (stroke icons) and `components/prefs.ts`
  (text size, focus, code wrap; stored per browser under `go-academy:ui-prefs`, separate from progress).
- **Lesson content**: `Markdown` uses `.md` typography and turns a quote that opens with Note / Tip / Warning /
  Key idea into a labelled `Callout`; `CodeBlock` gets line wrap, a left bar on marked lines and dims the rest;
  `Quiz` gets a progress strip, lettered options and a labelled *Why*.
- **Lesson page**: sections grouped into four stages (Understand, Code it, Practice, Wrap up) with a sticky stage
  rail, a contents list grouped by stage with quiz and exercise counts, a kicker under each heading, and a
  "30-second version" (the summary) under the objectives. New `components/lesson/LessonChrome.tsx`. Section ids and
  the DOM shape the smoke test selects (`#quiz > div > div`, `#exercise > div > div`) are unchanged.
- **Other pages**: dashboard opens with a Continue hero and a Today card; roadmap opens on the current level and
  module and folds each level's description into "About this level"; review, glossary, reference, search, settings,
  labs hub, projects and challenges get a `PageHeader` that says what to do, text states instead of colour-only
  states, and larger targets. Settings gains text size, focus mode and code wrap.
- `web/index.html`: applies the saved theme and text size before first paint.
- `docs/DESIGN.md`: new sections "Built for fast learning" and "Tokens".

## Outside the shell
- `pages/**`, `components/Playground.tsx`, `components/ExerciseCard.tsx`: class names and markup only, edited after
  merging `main` with the platform and race work. Lazy loading, `useGlossary`, `ContentPlan` and `RaceToggle` are
  kept as merged.
- Not touched: `viz/**`, `labs/**`, `pages/Gallery.tsx`, `content/**`, `types/**`, `lib/**`, `store/**`, `server/`,
  `web/scripts/`, `App.tsx`, `main.tsx`, `Editor.tsx`, `CodeEditor.tsx`.

## Verification
- `flock ../.tsc.lock npm run build` (tsc + bundle) after merging `main` at `7075ee1`: clean.
- `node scripts/gen-lesson-index.ts`: 487 lessons indexed, 0 problems (generated files not committed).
- `web/scripts/smoke.mjs` against a server built from this branch on port 8795: 33 PASS, 0 FAIL, no browser errors.
- Keyboard shortcuts exercised in a browser: on a lesson page, inside the architecture lab diagram (no shell
  shortcut fires) and while typing in the editor (none fires).
- Screenshots at 1360px (light) and 390px (dark) of every top-level page plus a lesson, a project and a
  challenge: no console errors and no horizontal overflow.
- Not run: `verify-content` (no content changed) and the server tests (no server change).

## Notes for the merge
- Branch contains two merges of `main` (after race, then after platform); no rebase.
- The visual gallery page was left alone, so it is the one page without the new header.
- Shell shortcuts and widgets: the architecture lab uses `f`, `+` and `-` on its diagram. Single-key shell
  shortcuts therefore fire only when focus is on the page body, a link or a plain button outside an `svg`, and
  never when the event was already handled (`defaultPrevented`), so diagram keys keep working.
