#!/usr/bin/env bash
# Vet and test every example module with the pinned Go toolchain.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export GOROOT="$ROOT/toolchain/go" GOTOOLCHAIN=local GOFLAGS=-mod=mod GOPROXY=off
GO="$GOROOT/bin/go"
for d in $(find "$ROOT/examples" -name go.mod -exec dirname {} \; | sort); do
  echo "==> ${d#$ROOT/}"
  (cd "$d" && "$GO" vet ./... && "$GO" test -count=1 ./...)
done
