package main

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

type fakeExec struct{ calls int }

func (f *fakeExec) Run(ctx context.Context, req RunRequest) (*RunResult, error) {
	f.calls++
	return &RunResult{OK: true, Phase: "run", Stdout: "fake\n", CompileErrors: []CompileError{}}, nil
}
func (f *fakeExec) Health() Health { return Health{Go: "go1.27.5", Sandbox: "bwrap", OK: true} }

func testAPI(t *testing.T) (*API, *fakeExec) {
	dir := t.TempDir()
	os.MkdirAll(filepath.Join(dir, "assets"), 0o755)
	os.WriteFile(filepath.Join(dir, "index.html"), []byte("<html>app</html>"), 0o644)
	os.WriteFile(filepath.Join(dir, "assets", "app-123.js"), []byte("js"), 0o644)
	f := &fakeExec{}
	return &API{exec: f, static: dir, allowedHosts: map[string]bool{}, limiter: newRateLimiter(60, 3),
		log: slog.New(slog.NewTextHandler(io.Discard, nil))}, f
}

func do(h http.Handler, method, target, body string, hdr map[string]string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, target, strings.NewReader(body))
	req.Host = "127.0.0.1:8790"
	for k, v := range hdr {
		if k == "Host" {
			req.Host = v
			continue
		}
		req.Header.Set(k, v)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, req)
	return w
}

var jsonHdr = map[string]string{"Content-Type": "application/json"}

func TestAPIHealthAndRun(t *testing.T) {
	a, f := testAPI(t)
	h := a.Handler()
	if w := do(h, "GET", "/api/health", "", nil); w.Code != 200 || !strings.Contains(w.Body.String(), `"sandbox":"bwrap"`) {
		t.Fatalf("health: %d %s", w.Code, w.Body)
	}
	w := do(h, "POST", "/api/run", `{"code":"package main","mode":"run"}`, jsonHdr)
	var res RunResult
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &res) != nil || res.Stdout != "fake\n" || f.calls != 1 {
		t.Fatalf("run: %d %s", w.Code, w.Body)
	}
}

func TestAPIRejects(t *testing.T) {
	a, f := testAPI(t)
	h := a.Handler()
	cases := []struct {
		name string
		hdr  map[string]string
		body string
		code int
	}{
		{"text/plain (CSRF simple request)", map[string]string{"Content-Type": "text/plain"}, `{"code":"x"}`, 415},
		{"cross origin", map[string]string{"Content-Type": "application/json", "Origin": "https://evil.example"}, `{"code":"x"}`, 403},
		{"dns rebinding host", map[string]string{"Content-Type": "application/json", "Host": "evil.example:8790"}, `{"code":"x"}`, 403},
		{"unknown field", jsonHdr, `{"code":"x","evil":1}`, 400},
		{"too large", jsonHdr, `{"code":"` + strings.Repeat("a", maxBodyBytes) + `"}`, 413},
	}
	for _, c := range cases {
		if w := do(h, "POST", "/api/run", c.body, c.hdr); w.Code != c.code {
			t.Errorf("%s: got %d %s", c.name, w.Code, w.Body)
		}
	}
	if f.calls != 0 {
		t.Fatalf("executor called %d times", f.calls)
	}
	// Same-origin dev proxy request is fine.
	if w := do(h, "POST", "/api/run", `{"code":"x"}`, map[string]string{"Content-Type": "application/json", "Origin": "http://localhost:5190", "Host": "localhost:5190"}); w.Code != 200 {
		t.Fatalf("same-origin: %d %s", w.Code, w.Body)
	}
}

func TestAPIRateLimit(t *testing.T) {
	a, _ := testAPI(t)
	h := a.Handler()
	codes := []int{}
	for i := 0; i < 5; i++ {
		codes = append(codes, do(h, "POST", "/api/run", `{"code":"x"}`, jsonHdr).Code)
	}
	if codes[0] != 200 || codes[2] != 200 || codes[4] != 429 {
		t.Fatalf("codes = %v", codes)
	}
}

func TestAPIFormat(t *testing.T) {
	a, _ := testAPI(t)
	h := a.Handler()
	w := do(h, "POST", "/api/format", `{"code":"package main\nfunc main(){x:=1;_=x}"}`, jsonHdr)
	var fr formatResponse
	json.Unmarshal(w.Body.Bytes(), &fr)
	if fr.Error != "" || fr.Code != "package main\n\nfunc main() { x := 1; _ = x }\n" {
		t.Fatalf("format = %+v", fr)
	}
	w = do(h, "POST", "/api/format", `{"code":"package main\nfunc main( {"}`, jsonHdr)
	json.Unmarshal(w.Body.Bytes(), &fr)
	if fr.Error == "" || fr.Code != "package main\nfunc main( {" {
		t.Fatalf("format err = %+v", fr)
	}
}

func TestSPA(t *testing.T) {
	a, _ := testAPI(t)
	h := a.Handler()
	if w := do(h, "GET", "/lesson/l1-hello", "", nil); w.Code != 200 || w.Body.String() != "<html>app</html>" {
		t.Fatalf("fallback: %d %s", w.Code, w.Body)
	}
	w := do(h, "GET", "/assets/app-123.js", "", nil)
	if w.Code != 200 || !strings.Contains(w.Header().Get("Cache-Control"), "immutable") {
		t.Fatalf("asset: %d %v", w.Code, w.Header())
	}
	if w := do(h, "GET", "/assets/missing.js", "", nil); w.Code != 404 {
		t.Fatalf("missing asset: %d", w.Code)
	}
	if w := do(h, "GET", "/api/nope", "", nil); w.Code != 404 || !strings.Contains(w.Body.String(), "not found") {
		t.Fatalf("api 404: %d %s", w.Code, w.Body)
	}
	if w := do(h, "GET", "/../../etc/passwd", "", nil); strings.Contains(w.Body.String(), "root:") {
		t.Fatal("path traversal")
	}
}
