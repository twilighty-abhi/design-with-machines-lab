# Design with Machines Lab server

Stdlib-only Go server (`module golearn`, `go 1.27`). It serves the built SPA (`web/dist`) and runs user Go
code with the pinned toolchain (`toolchain/go`, go1.27.5) inside a bubblewrap sandbox. See DECISIONS.md D-001/D-002.

```
cd server && GOROOT=../toolchain/go GOTOOLCHAIN=local CGO_ENABLED=0 ../toolchain/go/bin/go run .
```

| Flag | Default | |
|---|---|---|
| `-addr` | `127.0.0.1:8790` | loopback only by default |
| `-static` | `../web/dist` | SPA; unknown non-`/api` paths fall back to `index.html`; `/assets/*` get `max-age=31536000, immutable` |
| `-toolchain` | `../toolchain/go` | GOROOT of the pinned Go |
| `-workdir` | `../.cache/runner` | `jobs/` (temp dirs, wiped at start), `gocache/` (shared build cache), `bin/sandboxexec` |
| `-allow-host` | none | extra `Host` names to accept (e.g. a Tailscale name); loopback/`localhost` are always accepted |
| `-concurrency` | `4` | max jobs compiling/running at once |

At start the server builds `sandboxexec` (the in-sandbox limits helper, `sandboxexec/main.go`, embedded) with
the pinned toolchain, then probes bwrap by running that helper in the exact run sandbox. If the probe fails,
`/api/run` returns 503 and `/api/health` reports `sandbox:"none"`. **There is no unsandboxed fallback.**
A failed probe is retried at most every 30 s, so fixing the host does not need a restart.

## API

All `/api/*` POSTs require `Content-Type: application/json`, a body of at most 256 KiB and no unknown fields.

### `GET /api/health`
`{"go":"go1.27.5","sandbox":"bwrap","ok":true,"race":true}`. On failure: `{"go":"go1.27.5","sandbox":"none","ok":false,"error":"...","race":false,"raceError":"..."}`.
`go` is read from `toolchain/go/VERSION`. `race` says whether `race:true` runs are accepted (see "Race mode");
while it is `false`, `raceError` says why (`"race mode is still being checked"` for the first seconds after start).

### `POST /api/run`
Request: `{"code": string, "mode": "run"|"test" (default "run"), "testCode"?: string, "stdin"?: string, "race"?: bool}`.
`code` becomes `main.go`, `testCode` becomes `main_test.go` (required in test mode), plus `go.mod` (`module play`, `go 1.27`).

Response (200):
```jsonc
{
  "ok": true,               // compiled, exit 0, not timed out/truncated, and (test mode) every test passed
  "phase": "run",           // "compile" if compilation (or vet, in test mode) failed
  "stdout": "...", "stderr": "...",   // stderr holds compiler output in the compile phase
  "exitCode": 0,            // -1 if killed by a signal before bwrap could report
  "timedOut": false,
  "durationMs": 12,         // run phase wall time
  "compileMs": 410,         // extra
  "compileErrors": [{"file":"main.go","line":6,"col":14,"msg":"undefined: x"}],  // [] when compiled; `file` is extra
  "stdoutTruncated": false,
  "stderrTruncated": false, // extra
  "tests": [{"name":"TestAdd","passed":true,"skipped":false,"output":"..."}]       // test mode only; `skipped` is extra
}
```
Compiler output paths are rewritten to `./main.go:6:14: ...`. Continuation lines (`have/want`) are appended to the
previous error's `msg`. Subtests appear as `TestX/sub`. A skipped test has `passed:true, skipped:true`. A test that
started but never finished (panic/timeout) is reported as failed with its output.

Errors: 400 (validation: empty code, >64 KiB code/testCode/stdin, bad mode, `import "C"`), 403 (bad Host/Origin),
413, 415, 429 (rate limit, `Retry-After`), 503 (sandbox unavailable, race mode requested but unavailable, or queue
wait exceeded). Body `{"error": "..."}`.

With `race: true` the program (or test binary) is built with the race detector. A detected race prints
`WARNING: DATA RACE` reports on stderr and the program exits with status **66** (`ok:false`); in test mode the
racing test fails with `testing.go:...: race detected during execution of test`. See "Race mode" below.

### `POST /api/format`
`{"code"}` → `{"code","error"}` via `go/format` (no exec). On a syntax error `code` is returned unchanged and `error` is set.

## Sandbox design

**Compile** (`go build -o prog .` or `go test -c -o prog .`; the latter also runs vet) runs *inside* bwrap too:
read-only toolchain at `/go`, the job dir at `/work` (rw), the shared build cache at `/cache` (rw), tmpfs `/tmp`,
no network, explicit env only (`GOROOT=/go GOCACHE=/cache GOPATH=/tmp/gopath GOPROXY=off GOFLAGS=-mod=mod
CGO_ENABLED=0 GOTOOLCHAIN=local GOTELEMETRY=off GOWORK=off GOENV=off HOME=/tmp PATH=/go/bin`). Limits: 30 s wall,
60 s CPU/process, 8 GiB address space, 512 MiB file size, 512 tasks.

**Run**: `bwrap --unshare-all --unshare-user --disable-userns --die-with-parent --new-session --cap-drop ALL
--clearenv --hostname sandbox --proc /proc --dev /dev --size 16MiB --tmpfs /tmp --ro-bind sandboxexec /sandboxexec
--ro-bind prog /prog --chdir /tmp -- /sandboxexec <limits> -- /prog`.

- The root is an empty tmpfs: the only files are `/prog`, `/sandboxexec`, a fresh `/proc` (sandbox pid namespace),
  a minimal `/dev` (null, zero, random, urandom, tty, ...), and a 16 MiB `/tmp`. No `/etc`, `/usr`, `/home`, no shell.
- New network namespace: only a down/loopback `lo`; no DNS, no outbound connections.
- New user, pid, ipc, uts, cgroup namespaces; no capabilities; nested user namespaces disabled; `setsid`.
- Environment: only `HOME=/tmp TMPDIR=/tmp GOMAXPROCS=2 GOMEMLIMIT=256MiB`. The server's environment is never passed
  to any child process (bwrap is started with an empty env).
- `sandboxexec` sets rlimits (soft = hard) then `exec`s the program. Doing this *inside* the new user namespace
  matters for `RLIMIT_NPROC`: since Linux 5.14 it is counted per (user namespace, uid), so 64 means 64 tasks in this
  sandbox, not "64 processes for the whole desktop user".

| Limit | Run | Test mode |
|---|---|---|
| wall clock (kills process group) | 10 s | 15 s (and `-test.timeout=10s`) |
| RLIMIT_CPU | 10 s (SIGXCPU, SIGKILL +1 s) | 15 s |
| RLIMIT_AS | 1 GiB (the Go runtime reserves ~600 MiB of address space at start, so ~380 MiB of heap is usable) | same |
| GOMEMLIMIT | 256 MiB (soft; makes the GC work harder before the hard AS limit) | same |
| RLIMIT_NPROC | 64 tasks (threads count) | same |
| RLIMIT_FSIZE / NOFILE / CORE | 8 MiB / 64 / 0 | same |
| /tmp tmpfs | 16 MiB | same |
| stdout, stderr | 1 MiB each; on overflow the program is killed and `*Truncated` set | same |
| code, testCode, stdin | 64 KiB each | |
| concurrency / rate | 4 jobs at once (others queue, up to 90 s); 60 runs/min, burst 20, process-wide | |

### Race mode (`race: true`)

The race detector (ThreadSanitizer) needs cgo and reserves about 100 TiB of virtual address space for its
shadow memory, so the normal limits cannot apply as is (DECISIONS.md D-019):

- **Compile**: `go build -race -tags=netgo,osusergo -ldflags='-linkmode=external -extldflags=-static'` (or
  `go test -c -race ...`) with `CGO_ENABLED=1`. The compile sandbox additionally gets `/usr` read-only (gcc, binutils,
  libc headers and `libc.a`) and the `/lib`, `/lib64`, `/bin` symlinks; `PATH=/go/bin:/usr/bin`. The binary is
  linked statically, so the **run sandbox is unchanged**: still only `/prog` and `/sandboxexec`, no libc, no `/usr`.
  `import "C"` is still rejected, so user code never reaches gcc directly. Compile limit: 60 s.
- **Run**: no RLIMIT_AS (TSan segfaults at start under any RLIMIT_AS or RLIMIT_DATA up to 128 TiB). Real memory is
  bounded by a **cgroup v2** scope from the user's systemd manager instead:
  `systemd-run --user --scope -p MemoryMax=768M -p MemorySwapMax=0 -p TasksMax=64 -p CPUQuota=200% -p OOMPolicy=continue -- bwrap ...`.
  systemd-run execs bwrap in place, so the process-group kill and `Pdeathsig` work exactly as in normal mode. On
  overflow the kernel OOM-kills the program (exit 137) and the runner appends a note to stderr. All other limits
  (wall clock, RLIMIT_CPU/NPROC/FSIZE/NOFILE, tmpfs, output caps, GOMEMLIMIT) are unchanged; `GORACE=atexit_sleep_ms=0`
  is added to the environment (the race runtime otherwise sleeps 1 s at every exit).
- At most **2 race jobs** run at once (each also holds one of the 4 job slots), so race mode adds at most 1.5 GiB.
- **Availability**: at start the server compiles and runs a racy probe program through exactly this path in the
  background (a cold build cache compiles the race runtime, which can take a minute) and requires exit 66 plus a
  race report. Until it succeeds, `/api/health` says `race:false` and `race:true` requests get 503. A failed probe
  is retried at most every 60 s. **There is never a race run without the cgroup limit.** Requirements: `gcc` and
  `libc6-dev` in `/usr`, a running `systemd --user` manager with the memory controller delegated (the default on
  Ubuntu 24.04: `/sys/fs/cgroup/user.slice/user-$UID.slice/user@$UID.service/cgroup.controllers` lists `memory`).

| Measured (go1.27.5, kernel 7.0, 2026-12-23) | |
|---|---|
| racy program under RLIMIT_AS 1 GiB … 128 TiB, or RLIMIT_DATA 64 MiB … 128 TiB | SIGSEGV at start; works only unlimited |
| memory bomb (16 MiB slices) reaching the cgroup limit, `GOMEMLIMIT=256MiB` | heap ≈ 144 MiB at 512 MiB, ≈ 240 MiB at 768 MiB, ≈ 270–400 MiB at 1 GiB (RSS ≈ 3× heap) |
| `systemd-run --user --scope` overhead | ≈ 25 ms |
| tiny racy program, default `GORACE` vs `atexit_sleep_ms=0` | 1.03 s vs 0.07 s wall |
| race compile of a small program, warm cache (host under load) | 4–6 s (up to ~25 s at load average 100) |

Timeout handling: bwrap runs in its own process group with `Pdeathsig=SIGKILL`; on timeout or overflow the whole group
gets SIGKILL. The sandbox's pid-1 is bwrap with `--die-with-parent`, so when it dies the kernel kills every process
in the pid namespace. Job dirs are deleted after each request and `jobs/` is wiped at start.

HTTP hardening (the server is reachable by any web page the user visits, via the browser): `Host` must be loopback,
`localhost` or `-allow-host` (blocks DNS rebinding); an `Origin` header, if present, must match `Host`;
`Sec-Fetch-Site: cross-site` is refused; JSON content type is required (cross-site "simple" form posts are refused).

## Threat model

Single user, local machine. The code being run is the user's own or course content, but it is treated as
**untrusted**: a lesson could be malicious, a user could paste code from the internet, and any web page could try to
make the browser submit code. Goals: user code cannot read the user's files or secrets, cannot use the network,
cannot write outside its tmpfs, cannot outlive its time limit, and cannot exhaust the machine's memory, disk or pids.

## What is NOT protected (be honest)

- **Kernel attack surface.** bwrap is namespaces + no capabilities, not a VM. There is **no seccomp filter**: every
  syscall reachable by an unprivileged process in a user namespace is reachable. A kernel bug (user-namespace bugs are
  a classic class) can mean a full escape. For untrusted multi-tenant use you would want gVisor/Firecracker.
- **Ubuntu 24.04+ trade-off.** By default (`kernel.apparmor_restrict_unprivileged_userns=1`) bwrap cannot create user
  namespaces and the runner stays disabled. `scripts/setup.sh --install-apparmor` installs
  `/etc/apparmor.d/go-academy-bwrap`, which lets `/usr/bin/bwrap` (only) create user namespaces. That re-exposes the
  user-namespace kernel surface to *anything that can run bwrap* on this machine. The alternative would be a setuid
  bwrap, which is worse. Undo: `sudo apparmor_parser -R /etc/apparmor.d/go-academy-bwrap && sudo rm /etc/apparmor.d/go-academy-bwrap`.
- **No cgroups in normal mode.** Memory is bounded by RLIMIT_AS per process and tasks by RLIMIT_NPROC; there is no
  cgroup memory or pids controller and no CPU quota. (Race mode is the exception: it runs in a cgroup scope.) Four concurrent jobs can use up to ~4 GiB of address space and 8 CPUs worth of
  threads (GOMAXPROCS=2, but blocking syscalls add threads).
- **Compilation** of adversarial code runs the real compiler/linker/vet on it. It is sandboxed (no network, no home),
  but the build cache is shared and writable by every compile job. A toolchain bug that lets source code control what
  the compiler writes could poison the cache for later jobs. The compile limits (8 GiB AS, 30 s) are generous.
- **Race mode** trades RLIMIT_AS for a cgroup limit that depends on the systemd user manager (the probe refuses
  race mode without it). Race runs also execute the ThreadSanitizer C++ runtime, statically linked with glibc,
  inside the same run sandbox; and the race compile sandbox can read `/usr` (system binaries and libraries, no
  user data). The race binary is not run during compilation.
- **Information leaks inside the sandbox**: `/proc/cpuinfo`, `/proc/meminfo`, `/proc/version`, kernel uptime and
  similar host-wide facts are visible. The uid/gid inside equals the host uid. Timing side channels are not addressed.
- **Denial of service** of the app itself: a user can always fill the queue; the rate limiter is process-wide.
- **Network exposure**: binding `-addr` to a non-loopback address makes `/api/run` available to anyone who can reach
  it. There is no authentication. Keep the default unless the network is trusted (and then also set `-allow-host`).
- The protections assume Linux with bwrap ≥ 0.8 (`--disable-userns`, `--size`) and kernel ≥ 5.14 (per-namespace NPROC).

## Tests

```
cd server
export GOROOT=$PWD/../toolchain/go GOTOOLCHAIN=local CGO_ENABLED=0 PATH=$GOROOT/bin:$PATH
go vet ./... && go test ./...
```
The sandbox tests (`runner_test.go`) use the real bwrap and **fail** (they never skip) when the sandbox is unusable.
They cover: hello world, exit codes, compile error positions, cgo rejection, size limit, CPU loop and sleep timeouts,
no network (dial 1.1.1.1, DNS, interfaces), filesystem isolation (no `/etc/passwd`, no home, read-only `/prog`,
writable `/tmp`, nothing else in `/`), clean environment (a canary env var must not leak), memory bomb, exec of
`/bin/sh` (absent), self-re-exec fork bomb (NPROC), output flood (truncated, stopped before the timeout), file size
limit, stdin, 100k goroutines, and test mode (pass/fail/skip/subtests/vet errors).
`race_test.go` waits for the race probe and **fails** if race mode is unavailable. It covers: health, a racy
program (exit 66, `WARNING: DATA RACE`), the same program without `race` (exit 0), a clean program, test mode
(racy test fails, clean test passes), cgo still rejected, a memory bomb stopped by the cgroup (exit 137), 20k
goroutines, and the escape tests above (network, filesystem, env, exec, fork bomb, output flood, file size,
sleep timeout) rerun in race mode.
`api_test.go` and `parse_test.go` cover HTTP guards, rate limit, format, SPA fallback/caching and the parsers.
