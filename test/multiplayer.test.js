const test = require('node:test');
const assert = require('node:assert/strict');
const { io: createClient } = require('socket.io-client');
const { server, rooms, endGame } = require('../server');

function once(socket, event) {
  return new Promise((resolve) => socket.once(event, resolve));
}

function emit(socket, event, payload) {
  return new Promise((resolve) => socket.emit(event, payload, resolve));
}

test('two players can create, join, start, answer, score, and finish', { timeout: 10000 }, async (context) => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  const countriesResponse = await fetch(`${url}/api/countries`);
  const countries = await countriesResponse.json();
  assert.equal(countries.length, 195);
  assert.ok(countries.every((country) => country.length === 3 && country[2]));
  const socketOptions = (guestId) => ({ transports: ['websocket'], forceNew: true, auth: { guestId } });
  const host = createClient(url, socketOptions('host-test-id'));
  const guest = createClient(url, socketOptions('guest-test-id'));
  let reconnectedHost;
  context.after(() => {
    host.close();
    guest.close();
    reconnectedHost?.close();
    rooms.clear();
    server.close();
  });
  await Promise.all([once(host, 'connect'), once(guest, 'connect')]);

  const created = await emit(host, 'room:create', { name: 'Host', duration: 60, maxPlayers: 2, gameMode: 'capitals' });
  assert.equal(created.ok, true);
  assert.equal(created.room.gameMode, 'capitals');
  const code = created.room.code;

  const joined = await emit(guest, 'room:join', { name: 'Guest', code });
  assert.equal(joined.ok, true);
  assert.equal(joined.room.players.length, 2);

  const hostQuestion = once(host, 'game:question');
  const guestQuestion = once(guest, 'game:question');
  const started = await emit(host, 'room:start', null);
  assert.equal(started.ok, true);
  const [question] = await Promise.all([hostQuestion, guestQuestion]);
  assert.equal(question.mode, 'capitals');
  assert.ok(question.prompt);
  assert.equal(question.flagCode, null);

  const feedback = once(host, 'game:feedback');
  const correctCode = rooms.get(code).questions[0].correct;
  const answered = await emit(host, 'game:answer', { index: question.index, code: correctCode });
  assert.equal(answered.ok, true);
  assert.deepEqual(await feedback, {
    correct: true,
    answer: rooms.get(code).questions[0].name,
    correctCode,
    score: 1
  });

  host.close();
  await new Promise((resolve) => setTimeout(resolve, 50));
  reconnectedHost = createClient(url, socketOptions('host-test-id'));
  await once(reconnectedHost, 'connect');
  const resumedQuestion = once(reconnectedHost, 'game:question');
  const resumed = await emit(reconnectedHost, 'room:join', { name: 'Host', code });
  assert.equal(resumed.ok, true);
  assert.equal(resumed.room.status, 'playing');
  assert.equal(resumed.room.players.find(({ name }) => name === 'Host').score, 1);
  assert.equal((await resumedQuestion).index, 1);

  const ended = Promise.all([once(reconnectedHost, 'game:ended'), once(guest, 'game:ended')]);
  await endGame(rooms.get(code));
  const [hostResult, guestResult] = await ended;
  assert.equal(hostResult.status, 'finished');
  assert.equal(guestResult.players.find(({ name }) => name === 'Host').score, 1);
});
