# Operations: build, verify, release, deploy

How the project is built, checked and shipped. Why: `DECISIONS.md` D-014 (scripted verification), D-020 (static
Pages build), D-027 (content validators), D-030 (hosting and release flow), D-031 (parallel agents).
Private host names, SSH aliases and paths of the maintainer's machines are deliberately not in this public repo.

## 1. Set up a machine
```
scripts/setup.sh          # downloads + verifies the pinned Go toolchain into toolchain/go, runs npm ci in web/
```
- The code runner (bubblewrap sandbox, race mode in a cgroup scope) works on **Linux only** (D-013, D-019). On
  macOS the UI and all Node validators work, but `/api/run`, `verify-content.ts` and `scripts/smoke.mjs` need a
  Linux host.
- Node ≥ 22.18 (scripts are `.ts` run directly by Node's type stripping).
- If `toolchain/go` is missing, the story/extras validators fall back to a system `gofmt` for parsing excerpts;
  everything that runs Go needs the pinned toolchain.

## 2. Verify before every merge
From `web/` (CI runs the same; `.github/workflows/ci.yml`):
```
npx tsc -b
npm run build                                   # and npm run build:pages for the static site
node scripts/gen-lesson-index.ts --check
for t in src/labs/*/*.test.ts src/viz/c/sim.test.ts src/viz/sd/models.test.ts; do node "$t"; done
node scripts/check-stories.ts                   # REQUIRE_THINKING=1 to require guides + predict prompts
node scripts/check-extras.ts                    # practice, blueprints, cheatsheets, thinking, lessons
node scripts/check-scene-layout.ts --strict --top=15
node scripts/verify-content.ts                  # Linux + pinned toolchain; runs all lesson code
```
Browser checks against a running server (needs Playwright installed somewhere; point `PLAYWRIGHT_MODULE_DIR`
at a directory whose `node_modules` contains `playwright`):
```
BASE_URL=http://127.0.0.1:8790 PLAYWRIGHT_MODULE_DIR=/path/with/node_modules/ node scripts/smoke.mjs   # 33 checks
```
Without the Go server, `npx vite preview --port 5199` serves `web/dist` for UI-only checks (the runner calls
then return 502, which is expected).

Animation or engine changes: measure frame timing before and after (rAF deltas and long tasks over ~5 s of
playback and of stepping, also at 4× CPU throttling via CDP); target p95 ≤ 20 ms and no long tasks (D-028).

## 3. Release flow (GitHub)
1. Work on a branch; small Conventional Commits; no AI attribution lines in commits or PRs.
2. Push the branch, open a pull request into `main` (`gh pr create`), wait for CI: *Web (types, build, index, lab
   tests)* (which also runs the story, extras and scene-layout validators), *Go tests (server, examples, race mode)*, *Verify content with real Go*.
3. Merge (merge commit) when green: `gh pr merge <n> --merge`.
4. Merging a change under `web/` triggers `pages.yml`, which publishes the static build to
   https://twilighty-abhi.github.io/design-with-machines-lab/ (no code runner there). Deep links are served by the
   SPA fallback `404.html`, so they return HTTP 404 with the app; that is expected.
5. `links.yml` checks external links weekly and is non-blocking; fix stale links when it fails.

## 4. Deploy the full app on the Linux host
On the host, in the repo checkout:
```
git fetch origin && git checkout main && git merge --ff-only origin/main
(cd web && npm ci && npm run build)
cd server
env GOROOT=$PWD/../toolchain/go GOTOOLCHAIN=local CGO_ENABLED=0 ../toolchain/go/bin/go build -trimpath -o golearn.new .
cp -p golearn golearn.prev && mv golearn.new golearn          # keep the previous binary for rollback
pkill -f '^./golearn' ; setsid nohup ./golearn -allow-host <tailnet-host-names> > /tmp/golearn.log 2>&1 < /dev/null &
```
- The server listens on `127.0.0.1:8790` and serves `../web/dist`; `-allow-host` lists the host names the tailnet
  proxy forwards. Expose it inside the tailnet with `tailscale serve` (already configured on the maintainer's
  host for port 8790). Startup logs `sandbox ok` and `race mode ok` when the runner works.
- Rollback: `mv golearn.prev golearn`, restart, and rebuild `web/dist` from the previous commit if the UI changed.
- `scripts/start.sh` builds and runs in the foreground (`-addr` to change the address).
- Open item: run it as a systemd service so it survives reboots.
- Pushing from another machine to the host's checkout: a branch that is checked out there cannot be pushed to
  directly; push to a side ref (e.g. `git push host branch:incoming`) and fast-forward on the host.

## 5. Running many agents in parallel (D-031)
1. Lead writes contracts first: types, catalog entries, routes and menu entries, validators.
2. Each agent gets a brief with exact file ownership, its own dev-server port, the validator commands and "do not
   commit"; shared files (`App.tsx`, `Layout.tsx`, `stories/catalog.ts`, `lib/search.ts`, `store/progress.ts`,
   `viz/scene/engine.ts`) have one owner at a time.
3. The lead re-runs the validators on each agent's files and commits them separately; out-of-area bugs are
   forwarded to the owning agent.
4. After content waves that insert story steps, re-check references with `node scripts/list-story-refs.ts`.
