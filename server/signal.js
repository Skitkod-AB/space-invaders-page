// Star Siege matchmaking ("signaling") server for the online co-op game. Run with Bun:
//   PORT=8787 TURN_SECRET=... TURN_HOST=example.org bun server/signal.js
//
// Player 1 sends create. Player 2 sends accept with the single-use room ID.
// After pairing, relay WebRTC signaling and notify the peer on disconnect.

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.BIND || '127.0.0.1'; // Caddy in front handles https/wss
const TURN_SECRET = process.env.TURN_SECRET || '';
const TURN_HOST = process.env.TURN_HOST || '';
const MAX_CLIENTS = 200;
const MAX_MSG = 16 * 1024;

const rooms = new Map();

function releaseRoom(ws) {
  if (!ws.data.room) return;
  rooms.delete(ws.data.room);
  clearTimeout(ws.data.expiry);
  ws.data.room = null;
}
let clients = 0;

const send = (ws, msg) => {
  if (ws.readyState === 1) ws.send(JSON.stringify(msg));
};

// Short-lived TURN credentials (coturn's "use-auth-secret" scheme): valid for 6 hours.
async function iceServers() {
  const list = [{ urls: 'stun:stun.l.google.com:19302' }];
  if (!TURN_SECRET || !TURN_HOST) return list;
  const username = `${Math.floor(Date.now() / 1000) + 6 * 3600}:starsiege`;
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(TURN_SECRET), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(username));
  const credential = Buffer.from(sig).toString('base64');
  list.push({ urls: [`stun:${TURN_HOST}:3478`] });
  list.push({
    urls: [`turn:${TURN_HOST}:3478?transport=udp`, `turn:${TURN_HOST}:3478?transport=tcp`],
    username,
    credential,
  });
  return list;
}

async function join(ws, type, roomId) {
  if (ws.data.state !== 'new') return;
  ws.data.state = 'waiting';
  if (type === 'create') {
    const room = crypto.randomUUID();
    rooms.set(room, ws);
    ws.data.room = room;
    ws.data.expiry = setTimeout(() => {
      releaseRoom(ws);
      send(ws, { type: 'expired' });
    }, 600000);
    send(ws, { type: 'invite', room });
    return;
  }
  const host = rooms.get(roomId);
  if (host && host.readyState === 1) {
    releaseRoom(host);
    host.data.partner = ws;
    ws.data.partner = host;
    host.data.state = ws.data.state = 'paired';
    const ice = await iceServers();
    send(host, { type: 'paired', role: 'host', peer: 'Player 2', iceServers: ice });
    send(ws, { type: 'paired', role: 'guest', peer: 'Player 1', iceServers: ice });
    log('paired');
  } else {
    send(ws, { type: 'expired' });
  }
}

function log(msg) {
  console.log(`${new Date().toISOString()} ${msg} (clients ${clients})`);
}

const server = Bun.serve({
  port: PORT,
  hostname: HOST,
  fetch(req, srv) {
    const url = new URL(req.url);
    if (url.pathname === '/health') return new Response('ok');
    if (url.pathname === '/ws') {
      if (clients >= MAX_CLIENTS) return new Response('busy', { status: 503 });
      if (srv.upgrade(req, { data: { state: 'new', partner: null } })) return undefined;
      return new Response('upgrade failed', { status: 400 });
    }
    return new Response('Star Siege signaling server', { status: 404 });
  },
  websocket: {
    maxPayloadLength: MAX_MSG,
    idleTimeout: 120, // seconds; browsers send a ping every 30s
    open() {
      clients += 1;
    },
    message(ws, raw) {
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      if (msg?.type === 'join') ws.close(1008, 'Invitation required');
      else if (['create', 'accept'].includes(msg?.type)) join(ws, msg.type, msg.room);
      else if (msg?.type === 'signal' && ws.data.partner) send(ws.data.partner, { type: 'signal', data: msg.data });
      else if (msg?.type === 'ping') send(ws, { type: 'pong' });
    },
    close(ws) {
      clients -= 1;
      releaseRoom(ws);
      const p = ws.data.partner;
      if (p) {
        p.data.partner = null;
        send(p, { type: 'peer-left' });
      }
    },
  },
});

log(`listening on ${server.hostname}:${server.port}`);
