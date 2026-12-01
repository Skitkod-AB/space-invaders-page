# Online co-op server

`signal.js` is the matchmaking ("signaling") server for the online 2-player mode. It pairs the
first two players in the queue and passes the WebRTC connection details between them; the game
itself then runs peer to peer between the two browsers.

On the VPS:
- `https://89-22-233-7.sslip.io/ws`: Caddy (https, automatic certificate) forwards to
  `signal.js` on `127.0.0.1:8787`.
- coturn on port 3478 (relay ports 49160-49200) is the TURN fallback for players whose networks
  block direct connections. `signal.js` hands out short-lived TURN passwords.
- One-time setup with sudo: `server/setup-vps.sh`.
- The server runs from `~/services/star-siege/` as the systemd user service
  `star-siege-signal.service`. Settings, including the TURN secret, are in `~/services/star-siege/.env`.
  Update it with `server/deploy.sh` (no sudo needed).

Run it locally with `bun server/signal.js`. The game uses `ws://localhost:8787/ws` when it is
opened from localhost; `?signal=<url>` overrides the address.
