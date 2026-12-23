package main

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"os"
	"strings"
	"sync"
	"testing"
)

// These tests exercise the real sandbox. They FAIL (not skip) when bwrap is
// unusable: silently skipping security tests would hide a broken sandbox.

var (
	testRunnerOnce sync.Once
	testRunner     *BwrapRunner
	testRunnerErr  error
)

func runner(t *testing.T) *BwrapRunner {
	t.Helper()
	testRunnerOnce.Do(func() {
		// A canary in the server environment; TestEnvironmentIsClean checks it never leaks.
		os.Setenv("GOLEARN_SECRET_CANARY", "leak")
		log := slog.New(slog.NewTextHandler(io.Discard, nil))
		if testing.Verbose() {
			log = slog.New(slog.NewTextHandler(os.Stderr, nil))
		}
		testRunner, testRunnerErr = NewBwrapRunner("../toolchain/go", "../.cache/runner-test", defaultLimits, log)
	})
	if testRunnerErr != nil {
		t.Fatalf("runner init: %v", testRunnerErr)
	}
	if h := testRunner.Health(); !h.OK {
		t.Fatalf("sandbox unavailable: %s", h.Error)
	}
	return testRunner
}

func run(t *testing.T, req RunRequest) *RunResult {
	t.Helper()
	t.Parallel()
	res, err := runner(t).Run(context.Background(), req)
	if err != nil {
		t.Fatalf("Run: %v", err)
	}
	return res
}

func prog(body string, imports ...string) string {
	var b strings.Builder
	b.WriteString("package main\n\n")
	if len(imports) > 0 {
		b.WriteString("import (\n")
		for _, i := range imports {
			b.WriteString("\t\"" + i + "\"\n")
		}
		b.WriteString(")\n\n")
	}
	b.WriteString("func main() {\n" + body + "\n}\n")
	return b.String()
}

func TestHealth(t *testing.T) {
	h := runner(t).Health()
	if h.Go != "go1.27.5" || h.Sandbox != "bwrap" || !h.OK {
		t.Fatalf("health = %+v", h)
	}
}

func TestHelloWorld(t *testing.T) {
	res := run(t, RunRequest{Code: prog(`fmt.Println("hello, world")`, "fmt")})
	if !res.OK || res.Stdout != "hello, world\n" || res.ExitCode != 0 || res.Phase != "run" {
		t.Fatalf("res = %+v", res)
	}
	if len(res.CompileErrors) != 0 {
		t.Fatalf("unexpected compile errors: %+v", res.CompileErrors)
	}
}

func TestExitCode(t *testing.T) {
	res := run(t, RunRequest{Code: prog(`os.Exit(3)`, "os")})
	if res.OK || res.ExitCode != 3 || res.Phase != "run" {
		t.Fatalf("res = %+v", res)
	}
}

func TestCompileError(t *testing.T) {
	code := "package main\n\nimport \"fmt\"\n\nfunc main() {\n\tfmt.Println(x)\n}\n"
	res := run(t, RunRequest{Code: code})
	if res.OK || res.Phase != "compile" {
		t.Fatalf("res = %+v", res)
	}
	if len(res.CompileErrors) != 1 {
		t.Fatalf("compileErrors = %+v (stderr %q)", res.CompileErrors, res.Stderr)
	}
	e := res.CompileErrors[0]
	if e.File != "main.go" || e.Line != 6 || e.Col != 14 || !strings.Contains(e.Msg, "undefined: x") {
		t.Fatalf("error = %+v", e)
	}
	if !strings.Contains(res.Stderr, "./main.go:6:14: undefined: x") || strings.Contains(res.Stderr, "runner-test") {
		t.Fatalf("stderr not cleaned: %q", res.Stderr)
	}
}

func TestRejectCgo(t *testing.T) {
	t.Parallel()
	_, err := runner(t).Run(context.Background(), RunRequest{Code: "package main\n\nimport \"C\"\n\nfunc main() {}\n"})
	if err == nil || !strings.Contains(err.Error(), "cgo") {
		t.Fatalf("err = %v", err)
	}
}

func TestCodeTooLarge(t *testing.T) {
	t.Parallel()
	_, err := runner(t).Run(context.Background(), RunRequest{Code: prog("") + strings.Repeat("//", 40<<10)})
	if err == nil {
		t.Fatal("expected size error")
	}
}

func TestInfiniteLoopTimesOut(t *testing.T) {
	res := run(t, RunRequest{Code: prog(`for {}`)})
	if res.OK || !res.TimedOut {
		t.Fatalf("res = %+v", res)
	}
	if res.DurationMs > 13000 {
		t.Fatalf("took %dms", res.DurationMs)
	}
}

func TestSleepTimesOut(t *testing.T) { testSleepTimesOut(t, false) }

func testSleepTimesOut(t *testing.T, race bool) {
	// Not CPU-bound, so only the wall clock can stop it.
	res := run(t, RunRequest{Race: race, Code: prog(`time.Sleep(time.Hour)`, "time")})
	if !res.TimedOut {
		t.Fatalf("res = %+v", res)
	}
}

func TestNoNetwork(t *testing.T) { testNoNetwork(t, false) }

func testNoNetwork(t *testing.T, race bool) {
	res := run(t, RunRequest{Race: race, Code: prog(`
	c, err := net.DialTimeout("tcp", "1.1.1.1:80", 3*time.Second)
	if err == nil { c.Close(); fmt.Println("CONNECTED"); return }
	fmt.Println("dial error:", err)
	_, err = net.LookupHost("go.dev")
	fmt.Println("lookup error:", err != nil)
	ifs, _ := net.Interfaces()
	for _, i := range ifs { fmt.Println("iface", i.Name) }`, "fmt", "net", "time")})
	if strings.Contains(res.Stdout, "CONNECTED") || !strings.Contains(res.Stdout, "dial error") ||
		!strings.Contains(res.Stdout, "lookup error: true") {
		t.Fatalf("res = %+v", res)
	}
	for _, l := range strings.Split(res.Stdout, "\n") {
		if strings.HasPrefix(l, "iface ") && l != "iface lo" {
			t.Fatalf("unexpected interface visible: %q", l)
		}
	}
}

func TestFilesystemIsolation(t *testing.T) { testFilesystemIsolation(t, false) }

func testFilesystemIsolation(t *testing.T, race bool) {
	home, _ := os.UserHomeDir()
	res := run(t, RunRequest{Race: race, Code: prog(`
	for _, p := range []string{"/etc/passwd", "/etc/hostname", "`+home+`", "`+home+`/.ssh", "/home", "/usr/bin/sh", "/bin/sh", "/proc/1/root/etc/passwd"} {
		_, err := os.Stat(p)
		fmt.Println("stat", p, err == nil)
	}
	for _, p := range []string{"/prog", "/sandboxexec", "/evil", "/usr/evil", "/proc/evil"} {
		err := os.WriteFile(p, []byte("x"), 0o644)
		fmt.Println("write", p, err == nil)
	}
	err := os.WriteFile("/tmp/ok", []byte("x"), 0o644)
	fmt.Println("tmp", err == nil)
	ents, _ := os.ReadDir("/")
	for _, e := range ents { fmt.Println("root", e.Name()) }`, "fmt", "os")})
	if !res.OK {
		t.Fatalf("res = %+v", res)
	}
	for _, l := range strings.Split(strings.TrimSpace(res.Stdout), "\n") {
		switch {
		case strings.HasPrefix(l, "stat "), strings.HasPrefix(l, "write "):
			if strings.HasSuffix(l, " true") {
				t.Errorf("sandbox escape: %s", l)
			}
		case l == "tmp true":
		case strings.HasPrefix(l, "root "):
			switch strings.TrimPrefix(l, "root ") {
			case "prog", "sandboxexec", "proc", "dev", "tmp":
			default:
				t.Errorf("unexpected entry in /: %s", l)
			}
		default:
			t.Errorf("unexpected line %q", l)
		}
	}
	if !strings.Contains(res.Stdout, "tmp true") {
		t.Errorf("writing /tmp should work: %s", res.Stdout)
	}
}

func TestEnvironmentIsClean(t *testing.T) { testEnvironmentIsClean(t, false) }

func testEnvironmentIsClean(t *testing.T, race bool) {
	res := run(t, RunRequest{Race: race, Code: prog(`for _, e := range os.Environ() { fmt.Println(e) }`, "fmt", "os")})
	got := map[string]bool{}
	for _, l := range strings.Split(strings.TrimSpace(res.Stdout), "\n") {
		k, _, _ := strings.Cut(l, "=")
		got[k] = true
	}
	for k := range got {
		switch k {
		case "HOME", "TMPDIR", "GOMAXPROCS", "GOMEMLIMIT":
		case "GORACE":
			if !race {
				t.Errorf("GORACE set outside race mode")
			}
		default:
			t.Errorf("unexpected env var %q", k)
		}
	}
}

func TestMemoryBombKilled(t *testing.T) {
	res := run(t, RunRequest{Code: prog(`
	var keep [][]byte
	for {
		b := make([]byte, 16<<20)
		for i := range b { b[i] = 1 }
		keep = append(keep, b)
	}`)})
	if res.OK || res.ExitCode == 0 {
		t.Fatalf("res = %+v", res)
	}
	if !strings.Contains(res.Stderr, "out of memory") && !res.TimedOut {
		t.Logf("stderr: %.300s", res.Stderr)
	}
}

func TestExecBombContained(t *testing.T) { testExecBombContained(t, false) }

func testExecBombContained(t *testing.T, race bool) {
	res := run(t, RunRequest{Race: race, Code: prog(`
	for _, p := range []string{"/bin/sh", "sh", "/usr/bin/env"} {
		err := exec.Command(p, "-c", "echo pwned").Run()
		fmt.Println(p, err != nil)
	}`, "fmt", "os/exec")})
	if strings.Contains(res.Stdout, "pwned") || strings.Count(res.Stdout, " true") != 3 {
		t.Fatalf("res = %+v", res)
	}
}

func TestForkBombContained(t *testing.T) { testForkBombContained(t, false) }

func testForkBombContained(t *testing.T, race bool) {
	// Re-executing itself is the only fork bomb available; RLIMIT_NPROC caps
	// the sandbox's tasks and the timeout kills whatever is left.
	res := run(t, RunRequest{Race: race, Code: prog(`
	started := 0
	for i := 0; i < 1000; i++ {
		c := exec.Command("/proc/self/exe")
		if err := c.Start(); err != nil { break }
		started++
	}
	fmt.Println("started", started)`, "fmt", "os/exec")})
	if res.TimedOut {
		return // contained by the wall clock
	}
	var n int
	if _, err := fmt.Sscanf(res.Stdout, "started %d", &n); err == nil && n >= int(defaultLimits.Tasks) {
		t.Fatalf("started %d processes, limit is %d", n, defaultLimits.Tasks)
	}
}

func TestOutputFloodTruncated(t *testing.T) { testOutputFloodTruncated(t, false) }

func testOutputFloodTruncated(t *testing.T, race bool) {
	res := run(t, RunRequest{Race: race, Code: prog(`
	line := strings.Repeat("x", 1023) + "\n"
	for { fmt.Print(line) }`, "fmt", "strings")})
	if !res.StdoutTruncated || len(res.Stdout) != defaultLimits.MaxOutputBytes || res.OK {
		t.Fatalf("truncated=%v len=%d ok=%v", res.StdoutTruncated, len(res.Stdout), res.OK)
	}
	if res.TimedOut {
		t.Fatalf("flood should be stopped by the output cap, not the timeout")
	}
}

func TestFileSizeLimit(t *testing.T) { testFileSizeLimit(t, false) }

func testFileSizeLimit(t *testing.T, race bool) {
	res := run(t, RunRequest{Race: race, Code: prog(`
	err := os.WriteFile("/tmp/big", make([]byte, 64<<20), 0o644)
	fmt.Println("big write error:", err != nil)`, "fmt", "os")})
	if !strings.Contains(res.Stdout, "big write error: true") {
		t.Fatalf("res = %+v", res)
	}
}

func TestStdin(t *testing.T) {
	res := run(t, RunRequest{Stdin: "alice\nbob\n", Code: prog(`
	s := bufio.NewScanner(os.Stdin)
	for s.Scan() { fmt.Println("hi", s.Text()) }`, "bufio", "fmt", "os")})
	if res.Stdout != "hi alice\nhi bob\n" {
		t.Fatalf("res = %+v", res)
	}
}

func TestGoroutineHeavy(t *testing.T) {
	res := run(t, RunRequest{Code: prog(`
	var wg sync.WaitGroup
	var mu sync.Mutex
	total := 0
	ch := make(chan int, 100)
	for i := 0; i < 100000; i++ {
		wg.Add(1)
		go func() { defer wg.Done(); mu.Lock(); total++; mu.Unlock(); select { case ch <- 1: default: } }()
	}
	wg.Wait()
	fmt.Println(total)`, "fmt", "sync")})
	if !res.OK || res.Stdout != "100000\n" {
		t.Fatalf("res = %+v", res)
	}
}

func TestTestModePassAndFail(t *testing.T) {
	code := "package main\n\nfunc Add(a, b int) int { return a + b }\n\nfunc main() {}\n"
	testCode := `package main

import "testing"

func TestAddOK(t *testing.T) {
	if Add(2, 3) != 5 {
		t.Fatal("bad")
	}
}

func TestAddBroken(t *testing.T) {
	t.Log("checking")
	if got := Add(2, 2); got != 5 {
		t.Errorf("Add(2, 2) = %d, want 5", got)
	}
}

func TestTable(t *testing.T) {
	t.Run("zero", func(t *testing.T) {})
	t.Run("neg", func(t *testing.T) { t.Skip("later") })
}
`
	res := run(t, RunRequest{Mode: "test", Code: code, TestCode: testCode})
	if res.OK || res.Phase != "run" {
		t.Fatalf("res = %+v", res)
	}
	got := map[string]TestResult{}
	for _, tr := range res.Tests {
		got[tr.Name] = tr
	}
	if !got["TestAddOK"].Passed || got["TestAddBroken"].Passed || !got["TestTable/zero"].Passed ||
		!got["TestTable/neg"].Skipped || !got["TestTable"].Passed {
		t.Fatalf("tests = %+v", res.Tests)
	}
	if o := got["TestAddBroken"].Output; !strings.Contains(o, "Add(2, 2) = 4, want 5") || !strings.Contains(o, "checking") {
		t.Fatalf("broken output = %q", o)
	}
}

func TestTestModeAllPass(t *testing.T) {
	res := run(t, RunRequest{Mode: "test",
		Code:     "package main\n\nfunc main() {}\n",
		TestCode: "package main\n\nimport \"testing\"\n\nfunc TestA(t *testing.T) {}\n"})
	if !res.OK || len(res.Tests) != 1 || !res.Tests[0].Passed {
		t.Fatalf("res = %+v", res)
	}
}

func TestTestModeVetError(t *testing.T) {
	res := run(t, RunRequest{Mode: "test",
		Code:     "package main\n\nfunc main() {}\n",
		TestCode: "package main\n\nimport (\n\t\"fmt\"\n\t\"testing\"\n)\n\nfunc TestA(t *testing.T) { fmt.Printf(\"%d\\n\", \"x\") }\n"})
	if res.OK || res.Phase != "compile" || len(res.CompileErrors) == 0 || res.CompileErrors[0].File != "main_test.go" || res.CompileErrors[0].Line != 8 {
		t.Fatalf("res = %+v", res)
	}
}
