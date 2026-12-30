# Design language

Calm neutral surfaces, one accent (teal), Inter for text, JetBrains Mono for code and values. Visualizations
are the main attraction; chrome stays quiet. Tokens live in `web/src/index.css`.

## Built for fast learning

The interface has one job: get the learner to the next idea with as little friction as possible.

- **One obvious next step.** The side menu opens with a *Continue* card (the recommended lesson and progress
  through its level). Navigation is grouped by intent: *Learn*, *Practice*, *Look up*.
- **Comfortable reading.** Lesson prose (`.md` in `index.css`) is 17px at 1.72 line height, capped near 68
  characters per line. The text-size control in the header (or `+` / `-`) scales the whole app; the setting
  is stored per browser in `components/prefs.ts`, separate from learning progress.
- **Focus mode** (`f`) hides the side menu. A reading-progress bar sits under the header on lesson pages.
- **Keyboard first.** `/` search, `[` `]` previous and next lesson, `g` then a letter to jump, `?` lists
  every shortcut. Shortcuts never fire while typing or while a dialog is open.
- **Feedback teaches.** Quiz answers show a labelled *Why* after a correct answer or a second try; a strip
  above the questions shows which are solved, attempted or open.
- **Code that points.** In a walkthrough the active lines get a tint and a left bar and the rest dim.
  Code blocks can wrap long lines.

## Tokens

All colours are CSS custom properties in `index.css`, exposed to Tailwind as `--color-*`. Visualizations and
labs read them directly, so **never rename a token**; add a new one instead.

| Token | Use |
|---|---|
| `bg`, `surface`, `surface-2`, `line` | page, cards, insets, borders |
| `ink`, `ink-2`, `ink-3` | headings, body, quiet text (`ink-3` still meets 4.5:1 on `bg`) |
| `accent`, `accent-soft` | the one accent, as a fill and as a tint |
| `accent-ink` | accent used as **text** (darker in light mode for contrast) |
| `on-accent` | text on an accent, ok or err fill |
| `shadow-card`, `shadow-pop` | resting cards; dialogs and drawers |

Shared primitives live in `components/ui.tsx` (`Card`, `Button`, `ButtonLink`, `Pill`, `Callout`, `Kbd`,
`PageHeader`, `ProgressBar`, `StatusDot`, `Empty`) and `components/icons.tsx` (stroke icons, always paired
with a label). A Markdown quote that starts with a word such as *Note*, *Tip*, *Warning* or *Key idea*
renders as a `Callout` with a matching icon and label.

## Entities — same color + shape everywhere

| Entity | Token | Shape |
|---|---|---|
| Variable / value | `--e-var` blue | rounded rectangle |
| Pointer / reference | `--e-ptr` violet | arrow from a hollow dot |
| Function / stack frame | `--e-func` amber | rectangle with header bar |
| Heap object | `--e-heap` grey | dashed-outline rectangle |
| Goroutine | `--e-gor` green | lane with circle head |
| Channel | `--e-chan` teal | pipe with slots |
| Mutex / sync | `--e-lock` orange | padlock square |
| Interface | `--e-iface` pink | notched "socket" card |
| HTTP request/response | `--e-req` orange-red | pill / envelope |
| Database / connection | `--e-db` indigo | cylinder |

Infrastructure scenarios reuse the palette, always with a glyph: workload/pod → goroutine green, network →
channel teal, control plane → function amber, state/storage → DB indigo, image/artifact → heap grey; requests
in architecture flows use the request color with a REQ (filled) / RES (outlined) pill.

Color is never the only signal: every state also has a text label, icon or pattern (e.g. goroutine
states: solid = running, hollow = runnable, hatched = blocked, dotted = sleeping, ✕ = killed).

## Fidelity

Every visualization shows a badge: **Exact Go behavior** (values/messages match real Go, verified against
the pinned toolchain) or **Conceptual model** (simplified; assumptions listed in a collapsible note).
Code that runs is labeled **Runs real Go**; nothing simulated is ever presented as execution.

## Motion

Animation only to show change (a value moving through a channel, an arrow re-pointing, a frame pushed).
Respects `prefers-reduced-motion` and the in-app *Reduce motion* setting (instant transitions, steps still work).
Exception: architecture diagrams and story scenes show continuous, illustrative request traffic (labelled as a
model; off under reduced motion).

How motion is built (DECISIONS.md D-028): time-based and interruptible (a new step continues from the current
position and speed, never restarts from rest), one animation loop writing to the DOM directly (no React render
per frame), labels de-collided at runtime, and layout around animated content reserves space so changing
numbers never move the scene. Shared primitives: `web/src/viz/motion.tsx`; scenes: `web/src/viz/scene/engine.ts`.

## Interaction

All visualizations share stepper controls (reset, back, play/pause, next, speed) with keyboard support
(←/→ step, Space play, Home reset). Drag interactions always have a click/keyboard alternative.
