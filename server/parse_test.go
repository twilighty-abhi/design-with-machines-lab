package main

import "testing"

func TestParseCompileErrors(t *testing.T) {
	out := "# play\n./main.go:6:14: undefined: x\n./main.go:9:2: cannot use s (variable of type string) as int value in assignment\n\thave (string)\n\twant (int)\nmain_test.go:3: something\n"
	errs := parseCompileErrors(out)
	if len(errs) != 3 {
		t.Fatalf("errs = %+v", errs)
	}
	if errs[0] != (CompileError{File: "main.go", Line: 6, Col: 14, Msg: "undefined: x"}) {
		t.Fatalf("errs[0] = %+v", errs[0])
	}
	if errs[1].Msg != "cannot use s (variable of type string) as int value in assignment\nhave (string)\nwant (int)" {
		t.Fatalf("errs[1] = %q", errs[1].Msg)
	}
	if errs[2].File != "main_test.go" || errs[2].Line != 3 || errs[2].Col != 0 {
		t.Fatalf("errs[2] = %+v", errs[2])
	}
}

func TestCleanCompilerOutput(t *testing.T) {
	got := cleanCompilerOutput("/home/u/.cache/runner/jobs/job-1/main.go:1:1: x\n/work/main.go:2:2: y", "/home/u/.cache/runner/jobs/job-1")
	if got != "./main.go:1:1: x\n./main.go:2:2: y" {
		t.Fatalf("got %q", got)
	}
}

func TestParseTestOutput(t *testing.T) {
	out := `=== RUN   TestA
x
    main_test.go:3: hi
--- PASS: TestA (0.00s)
=== RUN   TestB
=== RUN   TestB/sub
    main_test.go:4: bad
--- FAIL: TestB (0.00s)
    --- FAIL: TestB/sub (0.00s)
=== RUN   TestC
    main_test.go:9: skipping
--- SKIP: TestC (0.00s)
=== RUN   TestD
panic: boom
FAIL
`
	res := parseTestOutput(out)
	want := []struct {
		name         string
		passed, skip bool
		output       string
	}{
		{"TestA", true, false, "x\n    main_test.go:3: hi"},
		{"TestB", false, false, ""},
		{"TestB/sub", false, false, "    main_test.go:4: bad"},
		{"TestC", true, true, "    main_test.go:9: skipping"},
		{"TestD", false, false, "panic: boom"},
	}
	if len(res) != len(want) {
		t.Fatalf("res = %+v", res)
	}
	for i, w := range want {
		r := res[i]
		if r.Name != w.name || r.Passed != w.passed || r.Skipped != w.skip || r.Output != w.output {
			t.Errorf("res[%d] = %+v, want %+v", i, r, w)
		}
	}
}
