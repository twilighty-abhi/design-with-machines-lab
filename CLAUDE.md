# CLAUDE.md

Read `AGENTS.md` first — it is the source of truth for layout, commands, rules and ownership.
Then `DECISIONS.md` (why things are the way they are) and `docs/STATUS.md` (what is done / next).

Quick reminders:
- Target Go is the pinned toolchain at `toolchain/go` (go1.27.5). Use it, not a system Go.
- Lesson code must pass `cd web && node scripts/verify-content.ts`.
- Small Conventional Commits. Work happens on `content/<chunk>` branches, tracked locally in `tracker/` (issues and PRs) and merged into `main` with `--no-ff`.
- Remote: github.com/twilighty-abhi/go-academy. Not pushed yet; push only when the user asks.
