# Status

_Last updated: 2026-12-23_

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

All 487 outlined lessons are written: 614 exercises graded by real Go, 1,876 quiz questions, 474 runnable examples,
422 lessons with an interactive visual, 47 projects, 10 design challenges, 675 glossary terms (every lesson linked).
How they were written and merged is recorded in `tracker/` (issues #1–#30, PRs #11–#39).

## Platform (verified)
| Area | Verified by |
|---|---|
| Real Go execution in a bubblewrap sandbox (go1.27.5) | 29 server tests incl. escape attempts |
| All lesson code (examples, predict questions, solutions; starters must fail); glossary ids | `verify-content`: 487 lessons, 0 failures, 0 warnings |
| Lesson index is fresh and lessons follow the file convention | `gen-lesson-index --check` |
| External links + anchors | `check-links`: 1,562 URLs, 0 problems |
| Visualizations: 13 Go kinds + 7 Track B kinds (104 gallery specs) | per-lab tests: arch 27, dist 17, dblab 43, scale 19, concurrency 6504; browser smoke test with no console errors |
| Dashboard (per-track progress, combined skill map, objectives, weak skills, projects, badges), roadmap (3 tracks, dependency graph), lesson engine, challenges (answer-first), labs hub, search, glossary, reference, SRS review, persistence, themes | `web/scripts/smoke.mjs` (Go + Track B flows) and screenshots at 1280 / 390 px |

## Next
1. **Review pass.** Lessons were written by 28 parallel agents. Each was verified by real Go, but prose was only spot-checked.
   A human read-through per level (accuracy, tone, overlap between neighbouring lessons) is the most valuable next step.
2. **Bundle.** Done (PR 51): every page is a lazy chunk, CodeMirror loads with the first editor, and the entry
   chunk carries only levels plus a slim lesson/project index (2.36 MB / 762 KB gzip -> 631 KB / 181 KB gzip).
   Still eager: module `concepts`/`summary` (~55 KB raw, used by the command-palette search).
3. **Visual requests from authors** (see the PR files): a module-graph / MVS viz, struct⇄JSON mapping, rwmutex and
   pipeline-cancel concurrency scenarios, a circuit-breaker state viz, a trace waterfall, event-time windows,
   itab/two-word interface layout, an auth-failure variant of HttpViz, more `ArchComponentKind`s (etcd/apiserver,
   secret manager). Earlier: `DistVizProps.seed`, `DbLabVizProps.initialStep`, `ScaleVizProps.initial`,
   `ConcurrencyVizProps.fix`, `ArchEdge.role: 'consume'`, a scope panel in ExecViz.
4. **Race detector:** `-race` needs cgo; lessons show documented output. Install gcc for the runner to make it live,
   and reword L4's completion criterion that mentions `-race`.
5. **CI (GitHub Actions):** done (PR 51): `.github/workflows/ci.yml` and a weekly, non-blocking `links.yml`;
   `web/scripts/` is type-checked by `tsconfig.scripts.json`. Not yet run on GitHub (repo not pushed).
6. **Glossary:** done (PR 51): lesson `glossary` fields are the single source; term -> lessons is derived.
7. **Time-sensitive content** to refresh on toolchain or ecosystem bumps: recorded tool output (allocation counts,
   `go list -m -u`, govulncheck), action versions in workflow snippets, the Kafka docs URL version.
8. Config validators (actionlint, kubeconform, terraform validate, nginx -t) for lab and lesson snippets were not run.
