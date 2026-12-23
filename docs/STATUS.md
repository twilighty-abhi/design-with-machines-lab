# Status

_Last updated: 2026-12-23_

## Content coverage (lessons written / outlined)

| Track | Level | Written | Notes |
|---|---|---|---|
| A · Go | L1 Foundations | **28/28** | complete |
| A · Go | L2 Core Go | 8/50 | slices, maps, structs, pointers, methods, interfaces, errors |
| A · Go | L3–L7 | 0/264 | full outlines + content plans |
| B · System design | B1 CS & networking | **10/10** | complete |
| B · System design | B2 Architecture | 3/20 | styles, hexagonal, API design |
| B · System design | B3 Databases | 4/23 | indexes, isolation, MVCC/locks, replication/sharding |
| B · System design | B4 Distributed | 4/20 | CAP, quorums, consensus, sagas/idempotency |
| B · System design | B5 Scalability | 4/17 | load balancing, caching, queues, rate limiting |
| B · System design | B6 Cloud | 2/19 | containers, Kubernetes |
| B · System design | B7 Reliability & security | 2/19 | resilience patterns, observability/SLOs |
| B · System design | B8 Real-world design | 1/17 | the method |
| C · Production | path | 6 stages, 11 projects | guided milestones with failure experiments |

66 written lessons, 103 exercises graded by real Go, 47 projects, 10 design challenges, 478 glossary terms.

## Platform (verified)
| Area | Verified by |
|---|---|
| Real Go execution in a bubblewrap sandbox (go1.27.5) | 29 server tests incl. escape attempts |
| All lesson code (examples, predict questions, solutions; starters must fail) | `verify-content`: 66 lessons, 0 failures, 0 warnings |
| External links + anchors | `check-links`: 568 URLs |
| Visualizations: 13 Go kinds + 7 Track B kinds (104 gallery specs) | per-lab tests: arch 27, dist 17, dblab 43, scale 19, concurrency 6504; browser smoke test with no console errors |
| Dashboard (per-track progress, combined skill map, objectives, weak skills, projects, badges), roadmap (3 tracks, dependency graph), lesson engine, challenges (answer-first), labs hub, search, glossary, reference, SRS review, persistence, themes | `web/scripts/smoke.mjs` (Go + Track B flows) and screenshots at 1280 / 390 px |

## Next
1. **Write remaining lessons** following each level's `contentPlan` (all verified the same way):
   L2 rest → L4 concurrency (visualizers ready) → B2–B5 rest (labs ready) → L3 → L5 → B6–B8 → L6 → L7.
2. Bundle: all content ships in the main chunk; split lesson bodies into lazy chunks with a generated index.
3. Schema niceties requested by agents: `DistVizProps.seed`, `DbLabVizProps.initialStep`, `ScaleVizProps.initial`,
   `ConcurrencyVizProps.fix`, `ArchEdge.role: 'consume'`, a `modules` visualizer for `l1-setup-modules`, a scope panel in ExecViz.
4. Race detector: `-race` needs cgo; install gcc for the runner or teach it with recorded output.
5. CI (GitHub Actions): tsc + build, verify-content, check-links, lab tests, `go test` for server and examples.
6. Config validators (actionlint, kubeconform, terraform validate, nginx -t) for lab snippets were not run on this machine.
