// Command golearn serves the Design with Machines Lab SPA and a sandboxed Go runner API.
// See README.md for the API and the sandbox design.
package main

import (
	"context"
	"errors"
	"flag"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"
)

func main() {
	addr := flag.String("addr", "127.0.0.1:8790", "listen address (loopback by default)")
	static := flag.String("static", "../web/dist", "directory with the built SPA")
	toolchain := flag.String("toolchain", "../toolchain/go", "pinned Go toolchain (GOROOT)")
	workdir := flag.String("workdir", "../.cache/runner", "runner work dir (jobs, build cache)")
	allow := flag.String("allow-host", "", "extra Host names to accept besides loopback (comma-separated)")
	concurrency := flag.Int("concurrency", defaultLimits.Concurrency, "max concurrent jobs")
	flag.Parse()

	log := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelInfo}))
	slog.SetDefault(log)

	lim := defaultLimits
	lim.Concurrency = *concurrency
	runner, err := NewBwrapRunner(*toolchain, *workdir, lim, log)
	if err != nil {
		log.Error("runner init failed", "err", err)
		os.Exit(1)
	}

	hosts := map[string]bool{}
	for _, h := range strings.Split(*allow, ",") {
		if h = strings.TrimSpace(strings.ToLower(h)); h != "" {
			hosts[h] = true
		}
	}
	api := &API{exec: runner, static: *static, allowedHosts: hosts, limiter: newRateLimiter(60, 20), log: log}

	srv := &http.Server{
		Addr:              *addr,
		Handler:           api.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      120 * time.Second,
		IdleTimeout:       120 * time.Second,
		MaxHeaderBytes:    64 << 10,
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	go func() {
		log.Info("listening", "url", "http://"+*addr+"/", "static", *static, "go", runner.goVersion)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Error("server failed", "err", err)
			os.Exit(1)
		}
	}()
	<-ctx.Done()
	log.Info("shutting down")
	shutCtx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutCtx); err != nil {
		log.Error("shutdown", "err", err)
	}
}
