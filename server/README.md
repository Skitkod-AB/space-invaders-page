# Online co-op server

`signal.js` is the matchmaking ("signaling") server for the online 2-player mode. It pairs the
host and invited guest and passes the WebRTC connection details between them; the game
itself then runs peer to peer between the two browsers.

On the VPS:
- `wss://89-22-233-7.sslip.io/ws`: Caddy (https, automatic certificate) forwards to
  `signal.js` on `127.0.0.1:8787`.
- coturn on port 3478 (relay ports 49160-49200) is the TURN fallback for players whose networks
  block direct connections. `signal.js` hands out short-lived TURN passwords.
- Install Bun at ~/.local/bin/bun as daemon-gpt, then run server/deploy.sh --stage.
- An administrator reviews and runs server/setup-vps.sh as root. This enables linger, starts the staged unit and tests public HTTPS. Allow TCP 80/443, TCP and UDP 3478, UDP 49160–49200. Keep 8787 private.
- Caddy imports /etc/caddy/sites.d/*.caddy. Reserve a separate hostname and loopback port per service.
- The server runs from `~/services/star-siege/` as the systemd user service
  `star-siege-signal.service`. Settings, including the TURN secret, are in `~/services/star-siege/.env`.
  Update it with `server/deploy.sh` (no sudo needed).

Run it locally with `bun server/signal.js`. The game uses `ws://localhost:8787/ws` when it is
opened from localhost; `?signal=<url>` overrides the address.

For a local test run `PORT=18787 TURN_HOST=localhost TURN_SECRET=test bun server/signal.js`
and `bun server/smoke.js` in another terminal. This checks credential issuance only.
After setup verify /health, a two-browser game and a relay-only connection.

Private invitations use WebSocket messages `create` and `accept` with fixed names Player 1 and Player 2.
The host receives an `invite` with a random room UUID, which the guest sends in `accept.room`.
The first guest consumes it. Host disconnect, server restart or ten minutes of waiting invalidate it.
Invalid invitations receive `expired` and legacy public matchmaking requests are rejected.
Run `bun test server/rooms.test.js` against the local test instance above.
