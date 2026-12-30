// Run with Bun against a private test instance with TURN configured.
const base = 'http://127.0.0.1:18787';
if (await (await fetch(base + '/health')).text() !== 'ok') throw Error('health');
const timeout = setTimeout(() => process.exit(1), 5000);
function player(name, receive) {
  const socket = new WebSocket(base.replace('http:', 'ws:') + '/ws');
  socket.onopen = () => socket.send(JSON.stringify({ type: 'join', name }));
  socket.onmessage = event => receive(JSON.parse(event.data), socket);
}
player('Alice', (msg, host) => {
  if (msg.type === 'waiting') player('Bob', (reply, guest) => {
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
