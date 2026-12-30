#!/usr/bin/env bash
# Administrator step after server/deploy.sh --stage. Review before running.
set -euo pipefail
USER_NAME=daemon-gpt
IP=89.22.233.7
NAME=89-22-233-7.sslip.io
DIR=/home/$USER_NAME/services/star-siege

if [ "$(id -u)" != 0 ]; then
  echo "Please run it with sudo: sudo bash $0"
  exit 1
fi

as_user() { runuser -u "$USER_NAME" -- env XDG_RUNTIME_DIR="/run/user/$(id -u "$USER_NAME")" "$@"; }
as_user test -r "$DIR/signal.js" || { echo "Stage the game first"; exit 1; }
as_user test -x "/home/$USER_NAME/.local/bin/bun"
if [[ -e /etc/turnserver.conf ]] && ! grep -q '^# Star Siege online co-op' /etc/turnserver.conf; then
  echo "Existing TURN setup detected. Review before integrating."
  exit 1
fi
apt-get update -q
DEBIAN_FRONTEND=noninteractive apt-get install -y -q caddy coturn openssl curl

echo "== 2/5 Caddy (https on $NAME)"
[ -f /etc/caddy/Caddyfile ] && [ ! -f /etc/caddy/Caddyfile.orig ] && cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.orig
install -d /etc/caddy/sites.d
cat > /etc/caddy/sites.d/star-siege.caddy <<CADDY
# Star Siege online co-op (written by server/setup-vps.sh)
$NAME {
	@game path /ws /health
	handle @game {
		reverse_proxy 127.0.0.1:8787
	}
	handle {
		respond "Star Siege game server" 200
	}
}
CADDY
import='import /etc/caddy/sites.d/*.caddy'
config=/etc/caddy/Caddyfile
if ! grep -Fxq "$import" "$config"; then
  cp -p "$config" "$config.candidate"
  printf '\n%s\n' "$import" >> "$config.candidate"
  caddy validate --adapter caddyfile --config "$config.candidate"
  mv "$config.candidate" "$config"
else
  caddy validate --config "$config"
fi
systemctl enable --now caddy
systemctl reload caddy

echo "Configuring TURN"
touch /etc/turnserver.conf
SECRET=$(sed -n 's/^static-auth-secret=//p' /etc/turnserver.conf)
[[ $SECRET =~ ^[a-f0-9]{48}$ ]] || SECRET=$(openssl rand -hex 24)
chmod 640 /etc/turnserver.conf
chown root:turnserver /etc/turnserver.conf
cat > /etc/turnserver.conf <<TURN
# Star Siege online co-op (written by server/setup-vps.sh)
listening-port=3478
external-ip=$IP
realm=$NAME
use-auth-secret
static-auth-secret=$SECRET
fingerprint
no-tls
no-dtls
no-cli
listening-ip=$IP
relay-ip=$IP
denied-peer-ip=$IP-$IP
denied-peer-ip=::1
denied-peer-ip=fc00::-fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff
denied-peer-ip=fe80::-febf:ffff:ffff:ffff:ffff:ffff:ffff:ffff
min-port=49160
max-port=49200
total-quota=40
user-quota=8
stale-nonce=600
no-multicast-peers
denied-peer-ip=0.0.0.0-0.255.255.255
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=100.64.0.0-100.127.255.255
denied-peer-ip=127.0.0.0-127.255.255.255
denied-peer-ip=169.254.0.0-169.254.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.168.0.0-192.168.255.255
syslog
simple-log
TURN
if [ -f /etc/default/coturn ]; then
  sed -i 's/^#\?TURNSERVER_ENABLED=.*/TURNSERVER_ENABLED=1/' /etc/default/coturn
fi
systemctl enable coturn >/dev/null
systemctl restart coturn

echo "== 4/5 Game server settings"
printf 'PORT=8787\nTURN_HOST=%s\nTURN_SECRET=%s\n' "$NAME" "$SECRET" | as_user bash -c 'umask 077; cat > "$1/.env.new"; mv "$1/.env.new" "$1/.env"' bash "$DIR"
loginctl enable-linger "$USER_NAME"
systemctl start "user@$(id -u "$USER_NAME").service"
as_user systemctl --user daemon-reload
as_user systemctl --user enable star-siege-signal.service
as_user systemctl --user restart star-siege-signal.service
curl --retry 5 --retry-connrefused -fsS http://127.0.0.1:8787/health
echo
echo "== 5/5 Checks"
for s in caddy coturn; do echo "$s: $(systemctl is-active $s)"; done
echo "linger: $(loginctl show-user $USER_NAME -p Linger --value 2>/dev/null || echo '?')"
echo "Waiting for the https certificate..."
ok=no
for i in $(seq 1 20); do
  if curl -fsS -m 5 "https://$NAME/health" >/dev/null 2>&1; then ok=yes; break; fi
  sleep 3
done
if [ "$ok" = yes ]; then
  echo "https: OK (certificate issued for $NAME)"
else
  echo "https: NOT READY. Ports 80/443 may be blocked in the VPS provider's firewall."
  echo "       Recent Caddy log:"
  journalctl -u caddy -n 15 --no-pager || true
  exit 1
fi
echo "Done. Tell the agent it finished (paste this output if anything says NOT READY)."
