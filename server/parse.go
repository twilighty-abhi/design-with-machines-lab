package main

import (
	"regexp"
	"strconv"
	"strings"
)

// CompileError is one diagnostic from the Go compiler (or vet, in test mode).
type CompileError struct {
	File string `json:"file"`
	Line int    `json:"line"`
	Col  int    `json:"col"`
	Msg  string `json:"msg"`
}

// diagRe matches "./main.go:5:2: msg", "main.go:5: msg" and "/work/main.go:5:2: msg".
var diagRe = regexp.MustCompile(`^(?:\./|/work/)?([A-Za-z0-9_.\-]+\.go):(\d+)(?::(\d+))?: (.*)$`)

// cleanCompilerOutput rewrites sandbox/host temp paths so output reads like
// "./main.go:5:2: ..." regardless of where the job directory lived.
func cleanCompilerOutput(out string, dirs ...string) string {
	for _, d := range dirs {
		if d == "" {
			continue
		}
		d = strings.TrimSuffix(d, "/")
		out = strings.ReplaceAll(out, d+"/", "./")
		out = strings.ReplaceAll(out, d, ".")
	}
	out = strings.ReplaceAll(out, "/work/", "./")
	return out
}

// parseCompileErrors extracts file:line:col diagnostics. Continuation lines
// (indented with a tab, e.g. "\thave (int)\n\twant (string)") are appended to
// the previous message.
func parseCompileErrors(out string) []CompileError {
	errs := []CompileError{}
	for _, line := range strings.Split(out, "\n") {
		if m := diagRe.FindStringSubmatch(line); m != nil {
			ln, _ := strconv.Atoi(m[2])
			col := 0
			if m[3] != "" {
				col, _ = strconv.Atoi(m[3])
			}
			errs = append(errs, CompileError{File: m[1], Line: ln, Col: col, Msg: m[4]})
			continue
		}
		if strings.HasPrefix(line, "\t") && len(errs) > 0 {
			errs[len(errs)-1].Msg += "\n" + strings.TrimPrefix(line, "\t")
		}
	}
	return errs
}

// TestResult is one test (or subtest) from `-test.v` output.
type TestResult struct {
	Name    string `json:"name"`
	Passed  bool   `json:"passed"`
	Skipped bool   `json:"skipped,omitempty"`
	Output  string `json:"output"`
}

var (
	runRe    = regexp.MustCompile(`^=== (?:RUN|CONT|PAUSE|NAME)\s+(\S+)`)
	resultRe = regexp.MustCompile(`^\s*--- (PASS|FAIL|SKIP): (\S+) \(`)
)

// parseTestOutput turns `prog -test.v` output into per-test results, in the
// order tests finished. Output lines are attributed to the most recently
// announced test; the indented log lines that follow a "--- FAIL" line belong to
// that test.
func parseTestOutput(out string) []TestResult {
	type acc struct {
		lines []string
		done  bool
	}
	byName := map[string]*acc{}
	var order []string
	var results []TestResult
	cur := ""
	get := func(name string) *acc {
		a, ok := byName[name]
		if !ok {
			a = &acc{}
			byName[name] = a
			order = append(order, name)
		}
		return a
	}
	idx := map[string]int{}
	lastResult := ""
	for _, line := range strings.Split(out, "\n") {
		if m := runRe.FindStringSubmatch(line); m != nil {
			cur = m[1]
			get(cur)
			lastResult = ""
			continue
		}
		if m := resultRe.FindStringSubmatch(line); m != nil {
			name := m[2]
			a := get(name)
			a.done = true
			r := TestResult{Name: name, Passed: m[1] != "FAIL", Skipped: m[1] == "SKIP", Output: strings.Join(a.lines, "\n")}
			idx[name] = len(results)
			results = append(results, r)
			lastResult = name
			continue
		}
		if line == "PASS" || line == "FAIL" || strings.HasPrefix(line, "ok ") || strings.HasPrefix(line, "FAIL\t") {
			cur, lastResult = "", ""
			continue
		}
		// Indented lines right after a result line belong to that test
		// (older/compact log placement); otherwise to the running test.
		if lastResult != "" && strings.HasPrefix(line, "    ") {
			i := idx[lastResult]
			if results[i].Output != "" {
				results[i].Output += "\n"
			}
			results[i].Output += line
			continue
		}
		lastResult = ""
		if cur != "" && line != "" {
			a := get(cur)
			a.lines = append(a.lines, line)
		}
	}
	// Tests that started but never reported (panic, timeout, crash).
	for _, name := range order {
		if a := byName[name]; !a.done {
			results = append(results, TestResult{Name: name, Passed: false, Output: strings.Join(a.lines, "\n")})
		}
	}
	if results == nil {
		results = []TestResult{}
	}
	return results
}
