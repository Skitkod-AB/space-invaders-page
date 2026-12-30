#!/usr/bin/env bash
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
dest=$HOME/services/star-siege
units=$HOME/.local/share/systemd/user
unit=star-siege-signal.service
test -x "$HOME/.local/bin/bun"
mkdir -p "$dest" "$units"
install -m 600 "$here/signal.js" "$dest/signal.js"
install -m 600 "$here/$unit" "$units/$unit"
if [[ ${1:-} == --stage ]]; then exit 0; fi
export XDG_RUNTIME_DIR=/run/user/$(id -u)
systemctl --user daemon-reload
systemctl --user enable "$unit"
systemctl --user restart "$unit"
sleep 1
systemctl --user is-active "$unit"
curl -fsS --max-time 5 http://127.0.0.1:8787/health && echo
