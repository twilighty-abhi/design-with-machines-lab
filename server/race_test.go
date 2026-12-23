package main

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"
)

// Race mode tests use the real bwrap, gcc and systemd user manager. Like the
// other sandbox tests they FAIL, never skip, when race mode is unavailable.

// raceRunner waits for the background race probe (a cold build cache compiles
// the race runtime with cgo, which can take a minute) and fails if it failed.
func raceRunner(t *testing.T) *BwrapRunner {
	t.Helper()
	r := runner(t)
	deadline := time.Now().Add(5 * time.Minute)
	for {
		r.raceMu.Lock()
		busy, err := r.raceBusy, r.raceErr
		r.raceMu.Unlock()
		if !busy {
			if err != nil {
				t.Fatalf("race mode unavailable: %v", err)
			}
			return r
		}
		if time.Now().After(deadline) {
			t.Fatal("race probe still running after 5 minutes")
		}
		time.Sleep(200 * time.Millisecond)
	}
}

const racyCounter = `package main

import (
	"fmt"
	"sync"
)

func main() {
	count := 0
	var wg sync.WaitGroup
	for range 2 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for range 1000 {
				count++
			}
		}()
	}
	wg.Wait()
	fmt.Println("done")
}
`

func TestRaceHealth(t *testing.T) {
	raceRunner(t)
	if h := runner(t).Health(); !h.Race || h.RaceError != "" {
		t.Fatalf("health = %+v", h)
	}
}

func TestRaceDetected(t *testing.T) {
	raceRunner(t)
	res := run(t, RunRequest{Race: true, Code: racyCounter})
	if res.OK || res.Phase != "run" || res.ExitCode != 66 || res.Stdout != "done\n" ||
		!strings.Contains(res.Stderr, "WARNING: DATA RACE") || !strings.Contains(res.Stderr, "main.go:") {
		t.Fatalf("res = %+v", res)
	}
}

func TestRaceOffByDefault(t *testing.T) {
	// The same program without race:true is not instrumented: exit 0, no report.
	res := run(t, RunRequest{Code: racyCounter})
	if !res.OK || strings.Contains(res.Stderr, "DATA RACE") {
		t.Fatalf("res = %+v", res)
	}
}

func TestRaceClean(t *testing.T) {
	raceRunner(t)
	code := strings.Replace(strings.Replace(racyCounter, "count++", "mu.Lock()\n\t\t\t\tcount++\n\t\t\t\tmu.Unlock()", 1),
		"count := 0", "count := 0\n\tvar mu sync.Mutex", 1)
	code = strings.Replace(code, `fmt.Println("done")`, `fmt.Println(count)`, 1)
	res := run(t, RunRequest{Race: true, Code: code})
	if !res.OK || res.ExitCode != 0 || res.Stdout != "2000\n" || res.Stderr != "" {
		t.Fatalf("res = %+v", res)
	}
}

func TestRaceTestMode(t *testing.T) {
	raceRunner(t)
	code := `package main

import "sync"

func Count(n int, safe bool) int {
	total := 0
	var mu sync.Mutex
	var wg sync.WaitGroup
	for range n {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if safe {
				mu.Lock()
				defer mu.Unlock()
			}
			total++
		}()
	}
	wg.Wait()
	return total
}

func main() {}
`
	testCode := `package main

import "testing"

func TestSafe(t *testing.T) {
	if got := Count(50, true); got != 50 {
		t.Fatalf("got %d", got)
	}
}

func TestRacy(t *testing.T) {
	Count(50, false)
}
`
	res := run(t, RunRequest{Mode: "test", Race: true, Code: code, TestCode: testCode})
	got := map[string]TestResult{}
	for _, tr := range res.Tests {
		got[tr.Name] = tr
	}
	if res.OK || !got["TestSafe"].Passed || got["TestRacy"].Passed ||
		!strings.Contains(got["TestRacy"].Output, "race detected during execution of test") {
		t.Fatalf("res = %+v", res)
	}
}

func TestRaceRejectsCgo(t *testing.T) {
	t.Parallel()
	_, err := runner(t).Run(context.Background(), RunRequest{Race: true, Code: "package main\n\nimport \"C\"\n\nfunc main() {}\n"})
	if !errors.Is(err, ErrBadRequest) {
		t.Fatalf("err = %v", err)
	}
}

func TestRaceMemoryBombContained(t *testing.T) {
	raceRunner(t)
	// No RLIMIT_AS in race mode: the cgroup's memory.max must stop this.
	res := run(t, RunRequest{Race: true, Code: prog(`
	var keep [][]byte
	for i := 1; ; i++ {
		b := make([]byte, 16<<20)
		for j := range b { b[j] = 1 }
		keep = append(keep, b)
		fmt.Println("MiB", i*16)
	}`, "fmt")})
	if res.OK || res.TimedOut {
		t.Fatalf("res = %+v", res)
	}
	if res.ExitCode != 137 || !strings.Contains(res.Stderr, "race-mode memory limit") {
		t.Fatalf("expected SIGKILL by the cgroup OOM killer, got exit %d: %.400s", res.ExitCode, res.Stderr)
	}
	lines := strings.Split(strings.TrimSpace(res.Stdout), "\n")
	t.Logf("race heap reached before the OOM kill: %s", lines[len(lines)-1])
}

func TestRaceSandboxEscapes(t *testing.T) {
	// The run sandbox is unchanged in race mode; rerun the escape tests there.
	raceRunner(t)
	for name, f := range map[string]func(*testing.T, bool){
		"NoNetwork":           testNoNetwork,
		"FilesystemIsolation": testFilesystemIsolation,
		"EnvironmentIsClean":  testEnvironmentIsClean,
		"ExecBomb":            testExecBombContained,
		"ForkBomb":            testForkBombContained,
		"OutputFlood":         testOutputFloodTruncated,
		"FileSizeLimit":       testFileSizeLimit,
		"Sleep":               testSleepTimesOut,
	} {
		t.Run(name, func(t *testing.T) { f(t, true) })
	}
}

func TestRaceGoroutineHeavy(t *testing.T) {
	raceRunner(t)
	// Many live goroutines under the race detector stay inside the memory cap.
	res := run(t, RunRequest{Race: true, Code: prog(`
	var wg sync.WaitGroup
	block := make(chan struct{})
	for i := 0; i < 20000; i++ {
		wg.Add(1)
		go func() { defer wg.Done(); <-block }()
	}
	close(block)
	wg.Wait()
	fmt.Println("all done")`, "fmt", "sync")})
	if !res.OK || res.Stdout != "all done\n" {
		t.Fatalf("res = %+v", res)
	}
}
