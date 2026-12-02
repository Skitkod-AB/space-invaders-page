#!/usr/bin/env bash
# One-time VPS setup for the Star Siege online co-op game. Run it yourself with:
#   sudo bash ~/projects/space-invaders-page/server/setup-vps.sh
#
# What it does (and nothing else; SSH and the Telegram bot are not touched):
#   1. Installs Caddy (web server that gets free https certificates by itself) and
#      coturn (TURN relay for players whose networks block direct connections),
#      both from Ubuntu's own package lists.
#   2. Caddy: https://89-22-233-7.sslip.io forwards /ws to the game's matchmaking
#      server on 127.0.0.1:8787 (a Bun program run as user mikser, not root).
#   3. coturn: listens on port 3478, relays on ports 49160-49200, accepts only
#      short-lived passwords made with a random secret, never relays to private networks.
#   4. Writes the secret for the game server to ~/services/star-siege/.env (only mikser can read it).
#   5. Lets mikser's own background services keep running after logout (systemd "linger"),
#      so the agent can start and update the game server without sudo.
# Running it again is safe: it keeps the existing secret.
set -euo pipefail

USER_NAME=mikser
IP=89.22.233.7
NAME=89-22-233-7.sslip.io
DIR=/home/$USER_NAME/services/star-siege

if [ "$(id -u)" != 0 ]; then
  echo "Please run it with sudo: sudo bash $0"
  exit 1
fi

echo "== 1/5 Installing Caddy and coturn"
apt-get update -q
DEBIAN_FRONTEND=noninteractive apt-get install -y -q caddy coturn openssl curl

echo "== 2/5 Caddy (https on $NAME)"
[ -f /etc/caddy/Caddyfile ] && [ ! -f /etc/caddy/Caddyfile.orig ] && cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.orig
cat > /etc/caddy/Caddyfile <<CADDY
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
systemctl enable caddy >/dev/null
systemctl restart caddy

echo "== 3/5 coturn (TURN relay on port 3478)"
install -d -o "$USER_NAME" -g "$USER_NAME" -m 700 "$DIR"
SECRET=""
[ -f "$DIR/.env" ] && SECRET=$(grep '^TURN_SECRET=' "$DIR/.env" | cut -d= -f2 || true)
[ -n "$SECRET" ] || SECRET=$(openssl rand -hex 24)
[ -f /etc/turnserver.conf ] && [ ! -f /etc/turnserver.conf.orig ] && cp /etc/turnserver.conf /etc/turnserver.conf.orig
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
printf 'PORT=8787\nTURN_HOST=%s\nTURN_SECRET=%s\n' "$NAME" "$SECRET" > "$DIR/.env"
chown "$USER_NAME:$USER_NAME" "$DIR/.env"
chmod 600 "$DIR/.env"
loginctl enable-linger "$USER_NAME"

echo "== 5/5 Checks"
for s in caddy coturn; do echo "$s: $(systemctl is-active $s)"; done
echo "linger: $(loginctl show-user $USER_NAME -p Linger --value 2>/dev/null || echo '?')"
echo "Waiting for the https certificate..."
ok=no
for i in $(seq 1 20); do
  if curl -fsS -m 5 "https://$NAME/" >/dev/null 2>&1; then ok=yes; break; fi
  sleep 3
done
if [ "$ok" = yes ]; then
  echo "https: OK (certificate issued for $NAME)"
else
  echo "https: NOT READY. Ports 80/443 may be blocked in the VPS provider's firewall."
  echo "       Recent Caddy log:"
  journalctl -u caddy -n 15 --no-pager || true
fi
echo "Done. Tell the agent it finished (paste this output if anything says NOT READY)."
