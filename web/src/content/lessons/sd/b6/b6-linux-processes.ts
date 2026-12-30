import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

const exampleCode = String.raw`package main

import (
	"bufio"
	"fmt"
	"io"
	"os"
	"os/exec"
	"os/signal"
	"strings"
	"syscall"
	"time"
)

// child is what the re-executed binary runs.
func child(mode string) {
	if mode == "handler" {
		sigs := make(chan os.Signal, 1)
		signal.Notify(sigs, syscall.SIGTERM)
		fmt.Println("ready")
		s := <-sigs
		fmt.Println("caught", s, "- flushed state, exiting 0")
		os.Exit(0)
	}
	fmt.Println("ready")
	time.Sleep(time.Minute) // "work" until a signal ends us
}

// run starts this same binary as a child (fork+exec), waits until it is
// ready, sends sig and reports how the child ended.
func run(mode string, sig syscall.Signal) {
	self, err := os.Executable()
	if err != nil {
		panic(err)
	}
	cmd := exec.Command(self, mode)
	out, err := cmd.StdoutPipe()
	if err != nil {
		panic(err)
	}
	if err := cmd.Start(); err != nil {
		panic(err)
	}
	r := bufio.NewReader(out)
	if line, _ := r.ReadString('\n'); line != "ready\n" {
		panic("child not ready: " + line)
	}
	fmt.Printf("[%s] child is a separate process: %v; sending %v\n",
		mode, cmd.Process.Pid != os.Getpid(), sig)

	cmd.Process.Signal(sig)
	said, _ := io.ReadAll(r)
	cmd.Wait() // reap the child: no zombie left behind

	ws := cmd.ProcessState.Sys().(syscall.WaitStatus)
	if s := strings.TrimSpace(string(said)); s != "" {
		fmt.Println("  child said:", s)
	}
	if ws.Signaled() {
		fmt.Printf("  killed by signal %d (%v); a shell shows status %d\n",
			int(ws.Signal()), ws.Signal(), 128+int(ws.Signal()))
	} else {
		fmt.Println("  exited with status", ws.ExitStatus())
	}
}

func main() {
	if len(os.Args) > 1 {
		child(os.Args[1])
		return
	}
	run("handler", syscall.SIGTERM)
	run("no-handler", syscall.SIGTERM)
	run("handler", syscall.SIGKILL)
}`

const loopStarter = String.raw`package main

import (
	"fmt"
	"os"
	"syscall"
)

// Loop is the signal loop of a long-running daemon. It reads signals from sig
// (in production: signal.Notify(sig, syscall.SIGHUP, syscall.SIGTERM, os.Interrupt)).
//   - SIGHUP: call reload. A failed reload keeps the old config and the loop
//     keeps running.
//   - SIGTERM or os.Interrupt (SIGINT): stop and return that signal.
//   - Any other signal: ignore it.
//   - If sig is closed: return nil.
//
// It also returns how many reloads succeeded.
func Loop(sig <-chan os.Signal, reload func() error) (stoppedBy os.Signal, reloads int) {
	// TODO
	return nil, 0
}

func main() {
	sig := make(chan os.Signal, 3)
	sig <- syscall.SIGHUP
	sig <- syscall.SIGUSR1
	sig <- syscall.SIGTERM
	fmt.Println(Loop(sig, func() error { return nil }))
}
`

const loopSolution = String.raw`package main

import (
	"fmt"
	"os"
	"syscall"
)

// Loop is the signal loop of a long-running daemon. It reads signals from sig
// (in production: signal.Notify(sig, syscall.SIGHUP, syscall.SIGTERM, os.Interrupt)).
//   - SIGHUP: call reload. A failed reload keeps the old config and the loop
//     keeps running.
//   - SIGTERM or os.Interrupt (SIGINT): stop and return that signal.
//   - Any other signal: ignore it.
//   - If sig is closed: return nil.
//
// It also returns how many reloads succeeded.
func Loop(sig <-chan os.Signal, reload func() error) (stoppedBy os.Signal, reloads int) {
	for s := range sig {
		switch s {
		case syscall.SIGHUP:
			if err := reload(); err != nil {
				fmt.Println("reload failed, keeping old config:", err)
				continue
			}
			reloads++
		case syscall.SIGTERM, os.Interrupt:
			return s, reloads
		}
	}
	return nil, reloads
}

func main() {
	sig := make(chan os.Signal, 3)
	sig <- syscall.SIGHUP
	sig <- syscall.SIGUSR1
	sig <- syscall.SIGTERM
	fmt.Println(Loop(sig, func() error { return nil }))
}
`

const loopTest = String.raw`package main

import (
	"errors"
	"os"
	"syscall"
	"testing"
)

func TestReloadThenStop(t *testing.T) {
	sig := make(chan os.Signal, 6)
	for _, s := range []os.Signal{syscall.SIGHUP, syscall.SIGUSR1, syscall.SIGHUP, syscall.SIGHUP, syscall.SIGTERM, syscall.SIGHUP} {
		sig <- s
	}
	calls := 0
	reload := func() error {
		calls++
		if calls == 2 {
			return errors.New("config: parse error")
		}
		return nil
	}
	got, n := Loop(sig, reload)
	if got != syscall.SIGTERM {
		t.Fatalf("stoppedBy = %v, want SIGTERM", got)
	}
	if calls != 3 || n != 2 {
		t.Fatalf("reload called %d times with %d successes; want 3 calls, 2 successes (a failed reload must not stop the loop)", calls, n)
	}
	if len(sig) != 1 {
		t.Fatalf("%d signals left unread, want 1: Loop must return right after SIGTERM", len(sig))
	}
}

func TestInterruptStops(t *testing.T) {
	sig := make(chan os.Signal, 1)
	sig <- os.Interrupt
	if got, n := Loop(sig, func() error { t.Fatal("reload called"); return nil }); got != os.Interrupt || n != 0 {
		t.Fatalf("Loop = %v, %d; want interrupt, 0", got, n)
	}
}

func TestClosedChannel(t *testing.T) {
	sig := make(chan os.Signal, 1)
	sig <- syscall.SIGHUP
	close(sig)
	if got, n := Loop(sig, func() error { return nil }); got != nil || n != 1 {
		t.Fatalf("Loop = %v, %d; want <nil>, 1", got, n)
	}
}
`

const limitStarter = String.raw`package main

import (
	"errors"
	"fmt"
)

var ErrNotFound = errors.New("limit not found")

// Unlimited is returned for a limit shown as "unlimited".
const Unlimited = -1

// ParseLimit finds the row whose name column is exactly name (e.g.
// "Max open files") in the text of /proc/<pid>/limits and returns its soft
// and hard limits. Columns are separated by runs of two or more spaces.
func ParseLimit(limits, name string) (soft, hard int64, err error) {
	// TODO
	return 0, 0, nil
}

const sample = "Limit                     Soft Limit           Hard Limit           Units     \n" +
	"Max open files            1024                 524288               files     \n"

func main() {
	fmt.Println(ParseLimit(sample, "Max open files"))
}
`

const limitSolution = String.raw`package main

import (
	"errors"
	"fmt"
	"strconv"
	"strings"
)

var ErrNotFound = errors.New("limit not found")

// Unlimited is returned for a limit shown as "unlimited".
const Unlimited = -1

// ParseLimit finds the row whose name column is exactly name (e.g.
// "Max open files") in the text of /proc/<pid>/limits and returns its soft
// and hard limits. Columns are separated by runs of two or more spaces.
func ParseLimit(limits, name string) (soft, hard int64, err error) {
	for _, line := range strings.Split(limits, "\n") {
		col, rest, ok := strings.Cut(line, "  ")
		if !ok || col != name {
			continue
		}
		f := strings.Fields(rest)
		if len(f) < 2 {
			return 0, 0, fmt.Errorf("%s: malformed row %q", name, line)
		}
		if soft, err = parseValue(f[0]); err != nil {
			return 0, 0, err
		}
		if hard, err = parseValue(f[1]); err != nil {
			return 0, 0, err
		}
		return soft, hard, nil
	}
	return 0, 0, fmt.Errorf("%w: %q", ErrNotFound, name)
}

func parseValue(s string) (int64, error) {
	if s == "unlimited" {
		return Unlimited, nil
	}
	return strconv.ParseInt(s, 10, 64)
}

const sample = "Limit                     Soft Limit           Hard Limit           Units     \n" +
	"Max open files            1024                 524288               files     \n"

func main() {
	fmt.Println(ParseLimit(sample, "Max open files"))
}
`

const limitTest = String.raw`package main

import (
	"errors"
	"testing"
)

const limits = "Limit                     Soft Limit           Hard Limit           Units     \n" +
	"Max cpu time              unlimited            unlimited            seconds   \n" +
	"Max file size             unlimited            unlimited            bytes     \n" +
	"Max core file size        0                    unlimited            bytes     \n" +
	"Max processes             63304                63304                processes \n" +
	"Max open files            1024                 524288               files     \n" +
	"Max nice priority         0                    0                    \n" +
	"Max realtime timeout      unlimited            unlimited            us        \n"

func TestParseLimit(t *testing.T) {
	tests := []struct {
		name       string
		soft, hard int64
	}{
		{"Max open files", 1024, 524288},
		{"Max processes", 63304, 63304},
		{"Max cpu time", Unlimited, Unlimited},
		{"Max core file size", 0, Unlimited},
		{"Max file size", Unlimited, Unlimited},
		{"Max nice priority", 0, 0},
	}
	for _, tt := range tests {
		soft, hard, err := ParseLimit(limits, tt.name)
		if err != nil || soft != tt.soft || hard != tt.hard {
			t.Errorf("ParseLimit(%q) = %d, %d, %v; want %d, %d, nil", tt.name, soft, hard, err, tt.soft, tt.hard)
		}
	}
}

func TestParseLimitNotFound(t *testing.T) {
	for _, name := range []string{"Max open file", "Max stack size", "Max"} {
		if _, _, err := ParseLimit(limits, name); !errors.Is(err, ErrNotFound) {
			t.Errorf("ParseLimit(%q) error = %v, want one wrapping ErrNotFound", name, err)
		}
	}
}
`

export const lesson: Lesson = {
  id: 'b6-linux-processes',
  moduleId: 'b6-m1-linux',
  title: 'Linux processes, signals and file descriptors',
  minutes: 16,
  glossary: ['sd-pid-1', 'sd-zombie-process', 'sd-rlimit-nofile', 'graceful-shutdown', 'sd-disposability'],
  objectives: [
    'Describe how a Go binary becomes a process with fork/exec and how its parent learns its exit status with wait',
    'Explain what is special about PID 1 in a container: signal delivery and reaping orphans',
    'Predict what SIGTERM, SIGKILL, SIGHUP and SIGQUIT do to a Go program with and without signal.Notify',
    'Read exit codes such as 137 and 143 and connect them to signals',
    'Explain file descriptors and RLIMIT_NOFILE, and diagnose "too many open files"',
  ],
  skills: ['cloud', 'production'],
  intro: md(
    "Every Go service, in a VM, a container or a Kubernetes pod, is in the end a **Linux process**: a PID, an address space, a set of open file descriptors and a handful of limits. When a deploy cuts requests, when a pod exits with code 137, or when a service logs `accept: too many open files`, the explanation lives at this level, not in your Go code.",
    "This lesson covers the process facts a service engineer actually uses: how processes are started (`fork`/`exec`) and reaped (`wait`), what signals mean and how the Go runtime reacts to them, what is different when your program is **PID 1** inside a container, and how file descriptors and their limits work. The previous lesson in the course order on containers (`b6-cloud-containers`) shows the full graceful HTTP shutdown; here we look underneath it.",
  ),
  analogy: md(
    "A process is like an employee badge at a company. Someone already employed (the parent) **sponsors** a new hire (`fork`), who then gets trained for a completely different job (`exec`): same badge number, new skills. When the employee leaves, HR (the parent) must **file the exit paperwork** (`wait`); until then the name stays on the payroll as a ghost (a **zombie**). If the sponsor leaves first, the company founder (PID 1) inherits the paperwork.",
    "Signals are messages to the employee: `SIGTERM` is \"please wrap up and leave\", which a good employee handles by finishing the current task; `SIGKILL` is security walking them out, no questions asked. File descriptors are the employee's numbered keys (desk, cabinet, meeting room), and `ulimit` is the maximum size of their key ring.",
  ),
  visual: {
    spec: { kind: 'cloud', props: { scenario: 'linux-processes' } },
    caption: md(
      "Simulation (model). A small process tree under systemd: a supervisor `fork`s and `exec`s a `hello` server that opens file descriptors and binds `:8080`. Send `SIGTERM` with and without a handler, `SIGKILL`, `SIGSTOP`/`SIGCONT`; stop the supervisor from calling `wait()` to create zombies, then kill it to watch orphans being re-parented to PID 1. The `strace`-style trace shows the system calls behind each step.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'net', props: { scenario: 'tcp-handshake' } },
      caption: md(
        "Simulation (model). A listening socket is just another file descriptor; each accepted TCP connection gets one more. Watch a connection's life from SYN to `TIME_WAIT`: a busy proxy or client holds many of these, which is one way services run into their descriptor limit.",
      ),
    },
  ],
  internals: md(
    "### Starting a process: fork, exec, wait",
    "Linux creates processes by duplication. `fork` (in practice `clone`) copies the caller: same program, copy-on-write memory, **copies of all open file descriptors**; only the PID and parent PID differ. `execve` then replaces the program in that process with a new binary while keeping the PID and every descriptor not marked close-on-exec. Shells, systemd, container runtimes and Go's `os/exec` all start programs this way (Go uses `clone` + `execve` and marks its own descriptors close-on-exec, so children only inherit stdin/stdout/stderr and `ExtraFiles`).",
    "When a process exits, the kernel frees its memory and closes its descriptors, but keeps a small process-table entry holding the **exit status** until the parent calls `wait`/`waitpid`. A dead process that has not been waited for is a **zombie** (`Z` in `ps`). You cannot kill a zombie; only its parent's `wait` removes it. If the parent dies first, the orphan is re-parented to PID 1 (or the nearest \"subreaper\"), which is expected to reap it.",
    "### Signals",
    "A signal is an asynchronous notification from the kernel or another process (`kill(2)`). Each has a default action (terminate, terminate with core dump, ignore, stop, continue) that a program may replace with a handler, except `SIGKILL` and `SIGSTOP`, which cannot be caught, blocked or ignored (`signal(7)`). The ones a service meets:",
    "- `SIGTERM` (15): \"please stop\". Sent by `kill`, `docker stop`, systemd and the kubelet first.\n- `SIGKILL` (9): stop now, no cleanup. Sent after the grace period, and by the kernel OOM killer.\n- `SIGINT` (2): Ctrl-C in a terminal.\n- `SIGHUP` (1): terminal hung up; by convention daemons use it as \"reload your config\".\n- `SIGQUIT` (3): Ctrl+\\ in a terminal. For Go programs, a stack dump of every goroutine, then exit.\n- `SIGCHLD`: a child changed state; a supervisor's cue to call `wait`.",
    "### Exit statuses",
    "A process either **exits** with a status 0–255 or is **killed by a signal**. `waitpid` reports which. Shells and container runtimes fold both into one number: a signal death is shown as `128 + signal number`. So **137** = 128 + 9 (`SIGKILL`: OOM kill, or grace period exceeded) and **143** = 128 + 15 (`SIGTERM` with the default action). Kubernetes shows these as the container's last `exitCode`, with reason `OOMKilled` when the kernel OOM killer was responsible.",
    "### How the Go runtime treats signals",
    "From the `os/signal` documentation: by default `SIGHUP`, `SIGINT` and `SIGTERM` make a Go program **exit**; `SIGQUIT` (and the synchronous `SIGILL`, `SIGTRAP`, `SIGABRT`, ...) make it exit with a stack dump. `signal.Notify` disables the default action for the listed signals and delivers them to a channel instead; `signal.NotifyContext` turns them into a cancelled `context.Context`. Delivery to the channel is non-blocking, so the channel must be buffered.",
    "### PID 1 is special",
    "Inside a PID namespace, the first process is PID 1. The kernel does **not** apply a default action to PID 1 for a signal it has no handler for: an unhandled `SIGTERM` sent from inside the container is simply ignored. Container runtimes rely on the program handling it. Go installs handlers for all signals at start-up, so a Go PID 1 still dies on `SIGTERM` when it has not called `Notify`: the runtime re-raises the signal, and if it is still alive (the PID 1 case) it calls `exit(128+sig)` (runtime source, `dieFromSignal`, an implementation detail). PID 1 also inherits every orphan in the container. A Go server that never starts subprocesses has none; one that shells out to scripts that spawn background jobs can accumulate zombies, because nothing calls `wait` for them.",
    "### File descriptors and limits",
    "A file descriptor is a small integer index into the process's table of open files: regular files, pipes, sockets (each listening socket and each accepted connection), epoll instances, eventfds. 0, 1 and 2 are stdin, stdout and stderr. `RLIMIT_NOFILE` caps how many a process may hold; when it is reached, `open`, `socket` and `accept` fail with `EMFILE` (\"too many open files\"). Each limit has a **soft** value (enforced) and a **hard** ceiling (an unprivileged process may raise its soft limit up to the hard one). `/proc/<pid>/limits` shows them; `ulimit -n` and systemd's `LimitNOFILE=` set them.",
    "Since Go 1.19, the `syscall` package raises the soft `RLIMIT_NOFILE` towards the hard limit at start-up (and restores the original value for child processes started with `os/exec`), because Go does not use `select(2)` and so is not bound by its historical 1024 limit (Go 1.19 release notes). If the **hard** limit is low, Go cannot help: fix it in the unit file or container runtime.",
  ),
  deepDive: md(
    "### Watching it on a real machine",
    fence(`$ ps -o pid,ppid,stat,cmd --forest    # tree, state (S sleeping, Z zombie, T stopped)
$ cat /proc/$(pidof server)/limits      # soft and hard limits
$ ls /proc/$(pidof server)/fd | wc -l   # descriptors in use right now
$ kill -TERM $(pidof server)            # ask nicely
$ kill -QUIT $(pidof server)            # Go: dump all goroutine stacks to stderr, then exit
$ strace -f -e trace=process ./server   # clone, execve, wait4, exit_group`, 'bash'),
    "`kill -QUIT` is a useful last-resort diagnostic for a hung Go process: the stack dump shows what every goroutine is blocked on. It kills the process, so prefer `net/http/pprof`'s goroutine profile when the service is still answering.",
    "### Init processes for containers",
    "If a container runs many processes, or a program that does not reap children, run a minimal init as PID 1: `docker run --init` injects `tini`, which forwards signals to your program and reaps zombies. In Kubernetes, `shareProcessNamespace: true` makes the pod's pause container PID 1, which reaps zombies (but then your program is no longer PID 1 and gets normal default signal actions).",
  ),
  tradeoffs: md(
    "### Handle the signal, or let the default kill you?",
    "- **Default action (no `Notify`)**: simplest; the process dies at once on `SIGTERM`. Fine for batch jobs that are idempotent and can be retried, and for CLIs. Wrong for servers: every deploy cuts in-flight requests.\n- **`Notify` + graceful drain**: required for request-serving processes and consumers that must commit offsets or finish a unit of work. Costs code and a deadline you must choose below the platform's grace period. A drain that can hang turns every deploy into a `SIGKILL` anyway.\n- **`SIGHUP` reload vs restart**: an in-process reload keeps connections and caches warm, but adds a code path where config can change under running goroutines (needs atomic swaps) and where a bad config must be rejected safely. In orchestrated environments, rolling restarts on config change are often simpler and are the default for Kubernetes ConfigMap changes mounted as env vars.",
    "### Raising descriptor limits",
    "A higher `RLIMIT_NOFILE` lets a proxy or a busy server hold more connections. It does not make leaks harmless: a leak still exhausts any limit, just later and with more memory. Raise the hard limit to match real concurrency (connections + files + headroom), and monitor descriptor usage so leaks are visible long before the limit.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `[handler] child is a separate process: true; sending terminated
  child said: caught terminated - flushed state, exiting 0
  exited with status 0
[no-handler] child is a separate process: true; sending terminated
  killed by signal 15 (terminated); a shell shows status 143
[handler] child is a separate process: true; sending killed
  killed by signal 9 (killed); a shell shows status 137`,
  },
  walkthrough: [
    { lines: [15, 27], text: "The program plays both roles. Run with an argument, it is the **child**: in `handler` mode it registers for `SIGTERM` with `signal.Notify` (a buffered channel, as the docs require) and prints `ready` only after registering, so the parent never signals too early. In `no-handler` mode it keeps Go's default action." },
    { lines: [29, 43], text: "The parent re-executes its own binary (`os.Executable`) with `os/exec`. Under the hood that is `clone` + `execve`: a new PID running a fresh copy of the program. `StdoutPipe` gives the parent the read end of a pipe whose write end becomes the child's file descriptor 1." },
    { lines: [44, 49], text: "Reading `ready` from the pipe synchronizes the two processes without any sleep, which keeps the output deterministic." },
    { lines: [51, 53], text: "`Process.Signal` is `kill(2)`. The parent then reads whatever the child prints until the pipe closes (the child exited, so the kernel closed its descriptors) and calls `Wait`, which is `wait4`: it collects the exit status and frees the child's process-table entry. Skipping `Wait` would leave a zombie." },
    { lines: [55, 64], text: "`syscall.WaitStatus` distinguishes **exited with a status** from **killed by a signal**. The handler child exited normally with 0. The no-handler child was killed by signal 15. The `SIGKILL`ed child was killed by signal 9 even though it had a `SIGTERM` handler: `SIGKILL` cannot be caught. The `128 + n` numbers are what a shell, Docker or Kubernetes would show." },
    { lines: [67, 75], text: "`main` decides its role from the arguments and runs the three experiments in order." },
  ],
  failureExperiment: {
    spec: { kind: 'cloud', props: { scenario: 'linux-processes' } },
    instructions: md(
      "**In the simulation:**",
      "1. Turn off \"supervisor reaps children\", start `hello`, then `SIGKILL` it. It shows as a zombie (`Z`). Try `SIGKILL` on the zombie: nothing happens. Turn reaping back on and it disappears.\n2. Start two `hello` processes: the second fails to bind `:8080` because the first holds the listening socket. Kill the first and note that the kernel closes its descriptors and frees the port.\n3. Send `SIGSTOP`: the process keeps its memory and its port but gets no CPU, so connections hang rather than fail. That is what a frozen (not crashed) service looks like to clients.",
      "**In the Go example (real execution):**",
      "1. Change line 19 to `signal.Notify(sigs, syscall.SIGHUP)` and run. The `handler` child no longer handles `SIGTERM`, so it is killed with status 143 and never prints its message.\n2. Delete the `cmd.Wait()` call on line 53 and print `cmd.ProcessState == nil` instead: there is no status until you wait, and on a real host the child would sit in `ps` as `<defunct>`.",
      "Why: the kernel enforces the signal rules (`SIGKILL` always wins), the exit status is only delivered to a parent that asks for it, and a program only gets to clean up if it asked for the signal.",
    ),
  },
  production: md(
    "### Checklist for a Go service process",
    "- Handle `SIGTERM` (and `os.Interrupt` for local runs) with `signal.NotifyContext`; finish within a deadline below the platform's grace period (`terminationGracePeriodSeconds`, default 30 s; `docker stop`, default 10 s).\n- Start the binary directly (exec-form `ENTRYPOINT`, `ExecStart=` in systemd), never behind a shell that swallows signals.\n- If you start subprocesses, always `Wait` for them (or use `exec.CommandContext` and still `Wait`). If they spawn their own children, run under an init such as `tini`.\n- Set `LimitNOFILE=` (systemd) or the container runtime's `nofile` ulimit to a hard limit that fits your connection count; Go raises the soft limit for you.\n- Export descriptor usage and alert near the limit. The Prometheus Go client's process collector exposes `process_open_fds` and `process_max_fds`.\n- Read exit codes in incidents: 137 with reason `OOMKilled` is memory; 137 without it is usually a grace-period timeout; 143 is an unhandled `SIGTERM`; 2 is an unrecovered Go panic (a Go runtime crash exits with status 2), while `log.Fatal` exits with 1.",
  ),
  mistakes: [
    {
      title: 'Unbuffered channel passed to signal.Notify',
      wrong: `sigs := make(chan os.Signal)
signal.Notify(sigs, syscall.SIGTERM)`,
      right: `sigs := make(chan os.Signal, 1)
signal.Notify(sigs, syscall.SIGTERM)`,
      explanation: "`Notify` never blocks when sending; if nobody is receiving at that moment, the signal is dropped. With an unbuffered channel a `SIGTERM` that arrives while `main` is busy is lost and the process is later `SIGKILL`ed. `go vet` reports this (`misuse of unbuffered os.Signal channel as argument to signal.Notify`).",
    },
    {
      title: 'Starting subprocesses without Wait',
      wrong: `cmd := exec.Command("convert", in, out)
if err := cmd.Start(); err != nil {
	return err
}
return nil // never waited for`,
      right: `cmd := exec.CommandContext(ctx, "convert", in, out)
return cmd.Run() // Start + Wait`,
      explanation: "Each finished child stays a zombie until waited for, and its pipes stay open in the parent. In a long-running service this slowly fills the process table (`pids.max` in a container) and the descriptor table. `Run` and `Output` wait for you; if you need `Start`, pair it with `Wait`.",
    },
    {
      title: 'Leaking descriptors one request at a time',
      wrong: `resp, err := http.Get(url)
if err != nil {
	return err
}
data, err := io.ReadAll(resp.Body)`,
      right: `resp, err := http.Get(url)
if err != nil {
	return err
}
defer resp.Body.Close()
data, err := io.ReadAll(resp.Body)`,
      explanation: "An unclosed response body keeps its TCP connection (a descriptor) out of the pool. Under load the process hits `RLIMIT_NOFILE` and every `accept`, `dial` and `open` fails with `too many open files`. Raising the limit only delays it. Close bodies, files and rows, and watch `process_open_fds`.",
    },
  ],
  bestPractices: [
    "Treat SIGTERM as the normal way your service ends: handle it with signal.NotifyContext and finish within a deadline.",
    "Always pass a buffered channel to signal.Notify; go vet checks this.",
    "Read exit codes as 128 + signal: 137 (SIGKILL, often OOM or a grace-period timeout) and 143 (unhandled SIGTERM).",
    "Wait for every child process you start, and use an init (tini, docker run --init) if your container runs process trees.",
    "Size the hard RLIMIT_NOFILE for your real connection count, and monitor open descriptors to catch leaks early.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "A pod's container shows `Last State: Terminated, Reason: Error, Exit Code: 137` after every deploy, and each stop takes exactly 30 seconds. What is the most likely cause?",
      options: [
        'The container ran out of memory',
        'The process did not exit after SIGTERM, so it was SIGKILLed when the grace period ended',
        'The Go program panicked during shutdown',
        'The process exited with status 137 on purpose',
      ],
      answer: 1,
      explanation: "137 = 128 + 9, death by `SIGKILL`. An OOM kill would carry the reason `OOMKilled`. Stops taking exactly the grace period mean `SIGTERM` was ignored (for example a shell-form `ENTRYPOINT` swallowing it) or the drain hung, so the kubelet sent `SIGKILL` at 30 s. A Go panic exits with status 2.",
    },
    {
      kind: 'predict',
      prompt: "What does this program print?",
      code: `package main

import (
	"fmt"
	"syscall"
)

func main() {
	fmt.Println(int(syscall.SIGTERM), syscall.SIGTERM)
	fmt.Println(128+int(syscall.SIGKILL), syscall.SIGKILL)
}`,
      answer: `15 terminated
137 killed`,
      explanation: "On Linux `SIGTERM` is 15 and `SIGKILL` is 9. A `syscall.Signal` prints its description from Go's table of Linux signal names (`terminated`, `killed`). 128 + 9 = 137 is the exit status shells and container runtimes report for a `SIGKILL` death.",
    },
    {
      kind: 'mcq',
      prompt: "A Go program runs as PID 1 in a container and never calls `signal.Notify`. `docker stop` sends it `SIGTERM`. What happens?",
      options: [
        'Nothing: PID 1 ignores signals it has no handler for, so Docker SIGKILLs it after 10 s',
        'It exits promptly: the Go runtime installs its own handlers, so the default "exit" behaviour still happens',
        'It drains in-flight HTTP requests, then exits',
        'It dumps all goroutine stacks and exits',
      ],
      answer: 1,
      explanation: "The kernel's PID 1 rule only skips signals that have **no handler**. The Go runtime installs handlers at start-up and implements the documented default (exit on `SIGTERM`) itself, ending with `exit(128+sig)` when it is PID 1. It does not drain anything: that requires `Notify` and `Shutdown`. A stack dump is `SIGQUIT`'s behaviour. (A program behind a shell-form `ENTRYPOINT` is the case that hangs, because the shell is PID 1.)",
    },
    {
      kind: 'findbug',
      prompt: "This function runs in a long-lived server for every upload batch. After a few hours it starts failing with `too many open files`. Which line is the bug?",
      code: `func countLines(paths []string) (int, error) {
	total := 0
	for _, p := range paths {
		f, err := os.Open(p)
		if err != nil {
			return 0, err
		}
		n, err := lineCount(f)
		if err != nil {
			return 0, err
		}
		total += n
	}
	return total, nil
}`,
      bugLines: [4],
      explanation: "The file opened on line 4 is never closed, so every call leaks one descriptor per path until `RLIMIT_NOFILE` is reached. Close it after counting (`n, err := lineCount(f); f.Close()`), or move the body into a helper function with `defer f.Close()` so the close happens per iteration, not at the end of the loop.",
    },
  ],
  exercises: [
    {
      id: 'b6-linux-processes-ex1',
      title: 'A daemon signal loop',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `Loop(sig, reload)`, the signal-handling loop of a long-running daemon. The channel is injected so tests can send signals without the OS (in production it is fed by `signal.Notify`).",
        "- `syscall.SIGHUP`: call `reload`. Count successful reloads; a failed reload keeps the old config and the loop **keeps running**.\n- `syscall.SIGTERM` or `os.Interrupt`: return that signal immediately, without reading further signals.\n- Any other signal: ignore it.\n- If the channel is closed: return `nil`.",
      ),
      starter: loopStarter,
      solution: loopSolution,
      hints: [
        "`for s := range sig` ends by itself when the channel is closed.",
        "`os.Signal` values are comparable: a `switch s { case syscall.SIGHUP: ... case syscall.SIGTERM, os.Interrupt: ... }` works.",
        "Use `continue` after a failed reload so it is not counted.",
      ],
      check: { type: 'test', testCode: loopTest },
      expectedOutputDescription: "`go test` passes `TestReloadThenStop`, `TestInterruptStops` and `TestClosedChannel`.",
    },
    {
      id: 'b6-linux-processes-ex2',
      title: 'Read a limit from /proc/self/limits',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "`/proc/<pid>/limits` is a table: a name column (e.g. `Max open files`), then the soft limit, the hard limit and (sometimes) units, separated by runs of spaces. A value may be `unlimited`. A service can read it at start-up to log its real descriptor limit.",
        "Implement `ParseLimit(limits, name)` returning the soft and hard limits of the row whose name column is **exactly** `name`, with `Unlimited` (-1) for `unlimited`. Return an error wrapping `ErrNotFound` if there is no such row: `Max` or `Max open file` must not match `Max open files`. The text is passed in, so the tests do not depend on the machine.",
      ),
      starter: limitStarter,
      solution: limitSolution,
      hints: [
        "Names contain single spaces; columns are separated by at least two. `strings.Cut(line, \"  \")` splits off the name column.",
        "`strings.Fields` on the rest gives soft, hard and units.",
        "Wrap with `fmt.Errorf(\"%w: %q\", ErrNotFound, name)` so `errors.Is` works.",
      ],
      check: { type: 'test', testCode: limitTest },
      expectedOutputDescription: "`go test` passes `TestParseLimit` and `TestParseLimitNotFound`.",
    },
  ],
  realWorld: md(
    "- **Container stop sequence**: the Kubernetes Pod lifecycle documentation describes termination as `SIGTERM` to PID 1 of each container, a grace period (`terminationGracePeriodSeconds`, 30 s by default), then `SIGKILL`. `docker stop` does the same with a 10 s default.\n- **Init for containers**: Docker's `--init` flag runs `tini` as PID 1 for exactly the two PID 1 duties described here, forwarding signals and reaping zombies (Docker CLI reference; tini README).\n- **Go and file limits**: the Go 1.19 release notes document the automatic raise of the soft `RLIMIT_NOFILE`, motivated by programs hitting low default soft limits on some systems (go.dev/issue/46279).\n- **Exit codes in practice**: `137`/`OOMKilled` and `143` are among the most common container termination states seen in Kubernetes; the `128 + n` convention comes from POSIX shells.",
  ),
  goConnection: {
    lessons: ['l4-processes-threads', 'l4-graceful-shutdown', 'l4-context-cancel', 'l5-graceful-shutdown', 'l6-cli-unix-citizen', 'l7-k8s-probes-shutdown'],
    note: md(
      "In Go the process layer is reached through `os`, `os/exec`, `os/signal` and `syscall`: `exec.Cmd` wraps fork/exec/wait, `signal.Notify`/`NotifyContext` replace default signal actions, and `syscall.WaitStatus` decodes how a child ended. The Go track's concurrency level covers processes vs goroutines and signal-driven shutdown; the CLI lesson covers exit codes and stdin/stdout conventions for well-behaved Unix programs.",
    ),
  },
  summary: [
    'Processes are created with fork/exec and must be reaped with wait; an unreaped dead child is a zombie.',
    'SIGTERM asks a process to stop, SIGKILL cannot be caught; platforms send SIGTERM, wait a grace period, then SIGKILL.',
    'Exit status 128 + n means killed by signal n: 137 is SIGKILL, 143 is SIGTERM.',
    'Go exits on SIGTERM/SIGINT/SIGHUP by default and dumps stacks on SIGQUIT; signal.Notify (with a buffered channel) replaces that.',
    'PID 1 gets no default signal actions and inherits orphans; Go still exits on SIGTERM, but process trees need an init like tini.',
    'Every file, pipe and socket is a descriptor limited by RLIMIT_NOFILE; Go raises the soft limit, leaks still exhaust it.',
  ],
  furtherReading: [
    { title: 'signal(7) — Linux manual page', url: 'https://man7.org/linux/man-pages/man7/signal.7.html', kind: 'official' },
    { title: 'wait(2) — Linux manual page', url: 'https://man7.org/linux/man-pages/man2/wait.2.html', kind: 'official' },
    { title: 'getrlimit(2) — Linux manual page', url: 'https://man7.org/linux/man-pages/man2/getrlimit.2.html', kind: 'official' },
    { title: 'proc_pid_limits(5) — Linux manual page', url: 'https://man7.org/linux/man-pages/man5/proc_pid_limits.5.html', kind: 'official' },
    { title: 'os/signal package documentation', url: 'https://pkg.go.dev/os/signal', kind: 'package' },
    { title: 'Kubernetes docs: Pod lifecycle (termination)', url: 'https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/', kind: 'official' },
    { title: 'tini: a tiny but valid init for containers', url: 'https://github.com/krallin/tini', kind: 'repo' },
  ],
  thinking: {
    model:
      "A process is a numbered account the kernel keeps: an id, a parent, a table of open descriptors and a set of signal rules. Most production puzzles (zombies, hung shutdowns, 'too many open files', exit code 137) are about one of those four records not being cleaned up by whoever owns it.",
    questions: [
      "Who is this process's parent, and will that parent reap it when it exits?",
      'What happens when the platform sends SIGTERM: does the program catch it, and does it finish within the grace period?',
      'Is the program running as PID 1, where default signal actions do not apply and orphans are reparented to it?',
      'What does the exit code say: a normal status, or 128 plus a signal number?',
      'How many descriptors is it holding, and is that number growing with traffic?',
    ],
    approach: [
      'Read the exit status first: 137 means SIGKILL (often the OOM killer or a grace period that ran out), 143 means SIGTERM.',
      'Check the signal path end to end: what the orchestrator sends, how long it waits, and what the Go program does in its signal.Notify handler.',
      'For subprocesses, make sure every Start has a matching Wait, and run an init such as tini if the container spawns process trees.',
      'Watch open descriptor counts (ls /proc/PID/fd or a metric) under steady load; a rising line is a leak.',
      'Close every body, file and connection on every path, including errors, and bound shutdown with a context deadline.',
    ],
    rulesOfThumb: [
      'Pass a buffered channel to signal.Notify; an unbuffered one can miss the signal.',
      "Shutdown must finish well inside the platform's grace period, or SIGKILL finishes it for you.",
      'Every Start needs a Wait; every Open needs a Close.',
      'A single Go binary as PID 1 is fine for SIGTERM; a shell script or process tree as PID 1 usually needs an init.',
    ],
    misconceptions: [
      {
        myth: 'SIGKILL can be caught to clean up.',
        reality: 'SIGKILL and SIGSTOP cannot be caught, blocked or ignored; cleanup must happen on SIGTERM.',
      },
      {
        myth: 'Exit code 137 always means out of memory.',
        reality: 'It means the process was killed by SIGKILL; the OOM killer is one cause, a grace period running out is another.',
      },
    ],
    models: ['one-owner-per-resource', 'what-if-it-fails', 'run-it-in-your-head'],
  },
}
