package main

import (
	"context"
	"encoding/json"
	"errors"
	"go/format"
	"log/slog"
	"mime"
	"net"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

const maxBodyBytes = 256 << 10

type API struct {
	exec         Executor
	static       string
	allowedHosts map[string]bool
	limiter      *rateLimiter
	log          *slog.Logger
}

func (a *API) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", a.health)
	mux.HandleFunc("POST /api/run", a.run)
	mux.HandleFunc("POST /api/format", a.format)
	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
	})
	mux.HandleFunc("/", a.spa)
	return a.guard(mux)
}

// guard blocks DNS-rebinding (Host must be loopback or explicitly allowed) and
// cross-site requests (an Origin, when present, must match Host). Browsers let
// any web page fire requests at 127.0.0.1, so this matters even on loopback.
func (a *API) guard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host := r.Host
		if h, _, err := net.SplitHostPort(host); err == nil {
			host = h
		}
		host = strings.Trim(strings.ToLower(host), "[]")
		if !a.hostAllowed(host) {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "host not allowed"})
			return
		}
		if strings.HasPrefix(r.URL.Path, "/api/") {
			if o := r.Header.Get("Origin"); o != "" {
				u, err := url.Parse(o)
				if err != nil || !strings.EqualFold(u.Host, r.Host) {
					writeJSON(w, http.StatusForbidden, map[string]string{"error": "cross-origin request refused"})
					return
				}
			}
			if r.Header.Get("Sec-Fetch-Site") == "cross-site" {
				writeJSON(w, http.StatusForbidden, map[string]string{"error": "cross-site request refused"})
				return
			}
		}
		w.Header().Set("X-Content-Type-Options", "nosniff")
		next.ServeHTTP(w, r)
	})
}

func (a *API) hostAllowed(host string) bool {
	if host == "localhost" || a.allowedHosts[host] {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

func (a *API) health(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, a.exec.Health())
}

// decodeJSON enforces a JSON content type (so cross-site forms cannot post
// without a CORS preflight, which we never answer) and a body size limit.
func decodeJSON(w http.ResponseWriter, r *http.Request, v any) bool {
	mt, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if mt != "application/json" {
		writeJSON(w, http.StatusUnsupportedMediaType, map[string]string{"error": "Content-Type must be application/json"})
		return false
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxBodyBytes)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		status := http.StatusBadRequest
		var mbe *http.MaxBytesError
		if errors.As(err, &mbe) {
			status = http.StatusRequestEntityTooLarge
		}
		writeJSON(w, status, map[string]string{"error": "invalid JSON body: " + err.Error()})
		return false
	}
	return true
}

func (a *API) run(w http.ResponseWriter, r *http.Request) {
	var req RunRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if !a.limiter.allow() {
		w.Header().Set("Retry-After", "5")
		writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "too many runs; slow down"})
		return
	}
	// Bound the queue wait + compile + run; the runner applies finer timeouts.
	ctx, cancel := context.WithTimeout(r.Context(), 90*time.Second)
	defer cancel()
	res, err := a.exec.Run(ctx, req)
	switch {
	case err == nil:
		writeJSON(w, http.StatusOK, res)
	case errors.Is(err, ErrBadRequest):
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
	case errors.Is(err, ErrSandboxUnavailable), errors.Is(err, ErrRaceUnavailable):
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": err.Error()})
	case errors.Is(err, context.DeadlineExceeded):
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "runner busy, try again"})
	case errors.Is(err, context.Canceled):
		// client went away
	default:
		a.log.Error("run failed", "err", err)
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal error running code"})
	}
}

type formatRequest struct {
	Code string `json:"code"`
}

type formatResponse struct {
	Code  string `json:"code"`
	Error string `json:"error"`
}

func (a *API) format(w http.ResponseWriter, r *http.Request) {
	var req formatRequest
	if !decodeJSON(w, r, &req) {
		return
	}
	if len(req.Code) > defaultLimits.MaxCodeBytes {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "code too large"})
		return
	}
	out, err := format.Source([]byte(req.Code))
	if err != nil {
		// Unformattable: return the input unchanged plus the parser error.
		writeJSON(w, http.StatusOK, formatResponse{Code: req.Code, Error: err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, formatResponse{Code: string(out)})
}

// spa serves files from the static dir and falls back to index.html for
// client-side routes. Hashed /assets/* get a long immutable cache.
func (a *API) spa(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.Header().Set("Allow", "GET, HEAD")
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	clean := path.Clean("/" + r.URL.Path)
	full := filepath.Join(a.static, filepath.FromSlash(clean))
	if st, err := os.Stat(full); err == nil && !st.IsDir() {
		if strings.HasPrefix(clean, "/assets/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		} else {
			w.Header().Set("Cache-Control", "no-cache")
		}
		http.ServeFile(w, r, full)
		return
	}
	if strings.HasPrefix(clean, "/assets/") || path.Ext(clean) != "" && clean != "/index.html" {
		http.NotFound(w, r)
		return
	}
	index := filepath.Join(a.static, "index.html")
	if _, err := os.Stat(index); err != nil {
		http.Error(w, "web UI not built: run `npm run build` in web/ (or scripts/start.sh)", http.StatusNotFound)
		return
	}
	w.Header().Set("Cache-Control", "no-cache")
	http.ServeFile(w, r, index)
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

// rateLimiter is a process-wide token bucket (single-user app: no per-client keys).
type rateLimiter struct {
	mu     sync.Mutex
	tokens float64
	burst  float64
	rate   float64 // tokens per second
	last   time.Time
}

func newRateLimiter(perMinute, burst int) *rateLimiter {
	return &rateLimiter{tokens: float64(burst), burst: float64(burst), rate: float64(perMinute) / 60, last: time.Now()}
}

func (l *rateLimiter) allow() bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	l.tokens = min(l.burst, l.tokens+now.Sub(l.last).Seconds()*l.rate)
	l.last = now
	if l.tokens < 1 {
		return false
	}
	l.tokens--
	return true
}
