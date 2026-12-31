// Run against a standalone test instance on port 18787.
import { test, expect, afterEach } from 'bun:test';

const clients = [];
afterEach(() => {
  for (const ws of clients.splice(0)) ws.close();
});

async function player(type, room) {
  const ws = new WebSocket('ws://127.0.0.1:18787/ws');
  clients.push(ws);
  const messages = [];
  let pending;
  ws.onmessage = event => {
    const message = JSON.parse(event.data);
    if (pending) {
      pending(message);
      pending = null;
    } else messages.push(message);
  };
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  ws.send(JSON.stringify({ type, room, name: type }));
  return () => messages.length ? messages.shift() : new Promise(resolve => { pending = resolve; });
}

test('rooms are isolated and player names are fixed', async () => {
  const first = await player('create');
  const a = await first();
  const second = await player('create');
  const b = await second();
  expect(a.room).not.toBe(b.room);
  const guest = await player('accept', b.room);
  expect(await guest()).toMatchObject({role: 'guest', peer: 'Player 1'});
  expect(await second()).toMatchObject({role: 'host', peer: 'Player 2'});
  const retry = await player('accept', b.room);
  expect((await retry()).type).toBe('expired');
  const other = await player('accept', a.room);
  expect((await other()).role).toBe('guest');
  expect((await first()).role).toBe('host');
});

test('leaving the lobby cancels the invitation', async () => {
  const host = await player('create');
  const { room } = await host();
  const ws = clients[0];
  await new Promise(resolve => {
    ws.onclose = resolve;
    ws.close();
  });
  const guest = await player('accept', room);
  expect((await guest()).type).toBe('expired');
});

test('legacy public matchmaking is disabled', async () => {
  const ws = new WebSocket('ws://127.0.0.1:18787/ws');
  clients.push(ws);
  ws.onopen = () => ws.send(JSON.stringify({ type: 'join' }));
  const code = await new Promise(resolve => { ws.onclose = e => resolve(e.code); });
  expect(code).toBe(1008);
});
