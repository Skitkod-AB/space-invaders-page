// Run with Bun against a private test instance with TURN configured.
const base = 'http://127.0.0.1:18787';
if (await (await fetch(base + '/health')).text() !== 'ok') throw Error('health');
const timeout = setTimeout(() => process.exit(1), 5000);
function player(request, receive) {
  const socket = new WebSocket(base.replace('http:', 'ws:') + '/ws');
  socket.onopen = () => socket.send(JSON.stringify(request));
  socket.onmessage = event => receive(JSON.parse(event.data), socket);
}
player({ type: 'create' }, (msg, host) => {
  if (msg.type === 'invite') player({ type: 'accept', room: msg.room }, (reply, guest) => {
    if (reply.role === 'guest' && reply.iceServers.some(s => s.credential))
      guest.send(JSON.stringify({ type: 'signal', data: 'test' }));
  });
  if (msg.type === 'signal' && msg.data === 'test') {
    host.close();
    clearTimeout(timeout);
    console.log('Health, pairing, TURN credentials and signaling passed');
    process.exit(0);
  }
});
