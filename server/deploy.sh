#!/usr/bin/env bash
# Copy the matchmaking server to ~/services/star-siege and (re)start its user service.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
dest=$HOME/services/star-siege
mkdir -p "$dest" "$HOME/.config/systemd/user"
cp "$here/signal.js" "$dest/signal.js"
cp "$here/star-siege-signal.service" "$HOME/.config/systemd/user/"
export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}
systemctl --user daemon-reload
systemctl --user enable star-siege-signal.service >/dev/null
systemctl --user restart star-siege-signal.service
sleep 1
systemctl --user is-active star-siege-signal.service
curl -fsS http://127.0.0.1:8787/health && echo
