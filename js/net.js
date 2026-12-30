// Online co-op connection: matchmaking over a WebSocket ("signaling" server, see
// server/signal.js), then a direct WebRTC peer-to-peer connection between the two
// browsers. Two data channels: 'rel' (reliable, ordered) for control messages and
// effects, 'fast' (unordered, no resends) for game snapshots and inputs, where only the
// newest message matters.

const params = new URLSearchParams(location.search);
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
export const SIGNAL_URL = params.get('signal')
  || (LOCAL ? 'ws://localhost:8787/ws' : 'wss://89-22-233-7.sslip.io/ws');

const CONNECT_TIMEOUT = 25000; // ms to get the peer-to-peer link up after pairing

// handlers: onWaiting(), onPaired({ role, peer }), onOpen(), onMessage(msg), onClose(reason)
// reason: 'left' (the other player closed the game), 'lost' (connection dropped),
// 'failed' (could not connect), 'server' (matchmaking server unreachable)
export function connect(name, handlers, opts = {}) {
  const RTC = opts.RTCPeerConnection || globalThis.RTCPeerConnection;
  const WS = opts.WebSocket || globalThis.WebSocket;
  let ws;
  let pc = null;
  let rel = null;
  let fast = null;
  let opened = false;
  let closed = false;
  let pingT = null;
  let timeoutT = null;
  let pending = []; // ICE candidates that arrive before the offer/answer
  let remoteSet = false;

  const session = {
    role: null,
    peer: '',
    send(msg, reliable = false) {
      const ch = reliable ? rel : fast;
      if (ch && ch.readyState === 'open') {
        try {
          ch.send(JSON.stringify(msg));
        } catch {
          // a full buffer on the fast channel just drops the message
        }
      }
    },
    close() {
      finish(null);
    },
  };

  function finish(reason) {
    if (closed) return;
    closed = true;
    clearInterval(pingT);
    clearTimeout(timeoutT);
    try {
      ws?.close();
    } catch {
      // already closed
    }
    try {
      pc?.close();
    } catch {
      // already closed
    }
    if (reason) handlers.onClose?.(reason);
  }

  const signal = (data) => {
    if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'signal', data }));
  };

  function setupChannel(ch) {
    if (ch.label === 'rel') rel = ch;
    else fast = ch;
    ch.onopen = checkOpen;
    ch.onmessage = (e) => {
      let msg;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      handlers.onMessage?.(msg);
    };
    ch.onclose = () => {
      if (opened) finish('left');
    };
  }

  function checkOpen() {
    if (opened || !rel || !fast || rel.readyState !== 'open' || fast.readyState !== 'open') return;
    opened = true;
    clearTimeout(timeoutT);
    handlers.onOpen?.();
  }

  async function startPeer(iceServers) {
    pc = new RTC({ iceServers });
    pc.onicecandidate = (e) => {
      if (e.candidate) signal({ candidate: e.candidate.toJSON ? e.candidate.toJSON() : e.candidate });
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') finish(opened ? 'lost' : 'failed');
    };
    pc.ondatachannel = (e) => setupChannel(e.channel);
    if (session.role === 'host') {
      setupChannel(pc.createDataChannel('rel', { ordered: true }));
      setupChannel(pc.createDataChannel('fast', { ordered: false, maxRetransmits: 0 }));
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      signal({ sdp: { type: pc.localDescription.type, sdp: pc.localDescription.sdp } });
    }
    timeoutT = setTimeout(() => finish('failed'), CONNECT_TIMEOUT);
  }

  async function onSignal(data) {
    if (!pc) return;
    if (data.sdp) {
      await pc.setRemoteDescription(data.sdp);
      remoteSet = true;
      for (const c of pending) await pc.addIceCandidate(c).catch(() => {});
      pending = [];
      if (data.sdp.type === 'offer') {
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        signal({ sdp: { type: pc.localDescription.type, sdp: pc.localDescription.sdp } });
      }
    } else if (data.candidate) {
      if (remoteSet) await pc.addIceCandidate(data.candidate).catch(() => {});
      else pending.push(data.candidate);
    }
  }

  try {
    ws = new WS(SIGNAL_URL);
  } catch {
    setTimeout(() => finish('server'), 0);
    return session;
  }
  ws.onopen = () => {
    const type = opts.room ? 'accept' : opts.create ? 'create' : 'join';
    ws.send(JSON.stringify({ type, name, room: opts.room }));
    if (type !== 'join') timeoutT = setTimeout(() => finish('server'), 10000);
    pingT = setInterval(() => ws.readyState === 1 && ws.send('{"type":"ping"}'), 30000);
  };
  ws.onerror = () => {
    if (!session.role) finish('server');
  };
  ws.onclose = () => {
    if (!session.role) finish('server');
    // After pairing the game runs peer to peer; the server going away does not matter.
  };
  ws.onmessage = (e) => {
    let msg;
    try {
      msg = JSON.parse(e.data);
    } catch {
      return;
    }
    if (closed) return;
    if (msg.type === 'expired') return finish('expired');
    if (msg.type === 'invite') {
      clearTimeout(timeoutT);
      return handlers.onInvite(msg.room);
    }
    if (msg.type === 'waiting') handlers.onWaiting?.();
    else if (msg.type === 'paired') {
      clearTimeout(timeoutT);
      session.role = msg.role;
      session.peer = msg.peer;
      handlers.onPaired?.({ role: msg.role, peer: msg.peer });
      startPeer(msg.iceServers || []).catch(() => finish('failed'));
    } else if (msg.type === 'signal') {
      onSignal(msg.data).catch(() => finish('failed'));
    } else if (msg.type === 'peer-left') {
      finish('left');
    }
  };
  return session;
}
