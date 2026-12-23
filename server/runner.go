package main

import (
	"bytes"
	"context"
	_ "embed"
	"errors"
	"fmt"
	"go/parser"
	"go/token"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

//go:embed sandboxexec/main.go
var sandboxExecSource []byte

// Limits for one job. Defaults are in defaultLimits.
type Limits struct {
	MaxCodeBytes   int
	MaxStdinBytes  int
	CompileTimeout time.Duration
	RunTimeout     time.Duration
	TestTimeout    time.Duration
	MaxOutputBytes int // per stream (stdout, stderr)

	// Inside the run sandbox (applied by sandboxexec, soft == hard).
	CPUSeconds  uint64
	AddressMem  uint64 // RLIMIT_AS; the Go runtime needs ~600 MiB of it just to start
	GoMemLimit  string // GOMEMLIMIT for the user program
	FileSize    uint64
	OpenFiles   uint64
	Tasks       uint64 // RLIMIT_NPROC, counted per sandbox (see sandboxexec)
	GoMaxProcs  int
	TmpfsBytes  uint64
	Concurrency int
}

var defaultLimits = Limits{
	MaxCodeBytes:   64 << 10,
	MaxStdinBytes:  64 << 10,
	CompileTimeout: 30 * time.Second,
	RunTimeout:     10 * time.Second,
	TestTimeout:    15 * time.Second,
	MaxOutputBytes: 1 << 20,
	CPUSeconds:     10,
	AddressMem:     1 << 30,
	GoMemLimit:     "256MiB",
	FileSize:       8 << 20,
	OpenFiles:      64,
	Tasks:          64,
	GoMaxProcs:     2,
	TmpfsBytes:     16 << 20,
	Concurrency:    4,
}

// RunRequest is the body of POST /api/run.
type RunRequest struct {
	Code     string `json:"code"`
	Mode     string `json:"mode"` // "run" | "test"
	TestCode string `json:"testCode,omitempty"`
	Stdin    string `json:"stdin,omitempty"`
}

// RunResult is the response of POST /api/run.
type RunResult struct {
	OK              bool           `json:"ok"`
	Phase           string         `json:"phase"` // "compile" | "run"
	Stdout          string         `json:"stdout"`
	Stderr          string         `json:"stderr"`
	ExitCode        int            `json:"exitCode"`
	TimedOut        bool           `json:"timedOut"`
	DurationMs      int64          `json:"durationMs"`
	CompileMs       int64          `json:"compileMs"`
	CompileErrors   []CompileError `json:"compileErrors"`
	StdoutTruncated bool           `json:"stdoutTruncated"`
	StderrTruncated bool           `json:"stderrTruncated"`
	Tests           []TestResult   `json:"tests,omitempty"`
}

// ErrBadRequest marks validation errors (HTTP 400).
var ErrBadRequest = errors.New("bad request")

// ErrSandboxUnavailable means bwrap cannot be used; we never run unsandboxed.
var ErrSandboxUnavailable = errors.New("sandbox unavailable")

// Executor runs Go code. The bwrap implementation is the only one today; the
// interface leaves room for a WASM or remote sandbox (DECISIONS.md D-002).
type Executor interface {
	Run(ctx context.Context, req RunRequest) (*RunResult, error)
	Health() Health
}

// Health is the body of GET /api/health.
type Health struct {
	Go      string `json:"go"`
	Sandbox string `json:"sandbox"` // "bwrap" | "none"
	OK      bool   `json:"ok"`
	Error   string `json:"error,omitempty"`
}

// BwrapRunner compiles with the pinned toolchain and runs inside bubblewrap.
type BwrapRunner struct {
	goroot    string
	goVersion string
	workdir   string
	jobsDir   string
	cacheDir  string
	helper    string
	bwrap     string
	lim       Limits
	sem       chan struct{}
	log       *slog.Logger

	mu         sync.Mutex
	sandboxErr error
	probedAt   time.Time
}

// NewBwrapRunner prepares directories, builds the sandbox helper and probes
// bwrap. A failed probe is not an error: Health reports it and Run refuses.
func NewBwrapRunner(toolchain, workdir string, lim Limits, log *slog.Logger) (*BwrapRunner, error) {
	goroot, err := filepath.Abs(toolchain)
	if err != nil {
		return nil, err
	}
	workdir, err = filepath.Abs(workdir)
	if err != nil {
		return nil, err
	}
	vb, err := os.ReadFile(filepath.Join(goroot, "VERSION"))
	if err != nil {
		return nil, fmt.Errorf("toolchain not found at %s (run scripts/setup.sh): %w", goroot, err)
	}
	r := &BwrapRunner{
		goroot:    goroot,
		goVersion: strings.TrimSpace(strings.SplitN(string(vb), "\n", 2)[0]),
		workdir:   workdir,
		jobsDir:   filepath.Join(workdir, "jobs"),
		cacheDir:  filepath.Join(workdir, "gocache"),
		helper:    filepath.Join(workdir, "bin", "sandboxexec"),
		lim:       lim,
		sem:       make(chan struct{}, max(1, lim.Concurrency)),
		log:       log,
	}
	// Stale job dirs from a crash are removed; the build cache is kept.
	_ = os.RemoveAll(r.jobsDir)
	for _, d := range []string{r.jobsDir, r.cacheDir, filepath.Dir(r.helper)} {
		if err := os.MkdirAll(d, 0o700); err != nil {
			return nil, err
		}
	}
	if err := r.buildHelper(); err != nil {
		return nil, fmt.Errorf("build sandbox helper: %w", err)
	}
	r.bwrap, err = exec.LookPath("bwrap")
	if err != nil {
		r.bwrap = "/usr/bin/bwrap"
	}
	r.probe()
	return r, nil
}

// hostGoEnv is the explicit environment for trusted toolchain invocations on
// the host (building our own helper). Nothing is inherited from the server.
func (r *BwrapRunner) hostGoEnv(home string) []string {
	return []string{
		"GOROOT=" + r.goroot,
		"GOCACHE=" + r.cacheDir,
		"GOPATH=" + filepath.Join(r.workdir, "gopath"),
		"GOPROXY=off", "GOFLAGS=-mod=mod", "CGO_ENABLED=0", "GOTOOLCHAIN=local",
		"GOTELEMETRY=off", "GOWORK=off", "GOENV=off",
		"HOME=" + home,
		"PATH=" + filepath.Join(r.goroot, "bin"),
	}
}

func (r *BwrapRunner) buildHelper() error {
	src := filepath.Join(r.workdir, "helper-src")
	if err := os.MkdirAll(src, 0o700); err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(src, "go.mod"), []byte("module sandboxexec\n\ngo 1.27\n"), 0o600); err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(src, "main.go"), sandboxExecSource, 0o600); err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	tmp := r.helper + ".tmp"
	cmd := exec.CommandContext(ctx, filepath.Join(r.goroot, "bin", "go"), "build", "-trimpath", "-o", tmp, ".")
	cmd.Dir = src
	cmd.Env = r.hostGoEnv(src)
	if out, err := cmd.CombinedOutput(); err != nil {
		return fmt.Errorf("%v: %s", err, out)
	}
	return os.Rename(tmp, r.helper)
}

// probe runs the helper inside the exact run-sandbox configuration.
func (r *BwrapRunner) probe() {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	args := append(r.runSandboxArgs(r.helper), "/sandboxexec", "-probe")
	cmd := exec.CommandContext(ctx, r.bwrap, args...)
	cmd.Env = []string{}
	out, err := cmd.CombinedOutput()
	if err == nil && !strings.Contains(string(out), "sandbox-ok") {
		err = errors.New("unexpected probe output")
	}
	if err != nil {
		err = fmt.Errorf("bwrap probe failed: %v: %s%s", err, strings.TrimSpace(string(out)), bwrapHint(string(out)))
		r.log.Error("sandbox unavailable; /api/run is disabled", "err", err)
	} else {
		r.log.Info("sandbox ok", "bwrap", r.bwrap, "go", r.goVersion)
	}
	r.mu.Lock()
	r.sandboxErr, r.probedAt = err, time.Now()
	r.mu.Unlock()
}

func bwrapHint(out string) string {
	if b, _ := os.ReadFile("/proc/sys/kernel/apparmor_restrict_unprivileged_userns"); strings.TrimSpace(string(b)) == "1" &&
		(strings.Contains(out, "uid map") || strings.Contains(out, "RTM_NEWADDR") || strings.Contains(out, "Operation not permitted") || strings.Contains(out, "Permission denied")) {
		return " (AppArmor restricts unprivileged user namespaces; see server/README.md \"Ubuntu 24.04+\")"
	}
	return ""
}

func (r *BwrapRunner) sandboxError() error {
	r.mu.Lock()
	err, at := r.sandboxErr, r.probedAt
	r.mu.Unlock()
	if err != nil && time.Since(at) > 30*time.Second {
		r.probe() // the admin may have fixed it; re-check at most every 30s
		r.mu.Lock()
		err = r.sandboxErr
		r.mu.Unlock()
	}
	return err
}

func (r *BwrapRunner) Health() Health {
	h := Health{Go: r.goVersion, Sandbox: "bwrap", OK: true}
	if err := r.sandboxError(); err != nil {
		h.Sandbox, h.OK, h.Error = "none", false, err.Error()
	}
	return h
}

// baseSandboxArgs: fresh namespaces of every kind (incl. network), empty
// tmpfs root, no environment, no capabilities, no nested user namespaces.
func (r *BwrapRunner) baseSandboxArgs() []string {
	return []string{
		"--unshare-all", "--unshare-user", "--disable-userns",
		"--die-with-parent", "--new-session",
		"--cap-drop", "ALL",
		"--clearenv",
		"--hostname", "sandbox",
		"--proc", "/proc",
		"--dev", "/dev",
		"--size", strconv.FormatUint(r.lim.TmpfsBytes, 10), "--tmpfs", "/tmp",
		"--ro-bind", r.helper, "/sandboxexec",
	}
}

// runSandboxArgs: only the program binary and the helper are visible.
func (r *BwrapRunner) runSandboxArgs(prog string) []string {
	a := r.baseSandboxArgs()
	a = append(a,
		"--ro-bind", prog, "/prog",
		"--setenv", "HOME", "/tmp",
		"--setenv", "TMPDIR", "/tmp",
		"--setenv", "GOMAXPROCS", strconv.Itoa(r.lim.GoMaxProcs),
		"--setenv", "GOMEMLIMIT", r.lim.GoMemLimit,
		"--chdir", "/tmp",
		"--unsetenv", "PWD",
		// bwrap's root is a writable tmpfs; make it read-only. /tmp is its own mount and stays writable.
		"--remount-ro", "/",
		"--",
	)
	return a
}

// compileSandboxArgs: read-only toolchain, writable job dir and build cache.
func (r *BwrapRunner) compileSandboxArgs(jobDir string) []string {
	a := r.baseSandboxArgs()
	a = append(a,
		"--ro-bind", r.goroot, "/go",
		"--bind", jobDir, "/work",
		"--bind", r.cacheDir, "/cache",
		// The toolchain's $WORK can exceed the small /tmp tmpfs on a cold cache,
		// so compile temp files live in the job dir (removed after each job).
		"--dir", "/work/.gotmp",
		"--chdir", "/work",
	)
	for _, kv := range [][2]string{
		{"GOROOT", "/go"}, {"GOCACHE", "/cache"}, {"GOPATH", "/tmp/gopath"},
		{"GOPROXY", "off"}, {"GOFLAGS", "-mod=mod"}, {"CGO_ENABLED", "0"},
		{"GOTOOLCHAIN", "local"}, {"GOTELEMETRY", "off"}, {"GOWORK", "off"}, {"GOENV", "off"},
		{"HOME", "/tmp"}, {"TMPDIR", "/work/.gotmp"}, {"GOTMPDIR", "/work/.gotmp"}, {"PATH", "/go/bin"},
	} {
		a = append(a, "--setenv", kv[0], kv[1])
	}
	return append(a, "--unsetenv", "PWD", "--remount-ro", "/", "--")
}

func (r *BwrapRunner) validate(req *RunRequest) error {
	if req.Mode == "" {
		req.Mode = "run"
	}
	if req.Mode != "run" && req.Mode != "test" {
		return fmt.Errorf("%w: mode must be \"run\" or \"test\"", ErrBadRequest)
	}
	if strings.TrimSpace(req.Code) == "" {
		return fmt.Errorf("%w: code is empty", ErrBadRequest)
	}
	if len(req.Code) > r.lim.MaxCodeBytes || len(req.TestCode) > r.lim.MaxCodeBytes {
		return fmt.Errorf("%w: code larger than %d bytes", ErrBadRequest, r.lim.MaxCodeBytes)
	}
	if len(req.Stdin) > r.lim.MaxStdinBytes {
		return fmt.Errorf("%w: stdin larger than %d bytes", ErrBadRequest, r.lim.MaxStdinBytes)
	}
	if req.Mode == "test" && strings.TrimSpace(req.TestCode) == "" {
		return fmt.Errorf("%w: test mode needs testCode", ErrBadRequest)
	}
	for name, src := range map[string]string{"main.go": req.Code, "main_test.go": req.TestCode} {
		if src == "" {
			continue
		}
		f, err := parser.ParseFile(token.NewFileSet(), name, src, parser.ImportsOnly)
		if err != nil {
			continue // the compiler reports syntax errors with positions
		}
		for _, imp := range f.Imports {
			if imp.Path.Value == `"C"` {
				return fmt.Errorf("%w: cgo (import \"C\") is not supported", ErrBadRequest)
			}
		}
	}
	return nil
}

// Run compiles and executes one job. Errors are infrastructure or validation
// failures; compile errors and program failures are reported in the result.
func (r *BwrapRunner) Run(ctx context.Context, req RunRequest) (*RunResult, error) {
	if err := r.validate(&req); err != nil {
		return nil, err
	}
	if err := r.sandboxError(); err != nil {
		return nil, fmt.Errorf("%w: %v", ErrSandboxUnavailable, err)
	}
	select {
	case r.sem <- struct{}{}:
		defer func() { <-r.sem }()
	case <-ctx.Done():
		return nil, ctx.Err()
	}

	jobDir, err := os.MkdirTemp(r.jobsDir, "job-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(jobDir)

	files := map[string]string{
		"go.mod":  "module play\n\ngo 1.27\n",
		"main.go": req.Code,
	}
	if req.Mode == "test" {
		files["main_test.go"] = req.TestCode
	}
	for name, content := range files {
		if err := os.WriteFile(filepath.Join(jobDir, name), []byte(content), 0o600); err != nil {
			return nil, err
		}
	}

	res := &RunResult{Phase: "compile", CompileErrors: []CompileError{}}

	// Compile (inside the sandbox, no network).
	buildArgs := []string{"build", "-o", "prog", "."}
	if req.Mode == "test" {
		buildArgs = []string{"test", "-c", "-o", "prog", "."}
	}
	args := r.compileSandboxArgs(jobDir)
	args = append(args, "/sandboxexec",
		"-cpu", "60", "-as", strconv.FormatUint(8<<30, 10), "-fsize", strconv.FormatUint(512<<20, 10),
		"-nofile", "1024", "-nproc", "512", "--", "/go/bin/go")
	args = append(args, buildArgs...)
	start := time.Now()
	cr := r.exec(ctx, args, "", r.lim.CompileTimeout, 256<<10)
	res.CompileMs = time.Since(start).Milliseconds()
	if cr.err != nil {
		return nil, cr.err
	}
	if cr.timedOut || cr.exitCode != 0 {
		out := cleanCompilerOutput(cr.stdout.String()+cr.stderr.String(), jobDir)
		res.Stderr = out
		res.ExitCode = cr.exitCode
		res.TimedOut = cr.timedOut
		res.CompileErrors = parseCompileErrors(out)
		if cr.timedOut {
			res.Stderr += fmt.Sprintf("\n[compile timed out after %s]", r.lim.CompileTimeout)
		}
		r.log.Info("job", "mode", req.Mode, "phase", "compile", "ok", false, "errors", len(res.CompileErrors), "compileMs", res.CompileMs)
		return res, nil
	}

	// Run.
	res.Phase = "run"
	timeout := r.lim.RunTimeout
	progArgs := []string{"/prog"}
	if req.Mode == "test" {
		timeout = r.lim.TestTimeout
		progArgs = append(progArgs, "-test.v", "-test.count=1", "-test.timeout=10s")
	}
	cpu := r.lim.CPUSeconds
	if req.Mode == "test" {
		cpu = uint64(timeout / time.Second)
	}
	args = r.runSandboxArgs(filepath.Join(jobDir, "prog"))
	args = append(args, "/sandboxexec",
		"-cpu", strconv.FormatUint(cpu, 10),
		"-as", strconv.FormatUint(r.lim.AddressMem, 10),
		"-fsize", strconv.FormatUint(r.lim.FileSize, 10),
		"-nofile", strconv.FormatUint(r.lim.OpenFiles, 10),
		"-nproc", strconv.FormatUint(r.lim.Tasks, 10),
		"--")
	args = append(args, progArgs...)
	start = time.Now()
	rr := r.exec(ctx, args, req.Stdin, timeout, r.lim.MaxOutputBytes)
	res.DurationMs = time.Since(start).Milliseconds()
	if rr.err != nil {
		return nil, rr.err
	}
	res.Stdout, res.Stderr = rr.stdout.String(), rr.stderr.String()
	res.StdoutTruncated, res.StderrTruncated = rr.stdout.truncated, rr.stderr.truncated
	res.ExitCode, res.TimedOut = rr.exitCode, rr.timedOut
	if rr.timedOut {
		res.Stderr += fmt.Sprintf("\n[program killed: wall-clock limit of %s exceeded]", timeout)
	} else if rr.overflow {
		res.Stderr += fmt.Sprintf("\n[program stopped: output exceeded %d bytes]", r.lim.MaxOutputBytes)
	}
	res.OK = !rr.timedOut && !rr.overflow && rr.exitCode == 0
	if req.Mode == "test" {
		res.Tests = parseTestOutput(res.Stdout)
		for _, t := range res.Tests {
			if !t.Passed {
				res.OK = false
			}
		}
	}
	r.log.Info("job", "mode", req.Mode, "phase", "run", "ok", res.OK, "exit", res.ExitCode,
		"timedOut", res.TimedOut, "durationMs", res.DurationMs, "compileMs", res.CompileMs)
	return res, nil
}

type execResult struct {
	stdout, stderr *cappedBuffer
	exitCode       int
	timedOut       bool
	overflow       bool
	err            error
}

// exec starts bwrap in its own process group and kills the whole group on
// timeout, output overflow, or request cancellation. bwrap's pid namespace
// init dies with it (--die-with-parent), taking every sandboxed process along.
func (r *BwrapRunner) exec(ctx context.Context, args []string, stdin string, timeout time.Duration, maxOut int) execResult {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	cmd := exec.Command(r.bwrap, args...)
	cmd.Env = []string{} // nothing from the server's environment
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true, Pdeathsig: syscall.SIGKILL}
	if stdin != "" {
		cmd.Stdin = strings.NewReader(stdin)
	}
	var once sync.Once
	overflowed := false
	kill := func() {
		once.Do(func() {
			if cmd.Process != nil {
				_ = syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
			}
		})
	}
	var omu sync.Mutex
	onOverflow := func() {
		omu.Lock()
		overflowed = true
		omu.Unlock()
		kill()
	}
	stdout := &cappedBuffer{max: maxOut, onOverflow: onOverflow}
	stderr := &cappedBuffer{max: maxOut, onOverflow: onOverflow}
	cmd.Stdout, cmd.Stderr = stdout, stderr
	cmd.WaitDelay = 2 * time.Second

	if err := cmd.Start(); err != nil {
		return execResult{err: fmt.Errorf("start sandbox: %w", err)}
	}
	done := make(chan error, 1)
	go func() { done <- cmd.Wait() }()
	var waitErr error
	timedOut := false
	select {
	case waitErr = <-done:
	case <-ctx.Done():
		timedOut = errors.Is(ctx.Err(), context.DeadlineExceeded)
		kill()
		waitErr = <-done
	}
	// Belt and braces: nothing in the group survives.
	kill()
	res := execResult{stdout: stdout, stderr: stderr, timedOut: timedOut}
	omu.Lock()
	res.overflow = overflowed
	omu.Unlock()
	if cmd.ProcessState != nil {
		res.exitCode = cmd.ProcessState.ExitCode()
	} else if waitErr != nil {
		res.exitCode = -1
	}
	var ee *exec.ExitError
	if waitErr != nil && !errors.As(waitErr, &ee) && !errors.Is(waitErr, exec.ErrWaitDelay) && !timedOut {
		res.err = waitErr
	}
	if ctx.Err() != nil && !timedOut {
		res.err = ctx.Err() // client went away
	}
	return res
}

// cappedBuffer keeps the first max bytes and reports overflow once.
type cappedBuffer struct {
	mu         sync.Mutex
	buf        bytes.Buffer
	max        int
	truncated  bool
	onOverflow func()
}

func (c *cappedBuffer) Write(p []byte) (int, error) {
	c.mu.Lock()
	n := len(p)
	room := c.max - c.buf.Len()
	fire := false
	if room >= len(p) {
		c.buf.Write(p)
	} else {
		if room > 0 {
			c.buf.Write(p[:room])
		}
		if !c.truncated {
			c.truncated, fire = true, true
		}
	}
	c.mu.Unlock()
	if fire && c.onOverflow != nil {
		c.onOverflow()
	}
	return n, nil
}

func (c *cappedBuffer) String() string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return strings.ToValidUTF8(c.buf.String(), "�")
}
