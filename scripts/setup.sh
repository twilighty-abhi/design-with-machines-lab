#!/usr/bin/env bash
# One-time setup: pinned Go toolchain (sha256-verified), sandbox check, web deps.
#   scripts/setup.sh                      # normal setup
#   scripts/setup.sh --install-apparmor   # also install the bwrap AppArmor profile (sudo; Ubuntu 24.04+)
set -euo pipefail

GO_VERSION="go1.27.5"
GO_OS_ARCH="linux-amd64"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TOOLCHAIN="$ROOT/toolchain"
INSTALL_APPARMOR=0
for arg in "$@"; do
  case "$arg" in
    --install-apparmor) INSTALL_APPARMOR=1 ;;
    -h|--help) sed -n '2,4p' "$0"; exit 0 ;;
    *) echo "unknown argument: $arg" >&2; exit 2 ;;
  esac
done

log() { printf '\033[1m==> %s\033[0m\n' "$*"; }

# --- Go toolchain -----------------------------------------------------------
if [[ -x "$TOOLCHAIN/go/bin/go" ]]; then
  log "Go toolchain present: $(head -1 "$TOOLCHAIN/go/VERSION")"
else
  command -v curl >/dev/null || { echo "curl is required" >&2; exit 1; }
  command -v node >/dev/null || { echo "node is required (also used by web/)" >&2; exit 1; }
  file="$GO_VERSION.$GO_OS_ARCH.tar.gz"
  log "Fetching checksum for $file from go.dev"
  json="$(curl -fsSL 'https://go.dev/dl/?mode=json&include=all')"
  want="$(FILE="$file" node -e '
    let s = ""; process.stdin.on("data", d => s += d).on("end", () => {
      for (const r of JSON.parse(s)) for (const f of r.files)
        if (f.filename === process.env.FILE && f.kind === "archive") { console.log(f.sha256); return }
      process.exit(1)
    })' <<<"$json")" || { echo "no checksum found for $file" >&2; exit 1; }
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  log "Downloading https://go.dev/dl/$file"
  curl -fL --progress-bar -o "$tmp/$file" "https://go.dev/dl/$file"
  got="$(sha256sum "$tmp/$file" | cut -d' ' -f1)"
  if [[ "$got" != "$want" ]]; then
    echo "sha256 mismatch for $file: got $got, want $want" >&2; exit 1
  fi
  log "sha256 OK ($got)"
  mkdir -p "$TOOLCHAIN"
  tar -C "$TOOLCHAIN" -xzf "$tmp/$file"
  log "Installed $("$TOOLCHAIN/go/bin/go" version)"
fi

# --- Sandbox (bubblewrap) ---------------------------------------------------
if ! command -v bwrap >/dev/null; then
  echo "bubblewrap (bwrap) is missing: install it (e.g. sudo apt install bubblewrap). /api/run stays disabled without it." >&2
else
  restricted="$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null || echo 0)"
  if [[ "$INSTALL_APPARMOR" == 1 ]]; then
    "$ROOT/scripts/apparmor-bwrap.sh"
  fi
  if bwrap --unshare-all --die-with-parent --ro-bind /usr /usr --symlink usr/lib64 /lib64 \
       --symlink usr/lib /lib --proc /proc --dev /dev /usr/bin/true 2>/dev/null; then
    log "bwrap $(bwrap --version | cut -d' ' -f2) works (network namespace + user namespace OK)"
  elif [[ "$restricted" == 1 ]]; then
    cat >&2 <<MSG
bwrap is installed but AppArmor blocks unprivileged user namespaces
(kernel.apparmor_restrict_unprivileged_userns=1, the Ubuntu 24.04+ default).
The runner will refuse to execute code until this is fixed. To allow bwrap only:
    scripts/setup.sh --install-apparmor      (runs: sudo scripts/apparmor-bwrap.sh)
See server/README.md "Ubuntu 24.04+" for what this changes.
MSG
  else
    echo "bwrap is installed but cannot create namespaces; /api/run will be disabled. See server/README.md." >&2
  fi
fi

# --- Race mode (optional) ---------------------------------------------------
# `go run -race` needs cgo (gcc + libc headers), and the runner bounds race runs
# with a per-run cgroup via `systemd-run --user` (see DECISIONS.md D-019).
race_ok=1
command -v gcc >/dev/null || { race_ok=0; echo "race mode: gcc is missing (e.g. sudo apt install gcc libc6-dev); race runs stay disabled." >&2; }
[[ -e /usr/include/stdlib.h ]] || { race_ok=0; echo "race mode: libc headers are missing (e.g. sudo apt install libc6-dev)." >&2; }
if ! systemd-run --user --scope --quiet -p MemoryMax=64M true 2>/dev/null; then
  race_ok=0; echo "race mode: 'systemd-run --user --scope' with MemoryMax does not work here (needs a systemd user manager with memory delegation)." >&2
fi
[[ $race_ok == 1 ]] && log "race mode prerequisites OK (gcc, libc headers, systemd user scopes)"

# --- Web dependencies -------------------------------------------------------
log "npm ci in web/"
(cd "$ROOT/web" && npm ci)
log "Setup done. Start with scripts/start.sh (or scripts/dev.sh for development)."
