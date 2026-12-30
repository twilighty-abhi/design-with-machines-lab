#!/usr/bin/env bash
# Build the web UI and the server, then run the server (UI + API on one port).
# Extra arguments go to the server, e.g. scripts/start.sh -addr 127.0.0.1:9000
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
GO="$ROOT/toolchain/go/bin/go"
[[ -x "$GO" ]] || { echo "Go toolchain missing: run scripts/setup.sh" >&2; exit 1; }

echo "==> Building web UI"
(cd "$ROOT/web" && npm run build)

echo "==> Building server"
(cd "$ROOT/server" && env GOROOT="$ROOT/toolchain/go" GOTOOLCHAIN=local CGO_ENABLED=0 \
  "$GO" build -trimpath -o golearn .)

addr="127.0.0.1:8790"
for ((i = 1; i <= $#; i++)); do
  if [[ "${!i}" == "-addr" || "${!i}" == "--addr" ]]; then j=$((i + 1)); addr="${!j}"; fi
  if [[ "${!i}" == -addr=* || "${!i}" == --addr=* ]]; then addr="${!i#*=}"; fi
done
echo "==> Design with Machines Lab: http://$addr/"
cd "$ROOT/server"
exec ./golearn "$@"
