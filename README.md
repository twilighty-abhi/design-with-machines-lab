# Go Academy

A visual-first, hands-on academy with three connected tracks:

- **A · Go engineering** — L1 Foundations complete (28 lessons); L2 8/50; L3–L7 outlined.
- **B · System design & architecture** — B1 CS & networking complete (10 lessons); 20 flagship lessons across
  B2–B8 (architecture, databases, distributed systems, scalability, cloud, reliability, design method); the rest outlined.
- **C · Production system engineering** — 6 stages of combined projects that apply both tracks in Go.

Every code example and exercise runs on the **real Go toolchain** in a local sandbox. Five labs — architecture
designer, distributed systems simulator, database internals (teaching SQL engine), scalability simulator,
cloud & networking — are simulations with their assumptions written down. Plus 10 answer-first system design
challenges, 47 guided projects, a 478-term glossary, quick reference, spaced repetition and search (Ctrl K).

See `docs/STATUS.md` for exactly what is done and what is next.

## Run it

Linux only (the runner uses bubblewrap).

```bash
scripts/setup.sh      # downloads + verifies Go 1.27.5 into toolchain/, installs web deps
scripts/start.sh      # builds UI + server, serves http://127.0.0.1:8790/
```

Ubuntu 24.04+ restricts unprivileged user namespaces. If the runner reports "sandbox: none", run
`scripts/setup.sh --install-apparmor` once (installs a profile that lets only `/usr/bin/bwrap` create
user namespaces; see `server/README.md` for the trade-off and how to undo it).

Development: `scripts/dev.sh` (server on :8790 + Vite on :5190 with hot reload).

## Checks

```bash
cd web && node scripts/verify-content.ts   # every example, predict-question and solution vs real Go 1.27.5
cd web && node scripts/check-links.ts      # every external URL and #anchor in the content
cd web && npm run build                    # type-check + bundle
for t in web/src/labs/*/*.test.ts web/src/viz/c/sim.test.ts; do node $t; done   # lab engine tests
examples/test.sh                           # Go programs behind lab snippets
cd server && ../toolchain/go/bin/go test ./...   # runner + sandbox isolation tests (needs bwrap)
```

## Layout & conventions

`AGENTS.md` (layout, commands, rules), `DECISIONS.md` (architecture decisions), `docs/CONTENT-GUIDE.md`
(how to write lessons), `docs/DESIGN.md` (visual language), `docs/specs/` (product specs).
