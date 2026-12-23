---
id: 50
title: "System-design visualizations and lab props requested by lesson authors"
status: merged
branch: content/viz-sd
base: main
closes: [41]
merge_commit: e307676
---

## Summary
This PR adds the system design visualizations and lab props that lesson authors asked for in the PR follow-ups and in `docs/STATUS.md` "Next" item 3, and uses them in the lessons that asked.

Every new view is a simulation and says so:
- each has a "Conceptual model" fidelity badge and a footer note;
- each lists its assumptions;
- each has keyboard step controls (←/→, Space, Home), works in light and dark mode, and respects reduced motion;
- state is never shown by color alone (glyphs and text labels too).

## What was built

### New viz kinds
These live in `web/src/viz/sd/`, with pure TS models and `models.test.ts`. They were appended at the end of `VizSpec` and the registry.

**`circuit-breaker`** (`breaker.ts`, `BreakerViz.tsx`)
- A consecutive-failure breaker, closed → open → half-open → closed, with one call per tick.
- Scenarios: outage, flapping and slow calls (timeouts count as failures).
- Knobs: threshold, cooldown, probes to close, and a "no breaker" comparison.
- The reader can set the dependency healthy, failing or hanging from the current tick.
- Shows a state diagram with the transition just taken, a timeline, failure and probe counters, and the load on the dependency and the callers' wait time with and without the breaker.

**`trace-waterfall`** (`trace.ts`, `TraceViz.tsx`)
- Shows the span tree, self time, the critical path (last-finishing child, walked backwards) and the span with the largest self time.
- Error spans are marked, and the selected span's details and attributes are shown. Stepping walks the spans in start order.
- Presets: checkout, N+1 queries, fan-out and async queue. Authors can also pass their own `spans`.

**`stream-windows`** (`windows.ts`, `WindowsViz.tsx`)
- Event time vs processing time, with tumbling or sliding windows.
- The watermark is the maximum event time seen minus a delay; windows fire when the watermark passes their end.
- Allowed lateness: within it, late events re-fire the window; beyond it, they are dropped.
- A final +∞ watermark (as on a bounded source) fires the remaining windows.
- A column shows what processing-time windows would count instead.

**`latency-histogram`** (`histogram.ts`, `HistogramViz.tsx`)
- Seeded synthetic workloads: healthy, long tail, bimodal and saturated.
- Shows the true shape on a log axis with mean, p50, p90, p99 and SLO markers.
- Shows the Prometheus cumulative `le` buckets, and exact nearest-rank percentiles next to `histogram_quantile()` estimates (linear interpolation; a rank in +Inf returns the highest finite bound).
- Shows the SLO ratio exactly and as read from buckets, which is only exact when the threshold is a bucket bound.
- Samples arrive in 10 batches, to show how noisy p99 is with few samples.

All four are in the visual gallery (`viz/sd/gallery.ts`, added to `/lab` in `pages/Gallery.tsx`).

### Architecture lab
**New `ArchComponentKind`s:** `etcd`, `kube-apiserver` and `secret-manager`.
- Each has an icon, metadata, a default protocol and a place in the designer palette. The two control-plane kinds have a new `control` category.
- New validator rules:

| Rule | Level | When it fires |
|---|---|---|
| `etcd-quorum` | warning | fewer than 3 members |
| `etcd-quorum` | info | an even member count |
| `etcd-bypass` | warning | something other than the API server talks to an etcd that backs a kube-apiserver |
| `secret-plaintext` | warning | HTTP, TCP or UDP to or from a secret manager |
| `consume-role` | info | the consume role is set on an edge to something that isn't a broker |

- etcd also joins the protocol-mismatch and client-to-datastore checks.
- There is a new gallery design for these kinds.

**`ArchEdge.role: 'consume'`:**
- `isPullEdge` checks the role first; the old label regex stays as a fallback.
- Pull edges are drawn with an open-ring marker at the consumer end, a "pull" tag and a legend entry.
- The inspector has a publish/consume toggle, and the role round-trips through import and export.

### Distributed systems lab
**`DistVizProps.seed`:** sets the initial seed, and is part of the component key.

**New experiments:**
- **`gossip`:** heartbeat-counter gossip, with a fixed-timeout or phi-accrual detector. Shows detection time and false suspicions under loss and pauses.
- **`hash-ring`:** a consistent-hash ring with virtual nodes, or hash mod N. Adding or removing a node shows the keys that move, the load per node and a hit-rate dip.
- **`outbox`:**
  - two modes: dual write and transactional outbox with a polling relay;
  - crashes can be armed after commit or after publish;
  - an optional inbox dedup on the consumer;
  - an orders table that flags lost events and duplicate effects.

Each experiment has guided steps, assumptions, charts, gallery and lab-page entries, and a compiled, vetted and run Go snippet (go1.27.5).

### Scale lab
**`ScaleVizProps.initial`:** overrides knobs of the scenario. A compile-time check ensures every `ScaleInitial` key exists in `SimConfig`.

**Per-dependency bulkhead:**
- New config fields: `dep`, `depFrac`, `depMs`, `bulkhead` and `bulkheadCap`.
- A slow dependency holds the request's in-flight slot. When the bulkhead is full, the call fails fast and the request is answered from a fallback.
- Metrics: success split by whether a request needs the dependency, fallbacks, and a dependency tier stat.
- UI: a control group, a topology node, a chart and a Go snippet.

**New `bulkhead` scenario.** With the default settings:

| Setting | Requests not using the dependency that succeed |
|---|---|
| No bulkhead | about 50% |
| Bulkhead (10 per server) | 100% |

### Database lab
**`DbLabVizProps.initialStep`:** a guided session scenario starts at that step (clamped).

## Where the new pieces are used

| Lesson | Change |
|---|---|
| `l7-communication-resilience` | visual → `circuit-breaker` (the old `http` middleware view moved to moreVisuals) |
| `b7-rel-resilience-patterns` | moreVisuals += `circuit-breaker` (flapping) |
| `l7-tracing-concepts` | moreVisuals += `trace-waterfall` (checkout) |
| `l7-tracing-reading` | visual → `trace-waterfall` (fan-out; matches the 80/250/120 ms quiz); `http` moved to moreVisuals |
| `b7-obs-opentelemetry` | moreVisuals += `trace-waterfall` (checkout; async-queue shows producer/consumer) |
| `b5-async-stream-processing` | visual → `stream-windows`; `message-queue` concept moved to moreVisuals |
| `l7-perf-monitoring` | visual → `latency-histogram` (replaces the reused `scale single-server`, which moved to moreVisuals) |
| `b7-res-bulkheads-degradation` | visual → `scale` `bulkhead` scenario; caption rewritten |
| `b5-traffic-load-shedding` | failureExperiment → `scale custom` with `initial` matching its written instructions |
| `b4-coord-failure-detection` | visual + failureExperiment → `dist gossip` |
| `b4-repl-consistent-hashing` | visual + failureExperiment → `dist hash-ring`; `consistent-hashing` concept moved to moreVisuals |
| `b4-dtx-outbox-cdc` | failureExperiment → `dist outbox` (was `idempotency`) |
| `b6-k8s-config-probes` | separate `kube-apiserver` and `etcd` nodes, a `secret-manager` node; two edges reversed to caller → callee |
| `b6-iac-gitops` | added a `kube-apiserver` node that the GitOps agent applies through |
| `b7-sec-secrets` | secret store and KMS → `secret-manager` (the kind's description covers a KMS) |
| `b4-consensus-coordination`, `b4-dist-consensus-election`, `b4-coord-distributed-locks` | etcd stand-ins → kind `etcd` |
| `b2-doc-adrs`, `b2-evo-strangler-fig` | Kafka consumer edges get `role: 'consume'` |

No lesson diagram gained a validator finding; several stand-in findings went away.

## Verification
- **Lab and model tests**, all passing:

| Command | Result |
|---|---|
| `node web/src/viz/sd/models.test.ts` | 17 passed (new) |
| `node web/src/labs/dist/engine.test.ts` | 23 passed (6 new) |
| `node web/src/labs/scale/engine.test.ts` | 22 passed (3 new) |
| `node web/src/labs/dblab/engine.test.ts` | 44 passed (1 new) |
| `node web/src/labs/arch/validate.test.ts` | 32 passed (5 new) |

- **Type-check and build:** the locked `npx tsc -b` and the locked `npm run build` are both clean.
- **Content:** `node scripts/verify-content.ts <id>` gives 0 failures and 0 warnings for every lesson in the table above.
- **Browser:** Playwright (`/lab`) ran against a server built from this worktree (after merging `main`) on port 8793. All 120 gallery items were rendered in light, light with reduced motion, and dark, and stepped with the keyboard: 0 console errors or warnings. Screenshots of the new and changed items were checked by eye.
- **Merge:** `main` (platform and race) is merged in; `gen-lesson-index` reports 487 lessons and 0 problems; `generated/*` is not committed.

## Outside my files
- `web/src/pages/Gallery.tsx` (owned by `platform`): one import, plus `...sdVizGallery` added to the gallery list.
- `.github/workflows/ci.yml` (owned by `platform`): `web/src/viz/sd/models.test.ts` added to the lab-tests loop.

## Not done / follow-ups
- **B5 traffic control:** the B5 traffic-control lessons (`b5-scale-rate-limiting`, `b5-traffic-load-shedding`) don't discuss circuit breakers, so I didn't add the breaker viz there. Adding it would need prose, which belongs to the review chunks.
- **Requests for the viz-go chunk, not this one:** `ConcurrencyVizProps.fix` and the ExecViz scope panel (both in the STATUS list).
- **Unused new props:** `DbLabVizProps.initialStep` and `DistVizProps.seed` are available, but no lesson needs them yet; each lesson's default run already shows its effect.
- **Model simplifications (all stated in each viz's assumptions):**
  - the gossip experiment has no SWIM indirect probes and no member removal;
  - the stream-windows sliding windows start at t = 0;
  - the breaker uses one call per tick.
- **Truncated labels:** the arch canvas truncates edge labels at 24 characters, so some long kubelet labels in `b6-k8s-config-probes` are shortened on the canvas. They are still shown in full in descriptions.
