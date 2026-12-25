---
id: 39
title: "Add the glossary terms requested in content PRs and link them from lessons"
status: merged
branch: content/glossary
base: main
closes: [30]
merge_commit: dccdf2e
---

## Summary
This PR adds every glossary term that the content PRs (#11–#38) asked for and that did not already exist. It also gives every registered lesson a `glossary` field that lists the terms it teaches. `main` was merged in partway through, so the l6b, l6c and l7c lessons (PRs #32, #33 and #37) are covered too.

- `web/src/content/glossary.ts`: **77 new Go terms** (210 → 287). They cover:
  - language, generics and API design;
  - modules, tooling and testing;
  - concurrency and the runtime;
  - the standard library, net/http, database/sql and security;
  - runtime internals, profiling and build.
- `web/src/content/glossary-sd.ts`: **120 new system-design terms** (268 → 388). They cover:
  - B2/L7 architecture and DDD;
  - data, distributed systems, scaling and Protocol Buffers;
  - Linux, containers, Kubernetes and cloud;
  - reliability, observability and security;
  - B8 case-study building blocks.
- **455 lesson files** got a new or extended `glossary` array. Only that field was edited. All 487 registered lessons now have a non-empty `glossary`.
  - Lists hold 3–8 ids, with one exception. 11 B3–B5 lessons already had 8–12 ids before this PR. I extended them with only the 1–3 new terms they explicitly teach, for example `sd-swim` and `sd-phi-accrual` in `b4-coord-failure-detection`.
- `web/scripts/verify-content.ts` now fails on:
  - duplicate glossary ids;
  - unknown `related` ids;
  - lesson `glossary` ids that don't exist.

  The change is 6 lines.

### Near-duplicates reused instead of added
- **Go terms:**
  - typed nil → `nil-interface`
  - embedding/promotion → `embedding`, `promoted-field`
  - errors.AsType → `errors-as`
  - range-over-func → `iterator`
  - testable example → `example-test`
  - bufio.Scanner → `bufio`
  - structured logging, log level → `slog`
  - size class → `allocation`
  - unsafe.Pointer → `unsafe`
  - GOOS/GOARCH → `cross-compilation`
  - async preemption → `preemption`
  - netpoller → `network-poller`
  - padding/alignment → `struct-padding`
  - checksum database / GOSUMDB → one new term, `gosumdb`
- **System-design terms:**
  - IDOR → `sd-bola`
  - refresh token → `sd-refresh-token-rotation`
  - idempotent consumer → `sd-inbox-pattern`
  - keyset pagination → `sd-cursor-pagination`
  - readiness/liveness probe → `sd-probe`
  - reconcile loop → `sd-reconciliation-loop`
  - network namespace → `sd-namespace`
  - compensating action → `sd-compensating-transaction`
  - retry amplification → `sd-retry-storm`
  - sliding-window counter → `sd-sliding-window`
  - span → `sd-trace`
  - graceful shutdown → Go `graceful-shutdown`
- **Pairs kept as one entry:**
  - DNAT/SNAT/masquerade (`sd-nat`)
  - afferent/efferent coupling
  - Deprecation/Sunset headers
  - ETag/conditional requests
  - HLS/DASH
  - OCI manifest/index
  - taint/toleration
  - hchan/sudog
  - eface/iface
  - shallow/deep copy
  - fake/stub/mock (`test-double`)

No requested term was skipped.

## Verification
- **Integrity check** (scratch script that loads `content/index.ts`):
  - result: 675 terms, 487 lessons (487 with glossary), 0 errors, 0 warnings;
  - it checks for duplicate ids, `related` ids that don't exist, lesson glossary ids that don't exist, and `lessons` back-references.
- **`node scripts/verify-content.ts`:**
  - Spot checks were clean (0 failures, 0 warnings) for `l1-flow-defer`, `l2-append-aliasing`, `l4-synctest`, `l5-jwt`, `l7-security-crypto`, `b4-coord-failure-detection` and `b8-design-payments`.
  - The new glossary check was confirmed to fail on an injected unknown id.
  - Full run: 487 lessons checked, 0 failures, 0 warnings.
- **Type-check:** `flock /home/abhi/go-learn-wt/.tsc.lock npx tsc -b` is clean.
- **Links:**
  - All 120 distinct URLs on new terms return 200 with curl.
  - Anchors on pkg.go.dev, go.dev, rfc-editor, openid.net, kubernetes.io and postgresql.org pages were checked to exist in the served HTML.
  - The ACM DOI for Parnas's information-hiding paper returns 403 to bots, so the term has no link.

## Not done
Nothing.

## Follow-ups
- Older Go terms use `lessons` back-references, mostly to L1 lessons. New terms rely on the lesson `glossary` arrays instead, which the lesson page merges with `lessons`. The `lessons` field could be dropped, or generated, to keep a single source of truth.
- `tsc -b` does not cover `web/scripts/`, so `verify-content.ts` is checked only by running it under Node.
