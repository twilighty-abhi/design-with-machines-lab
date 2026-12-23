# Go Academy

A visual-first, hands-on academy that teaches Go from zero to production. Lessons pair short explanations
with interactive visualizations (execution traces, slice internals, goroutine timelines, interfaces, HTTP,
GC, database pools), and every code example and exercise runs on the **real Go toolchain** in a local sandbox.

- **Level 1 (Go Foundations): complete** — 28 lessons, each with a visual, runnable example, step-by-step
  walkthrough, mistakes, quiz and exercises graded by real Go.
- **Level 2:** 8 of 50 lessons written (slices, maps, structs, pointers, methods, interfaces, errors).
- **Levels 3–7:** full structure (modules, lesson outlines, objectives, content plans) marked *planned*.
- 36 guided projects, 210-term glossary, quick reference, spaced-repetition review, search (Ctrl K).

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
cd server && ../toolchain/go/bin/go test ./...   # runner + sandbox isolation tests (needs bwrap)
```

## Layout & conventions

`AGENTS.md` (layout, commands, rules), `DECISIONS.md` (architecture decisions), `docs/CONTENT-GUIDE.md`
(how to write lessons), `docs/DESIGN.md` (visual language), `docs/specs/` (product specs).
