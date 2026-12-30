#!/usr/bin/env bash
# Installs a narrow AppArmor profile that lets /usr/bin/bwrap create user
# namespaces on Ubuntu 24.04+ (kernel.apparmor_restrict_unprivileged_userns=1).
# Needs sudo. Only bwrap gets the exception; the system-wide restriction stays on.
# The profile keeps its original name (go-academy-bwrap, from before the project was renamed) so that
# existing installs are found and the undo command below stays the same.
# Undo: sudo apparmor_parser -R /etc/apparmor.d/go-academy-bwrap && sudo rm /etc/apparmor.d/go-academy-bwrap
set -euo pipefail

BWRAP="$(command -v bwrap || true)"
[[ -n "$BWRAP" ]] || { echo "bwrap not installed" >&2; exit 1; }
BWRAP="$(readlink -f "$BWRAP")"
PROFILE=/etc/apparmor.d/go-academy-bwrap

if [[ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null || echo 0)" != 1 ]]; then
  echo "Unprivileged user namespaces are not restricted by AppArmor here; nothing to do."
  exit 0
fi

echo "This installs $PROFILE so that $BWRAP (and only it) may create user namespaces."
read -r -p "Proceed with sudo? [y/N] " ans
[[ "$ans" == [yY]* ]] || { echo "aborted"; exit 1; }

sudo tee "$PROFILE" >/dev/null <<PROFILE_EOF
# Installed by go-academy scripts/apparmor-bwrap.sh
abi <abi/4.0>,
include <tunables/global>

profile go-academy-bwrap $BWRAP flags=(unconfined) {
  userns,
  include if exists <local/go-academy-bwrap>
}
PROFILE_EOF
sudo apparmor_parser -r "$PROFILE"
echo "Loaded $PROFILE."
