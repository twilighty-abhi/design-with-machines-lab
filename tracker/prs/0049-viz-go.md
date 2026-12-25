---
id: 49
title: "Go-track visualizations requested by lesson authors"
status: merged
branch: content/viz-go
base: main
closes: [40]
merge_commit: 830dda2
---

## Summary
Builds the Go-track visualizations that lesson authors asked for (PR follow-ups and `docs/STATUS.md` "Next" item 3)
and uses each one in the lessons that asked for it. Every new viz has a fidelity badge, keyboard step controls
(StepControls + ←/→/Space/Home on the focused frame), light/dark tokens and reduced-motion handling, and a gallery
entry on `/lab`. Non-trivial model logic lives in pure TS files with node tests next to them.

New kinds are appended at the end of the `VizSpec` union in `types/viz.ts` and of the registry in `viz/index.tsx`.

### New kinds
| Kind | Files | Fidelity | What it shows |
|---|---|---|---|
| `modgraph` | `viz/ModGraphViz.tsx`, `viz/go/mvs.ts` (+test) | exact (MVS on the graph shown; pruning/exclude/replace not modeled) | Requirement graph, columns = module paths, BFS walk keeping the highest version per path, `go list -m all` build list, optional `go get` toggle. Presets `quote` (real rsc.io/quote go.mod data from proxy.golang.org), `basic` (Go Modules Reference example), `major` (`c` and `c/v2` side by side). |
| `visibility` | `viz/VisibilityViz.tsx`, `viz/go/visibility.ts` (+test) | exact | Pick the package you stand in; every package/identifier shows ✓/✗. Exported = Unicode Lu first letter; `internal/` rule ported from `cmd/go` `findInternal` (last internal element). Guided tour with compiler / go command errors captured from go1.27.5. Presets `exported`, `internal`. |
| `structjson` | `viz/StructJsonViz.tsx`, `viz/go/jsonmap.ts` (+test) | exact | Field-by-field `json.Marshal` (tag parse as `reflect.StructTag.Lookup`, rename, `-`, `-,`, `omitempty`, `omitzero`, `string`, unexported) and `json.Unmarshal` (exact then case-insensitive match, unknown/`-`/unexported ignored, last duplicate wins, type errors with the go1.27.5 text, keeps decoding). Presets `tags`, `omit`, `decode`; outputs checked against go1.27.5. |
| `ifacelayout` | `viz/IfaceLayoutViz.tsx` | model (gc implementation detail) | Two-word eface/iface values, itab (Inter, Type, Hash, Fun), type descriptors, `staticuint64s` for 42, heap copy for `Celsius(21.5)` (confirmed with `-gcflags=-m`), iface→eface reusing the data word, typed nil pointer making a non-nil interface. Presets `eface-iface`, `nil-pointer`; both programs run with the shown output. |

### Changes to existing kinds
- **concurrency** (`viz/c/*`): new scenarios `rwmutex` (readers share, writer excludes, waiting writer blocks new readers; optional plain-Mutex comparison), `pipeline-cancel` (toggle: done channel; leak vs clean exit), `done-broadcast` (one `close(done)` wakes all N workers). Simulator gains `rlock`/`runlock`/`wlock`/`wunlock` with the runtime's wait reasons and fatal messages. `ConcurrencyVizProps.fix` sets the toggle's initial state.
- **http**: `auth: 'identify'` (none → anonymous continue, `Bearer expired` → 401 `invalid credentials`, valid → user in context) and `protected` routes wrapped in `requireUser` (401 `login required` + `WWW-Authenticate`). Default `'header'` unchanged.
- **exec**: optional `ExecStep.scope` (outermost block first) renders a Scope panel with nested blocks and shadowing labels.
- Gallery: `gallery-a/b/c.tsx` entries appended; new `viz/gallery-d.tsx` (spread at the end of `galleryB`, so `pages/Gallery.tsx` needs no change).

## Lessons changed (visual / moreVisuals fields only)
- `l1-setup-modules`: modgraph `quote` (new visual)
- `l2-modules-deps`: modgraph `quote` with the `go get` toggle (new visual)
- `l2-modules-versions`: modgraph `basic` + `major` (new)
- `l2-exported-identifiers`: visibility `exported` (new)
- `l2-internal-packages`: visibility `internal` (new)
- `l2-struct-tags`: structjson `tags` + `omit` (new)
- `l3-json-basics`: structjson `decode` + `omit` added to moreVisuals (existing exec trace kept)
- `l6-interface-representation`: ifacelayout `eface-iface` as the main visual, `nil-pointer` and the existing interface viz as moreVisuals
- `l4-rwmutex`: concurrency `rwmutex` (exec trace moved to moreVisuals)
- `l4-pipeline-cancellation`: concurrency `pipeline-cancel`
- `l4-done-channels`: concurrency `done-broadcast` (+ `close-range`)
- `l5-authn-middleware`: http `auth: 'identify'`, `protected: ['GET /me']`
- `l1-vars-scope`: `scope` on every step of the existing exec trace
- Review fixes requested by the lead: `l2-any` (boxed 42 shown in the static small-int table, not the heap),
  `l6-cgo-basics` (caption/title: output recorded from a real gcc run; the sandbox still cannot build cgo).
  `l4-goroutine-stacks` (go statement, send and print steps moved to lines 14, 15, 17).
  Checked and left unchanged: `l2-arrays`, `l6-unsafe-pointer-rules`, `l6-unsafe-slice-string` exec line numbers are
  correct; they count from line 1 of the trace's own code string, not from the lesson file.

## Verification
- `node src/viz/go/mvs.test.ts`: 182 passed, 0 failed
- `node src/viz/go/visibility.test.ts`: 41 passed, 0 failed
- `node src/viz/go/jsonmap.test.ts`: 32 passed, 0 failed
- `node src/viz/c/sim.test.ts`: 158177 passed, 0 failed
- `node scripts/verify-content.ts <id>` for every lesson above: 0 failures, 0 warnings each
- `main` merged in (clean, no conflicts); `gen-lesson-index`: 487 lessons, 0 problems (generated files not committed).
- Locked `npx tsc -b`: clean. Locked `npm run build`: OK (after the merge).
- Go sources behind the new presets (visibility packages, JSON presets, ifacelayout programs, concurrency scenarios) built/vetted/run with go1.27.5.
- Browser, own server on 127.0.0.1:8792 serving this worktree's `web/dist` (after the merge):
  - `web/scripts/smoke.mjs`: all PASS, 120 gallery visualizations, no browser errors.
  - Extra Playwright pass over the 29 new/changed gallery entries in light mode and in dark mode with
    `prefers-reduced-motion: reduce`: stepped every one to the end with the buttons and with ←/→, switched the
    structjson direction and the modgraph `go get` toggle, opened all 16 touched lessons. No console or page errors;
    screenshots checked by eye.

## Not done
- Embedded-interface method-set expansion in the `interface` viz (optional) was not added.
- `l3-json-streaming-custom` and `l3-json-v2` got no structjson visual: the model does not cover custom marshalers, and v2 has different defaults (case-sensitive matching).

## Follow-ups
- Prose (not owned here) in `l6-cgo-basics` still says the machine has no C compiler (intro note and `notRunnableReason`); now only the sandbox lacks cgo.
- `structjson` could grow embedded structs and `MarshalJSON` steps for `l3-json-streaming-custom`.
- `modgraph` could model graph pruning (go ≥ 1.17) and `exclude`/`replace`/`retract`.
