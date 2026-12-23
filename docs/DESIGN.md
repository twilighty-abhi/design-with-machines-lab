# Design language

Calm neutral surfaces, one accent (teal), Inter for text, JetBrains Mono for code and values. Visualizations
are the main attraction; chrome stays quiet. Tokens live in `web/src/index.css`.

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

## Interaction

All visualizations share stepper controls (reset, back, play/pause, next, speed) with keyboard support
(←/→ step, Space play, Home reset). Drag interactions always have a click/keyboard alternative.
