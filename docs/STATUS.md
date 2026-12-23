# Status

_Last updated: 2026-12-23_

## Spec 01 — Go academy

### Done (verified)
| Area | State | Verified by |
|---|---|---|
| Real Go execution | `server/`: go1.27.5 compile + run inside bubblewrap (no network, read-only root, private /tmp, rlimits, timeouts, output caps) | 29 Go tests incl. escape attempts (network, filesystem, env, fork/exec bombs, memory, floods) |
| Dashboard | completion, level, continue, streak + 12-week heatmap, active time, quiz accuracy, exercises, skill map (proficiency + self-rated confidence), revision list, badges, XP rank | browser smoke test |
| Roadmap | 7 levels, objectives/prereqs/criteria/projects, module dependency graph, expand/collapse, status per lesson, nothing locked | screenshots |
| Lesson engine | 13-section format, walkthrough stepper, playground, quizzes (MCQ / predict output / find the bug), exercises graded by real Go (output or `go test`), hints, solution gated behind an attempt, completion rule, confidence rating, bookmarks, revision flag, prev/next, TOC | smoke test |
| Visualizations | 13 kinds: exec, slice, bits, utf8, toolchain, expr, flow, map, interface, concurrency (12 scenarios), http, gc, db; gallery at /lab | slice growth 6031/6031 vs real Go; expr/flow/utf8 vs real Go; concurrency 6504 sim checks; compiler/panic texts copied from go1.27.5 |
| Content | **L1: 28/28 lessons**; L2: 8/50; L3–L7 structure + content plans | `verify-content`: 36 lessons, 0 failures; `check-links`: 246 URLs + anchors OK |
| Projects | 36 projects, milestones with task checklists, notes | smoke test |
| Search / glossary / reference | Ctrl K palette + /search; 210 terms; 8 reference sections | smoke test |
| Spaced repetition | SM-2-style intervals, due list, review sessions from lesson quizzes | manual |
| Persistence | localStorage (zustand), export/import JSON, reset | manual |
| Themes / a11y | light/dark/system, reduced motion, keyboard nav, skip link, labels, non-color cues | screenshots at 1280 / 390 px |

### Known gaps / next
1. **Levels 2–7 lesson content** (42 L2 lessons, then L3–L7) following each level's `contentPlan`.
   Priority: rest of L2 → L4 concurrency (visualizers already built) → L3 → L5 → L6 → L7.
2. Bundle: all content ships in the main chunk (~570 kB gzip). Split lesson bodies into lazily loaded chunks
   with a small generated index for search/stats.
3. Schema: allow several visuals per lesson (`visuals[]`); a `modules` visualizer (go.mod → MVS → cache → go.sum)
   for `l1-setup-modules`; `fix?: boolean` and scheduler GOMAXPROCS props for ConcurrencyViz.
4. Race detector lessons: `-race` needs cgo; this machine has no C compiler. Either install gcc for the runner
   or teach `-race` with recorded output.
5. Exec traces use frames to depict package/block scopes; add a dedicated scope panel to ExecViz.
6. CI: run `verify-content`, `check-links`, `go test`, `npm run build` on push (GitHub Actions).

## Spec 02 — System design track
Queued: starts after this milestone. See `docs/specs/02-system-design-extension.md` and DECISIONS D-012.
