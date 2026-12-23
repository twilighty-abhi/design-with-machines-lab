#!/usr/bin/env bash
# Development: Go server (go run, :8790) + Vite dev server (:5190, proxies /api).
# Ctrl-C stops both.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
GO="$ROOT/toolchain/go/bin/go"
[[ -x "$GO" ]] || { echo "Go toolchain missing: run scripts/setup.sh" >&2; exit 1; }

pids=()
cleanup() {
  trap - EXIT INT TERM
  for pid in "${pids[@]}"; do
    kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
  done
  wait 2>/dev/null || true
}
trap cleanup EXIT INT TERM

# setsid gives each child its own process group so the whole tree is killed.
(cd "$ROOT/server" && exec setsid env GOROOT="$ROOT/toolchain/go" GOTOOLCHAIN=local CGO_ENABLED=0 \
  PATH="$ROOT/toolchain/go/bin:$PATH" HOME="$HOME" "$GO" run . "$@") &
pids+=($!)
(cd "$ROOT/web" && exec setsid npm run dev) &
pids+=($!)

echo "==> API http://127.0.0.1:8790/   UI http://localhost:5190/   (Ctrl-C stops both)"
wait -n
