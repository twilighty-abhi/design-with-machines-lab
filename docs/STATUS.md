# Status

_Last updated: 2026-12-31 (version 1.0.0; see CHANGELOG.md)_

_Paused after 1.0 so people can discover and use it. Next planned item: privacy-friendly, cookie-less analytics on
the public GitHub Pages site only (not on self-hosted copies)._

_2026-12-30: renamed from Go Academy to Design with Machines Lab (D-021). Added Stories, Practice, Blueprints,
Cheatsheets, the Thinking toolkit and thinking guides on every lesson (D-022 to D-027), then a UI and animation
polish pass (D-028). Merged to `main` in PR #1 and PR #2._

## Content coverage (lessons written / outlined)

| Track | Level | Written |
|---|---|---|
| A · Go | L1 Foundations | **28/28** |
| A · Go | L2 Core Go | **50/50** |
| A · Go | L3 Intermediate Go | **59/59** |
| A · Go | L4 Concurrency | **47/47** |
| A · Go | L5 Backend engineering | **44/44** |
| A · Go | L6 Advanced Go and internals | **59/59** |
| A · Go | L7 Production engineering | **55/55** |
| B · System design | B1 CS & networking | **10/10** |
| B · System design | B2 Software architecture | **20/20** |
| B · System design | B3 Databases | **23/23** |
| B · System design | B4 Distributed systems | **20/20** |
| B · System design | B5 Scalability | **17/17** |
| B · System design | B6 Cloud & infrastructure | **19/19** |
| B · System design | B7 Reliability & security | **19/19** |
| B · System design | B8 Real-world system design | **17/17** |
| C · Production | path | 6 stages, 11 projects |
| Stories | 12 parts | **88/88** step-through animated stories (`/stories`), each with a thinking guide and predict prompts |
| Practice | 4 kinds | **38** items: 12 incidents, 4 spot puzzles, 4 drills, 18 quick checks (`/practice`) |
| Blueprints | — | **6** architectures grown stage by stage (`/blueprints`) |
| Cheatsheets | 12 parts | **12** printable sheets (`/cheatsheets`) |
| Thinking toolkit | 6 groups | **31** mental models (`/thinking`); every one of the 487 lessons has a How to think about it guide |

All 487 outlined lessons are written: 614 exercises graded by real Go, 1,876 quiz questions, 474 runnable examples,
422 lessons with an interactive visual, 47 projects, 10 design challenges, 675 glossary terms (every lesson linked).
How they were written and merged is recorded in `tracker/` (issues #1–#30, PRs #11–#39).

## Platform (verified)
| Area | Verified by |
|---|---|
| Real Go execution in a bubblewrap sandbox (go1.27.5), plus opt-in race mode (`-race`, bounded by a per-run cgroup, D-019) | server `go vet` + `go test` incl. escape attempts, rerun in race mode |
| All lesson code (examples, predict questions, solutions; starters must fail; race-graded exercises under `-race`); glossary ids | `verify-content`: 487 lessons, 0 failures, 0 warnings |
| Lesson index is fresh and lessons follow the file convention | `gen-lesson-index --check` |
| Config snippets (Kubernetes, Actions, Dockerfile, Terraform, nginx, compose, Prometheus, OTel, Caddy, ...) | `validate-snippets` with the real tools: 103 snippets, 0 invalid |
| External links + anchors | `check-links`: 1,584 URLs, 0 problems |
| Visualizations: Go kinds incl. module graph/MVS, package visibility, struct⇄JSON, interface layout; Track B kinds incl. circuit breaker, trace waterfall, stream windows, latency histogram (120 gallery specs) | lab/viz tests: arch, dist, dblab, scale, SD models, MVS, visibility, JSON mapping, concurrency simulator (158,177 cases); browser smoke test, no console errors |
| UI (redesigned shell, lazy pages, dashboard, roadmap, lesson engine, challenges, labs, search, glossary, reference, review, settings) | `web/scripts/smoke.mjs`: 33 checks, no browser errors |
| Interactive content (88 stories, 38 practice items, 6 blueprints, 12 cheatsheets, 31 models, 487 lesson guides) | `check-stories` and `check-extras` with `REQUIRE_THINKING=1`: 0 errors, 0 warnings |
| Scene layout (1,186 scenes: every story step, practice outcome, blueprint stage) | `check-scene-layout --strict`: 0 errors (137 wire-label, 27 fit and 4 overlap warnings remain) |
| All new routes (every story, practice item, blueprint, cheatsheet, toolkit) | browser sweep of 249 routes, light and dark: no console errors |
| Motion | steady 60 fps (p95 ≈ 16.7 ms) on stories, practice, blueprints and labs; no dropped frames stepping mobile-backend at 4× CPU throttling |
| Web bundle | entry chunk ~665 KB / ~191 KB gzip; lessons, stories, practice, blueprints, cheatsheets, pages, editor and data load on demand |

## Review
Every lesson was reviewed after writing (PRs #40-#47): 198 of the 487 lessons were corrected, across L1-L7 and B1-B8. Each PR file in
`tracker/prs/` lists its corrections one per line and the points its reviewer was unsure about.

## Known issues
- Stepping the densest story (design-chat) can drop one frame at 4× CPU throttling: forced style/layout in
  `Player.tsx` (step rail effect) and `StoryPage.tsx` effects on step change.
- The widest blueprint stages (e.g. realtime stage 5) render small on phones; readable there would need zoom or a
  parts-first view.
- `lib/useScrollRestoration.ts` writes sessionStorage on every scrolled frame; could save on scroll end.
- Gauges in practice and blueprints re-render React per frame while numbers count.
- 137 scene-layout wire-label warnings, mostly short wires whose label cannot fit.
- The full app on the maintainer's host runs as a background process, not a service (no restart after reboot).
- The weekly link check failed on 2026-12-28; some external links may be stale.

## Next
1. **Keep CI green** on GitHub (`.github/workflows/ci.yml`; `links.yml` weekly).
2. **Open review questions:** each review PR file ends with "unsure" items, mostly third-party API details that could not
   be checked offline (golang-jwt, go-redis, pgx, otelhttp) and a few overlapping lessons (e.g. l6-alignment-padding
   vs l6-struct-layout). A human read-through per level is still the best final check.
3. **Time-sensitive content** to refresh on toolchain or ecosystem bumps: recorded tool output (allocation counts,
   `go list -m -u`, govulncheck), action and image versions in snippets, the Kafka docs URL version.
4. **Possible visual extensions:** modgraph pruning/exclude/replace, structjson embedded structs and custom marshalers,
   an embedded-interface expansion, SWIM indirect probes in the gossip experiment.
5. **Interactive content upkeep:** when a story is added, add its cheatsheet section and quick-check questions; when
   a step is inserted, re-check references (`list-story-refs.ts`). Five engineering stories have no quick-check
   question yet (design-docs-reviews, production-readiness, testing-go-deeply, team-delivery, ml-serving).
6. `validate-snippets` is not in CI (it needs the validator binaries); run it locally when snippets change.
