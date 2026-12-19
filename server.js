require('dotenv').config({ quiet: true });
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { createClient: createSupabaseClient } = require('@supabase/supabase-js');
const { createRoomStore } = require('./room-store');
const { COUNTRIES, CAPITALS, cleanName, normalizeSettings, buildQuestions } = require('./game-core');

const PORT = Number(process.env.PORT) || 3000;
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY;
const REDIS_URL = process.env.REDIS_URL;
const AUTH_ENABLED = Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);
const roomStore = createRoomStore(REDIS_URL);
const rooms = roomStore.memory;
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: false }, transports: ['websocket'] });

let adapterReady = Promise.resolve();
if (REDIS_URL) {
  const { createClient } = require('redis');
  const { createAdapter } = require('@socket.io/redis-adapter');
  const publisher = createClient({ url: REDIS_URL });
  const subscriber = publisher.duplicate();
  publisher.on('error', (error) => console.error('Redis publisher error:', error.message));
  subscriber.on('error', (error) => console.error('Redis subscriber error:', error.message));
  adapterReady = Promise.all([publisher.connect(), subscriber.connect()])
    .then(() => io.adapter(createAdapter(publisher, subscriber)));
}

app.use(express.static(path.join(__dirname, 'public')));
app.get('/health', async (_request, response) => response.json({ ok: true, rooms: await roomStore.count() }));
app.get('/api/countries', (_request, response) => response.json(
  COUNTRIES.map(([code, name]) => [code, name, CAPITALS[code]])
));
app.get('/api/config', (_request, response) => response.json({
  auth: AUTH_ENABLED ? { enabled: true, url: SUPABASE_URL, publishableKey: SUPABASE_PUBLISHABLE_KEY } : { enabled: false }
}));
app.get('*path', (_request, response) => response.sendFile(path.join(__dirname, 'public', 'index.html')));

function playerId(socket) {
  return socket.data.user?.id || socket.data.guestId || socket.id;
}

async function makeCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do code = Array.from({ length: 6 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
  while (await roomStore.exists(code));
  return code;
}

async function publicRooms() {
  return (await roomStore.listPublic())
    .filter((room) => room.players.length < room.maxPlayers)
    .map((room) => ({
      code: room.code,
      host: room.players.find(({ id }) => id === room.hostId)?.name || 'Player',
      gameMode: room.gameMode,
      duration: room.duration,
      players: room.players.length,
      maxPlayers: room.maxPlayers
    }));
}

function roomView(room) {
  return {
    code: room.code,
    hostId: room.hostId,
    status: room.status,
    gameMode: room.gameMode,
    duration: room.duration,
    maxPlayers: room.maxPlayers,
    isPublic: room.isPublic,
    endsAt: room.endsAt,
    players: room.players.map(({ id, name, score, connected }) => ({ id, name, score, connected }))
  };
}

async function broadcastRoom(room) {
  io.to(room.code).emit('room:update', roomView(room));
  io.emit('rooms:update', await publicRooms());
}

async function sendQuestion(socket, room, player) {
  if (!socket || room.status !== 'playing') return;
  if (Date.now() >= room.endsAt) return endGame(room);
  const question = await roomStore.getQuestion(room.code, player.index);
  if (!question) return;
  socket.emit('game:question', {
    index: player.index,
    mode: room.gameMode,
    flagCode: room.gameMode === 'flags' ? question.correct : null,
    prompt: question.prompt,
    choices: question.choices,
    endsAt: room.endsAt
  });
}

async function endGame(roomOrCode) {
  const code = typeof roomOrCode === 'string' ? roomOrCode : roomOrCode?.code;
  if (!code) return null;
  const updated = await roomStore.update(code, (room) => {
    if (room.status !== 'playing') return { changed: false };
    room.status = 'finished';
    room.endsAt = null;
    return { changed: true };
  });
  if (!updated.room || !updated.result?.changed) return updated.room;
  io.to(code).emit('game:ended', roomView(updated.room));
  await broadcastRoom(updated.room);
  return updated.room;
}

async function leaveCurrentRoom(socket) {
  const code = socket.data.roomCode;
  if (!code) return;
  const id = playerId(socket);
  const updated = await roomStore.update(code, (room) => {
    room.players = room.players.filter((player) => player.id !== id);
    if (!room.players.length) return { deleteRoom: true };
    if (room.hostId === id) room.hostId = room.players[0].id;
    return { changed: true };
  });
  socket.leave(code);
  socket.data.roomCode = undefined;
  if (updated.room) await broadcastRoom(updated.room);
  else io.emit('rooms:update', await publicRooms());
}

async function joinRoom(socket, code, name, callback) {
  if (!name) return callback({ ok: false, error: 'Enter a player name.' });
  const id = playerId(socket);
  if (socket.data.roomCode && socket.data.roomCode !== code) await leaveCurrentRoom(socket);
  const updated = await roomStore.update(code, (room) => {
    const existing = room.players.find((player) => player.id === id);
    if (existing) {
      existing.socketId = socket.id;
      existing.connected = true;
      existing.lastSeen = Date.now();
      return { rejoined: true };
    }

    if (room.status !== 'waiting') return { error: 'This match has already started.' };
    const staleBefore = Date.now() - 60_000;
    room.players = room.players.filter((player) => player.connected || player.lastSeen > staleBefore);
    if (!room.players.some((player) => player.id === room.hostId)) room.hostId = room.players[0]?.id || id;
    if (room.players.length >= room.maxPlayers) return { error: 'This party is full.' };
    room.players.push({ id, socketId: socket.id, name, score: 0, index: 0, lastAnswerAt: 0, connected: true, lastSeen: Date.now() });
    return { joined: true };
  });

  if (!updated.room) return callback({ ok: false, error: 'Party not found. Check the code and try again.' });
  if (updated.result?.error) return callback({ ok: false, error: updated.result.error });
  socket.join(code);
  socket.data.roomCode = code;
  callback({ ok: true, room: roomView(updated.room) });
  await broadcastRoom(updated.room);
  if (updated.room.status === 'playing') {
    socket.emit('game:started', { endsAt: updated.room.endsAt });
    await sendQuestion(socket, updated.room, updated.room.players.find((player) => player.id === id));
  }
}

io.use(async (socket, next) => {
  try {
    await adapterReady;
    const suppliedGuestId = String(socket.handshake.auth?.guestId || '');
    socket.data.guestId = /^[a-zA-Z0-9-]{8,64}$/.test(suppliedGuestId) ? suppliedGuestId : socket.id;
    if (!AUTH_ENABLED) return next();
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error('Authentication required.'));
    const client = createSupabaseClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false }
    });
    const { data: { user }, error: userError } = await client.auth.getUser(token);
    if (userError || !user) return next(new Error('Your session is no longer valid.'));
    const { data: profile, error: profileError } = await client
      .from('profiles').select('username').eq('id', user.id).single();
    if (profileError || !profile) return next(new Error('Choose a username before playing.'));
    socket.data.user = { id: user.id, username: profile.username };
    next();
  } catch (error) {
    console.error(error);
    next(new Error('The game service is temporarily unavailable.'));
  }
});

io.on('connection', async (socket) => {
  socket.emit('player:identity', playerId(socket));
  socket.emit('rooms:update', await publicRooms());

  socket.on('rooms:list', async (callback = () => {}) => callback(await publicRooms()));

  socket.on('room:create', async (input = {}, callback = () => {}) => {
    try {
      const name = socket.data.user?.username || cleanName(input.name);
      if (!name) return callback({ ok: false, error: 'Enter a player name.' });
      const settings = normalizeSettings(input);
      let room;
      do {
        room = {
          code: await makeCode(), hostId: playerId(socket), status: 'waiting', players: [], endsAt: null, ...settings
        };
      } while (!await roomStore.create(room));
      await joinRoom(socket, room.code, name, callback);
    } catch (error) {
      console.error(error);
      callback({ ok: false, error: 'The party could not be created.' });
    }
  });

  socket.on('room:join', async (input = {}, callback = () => {}) => {
    try {
      const code = String(input.code || '').trim().toUpperCase();
      await joinRoom(socket, code, socket.data.user?.username || cleanName(input.name), callback);
    } catch (error) {
      console.error(error);
      callback({ ok: false, error: 'The party could not be joined.' });
    }
  });

  socket.on('room:start', async (input, acknowledgement) => {
    const callback = typeof input === 'function' ? input : typeof acknowledgement === 'function' ? acknowledgement : () => {};
    try {
      const code = socket.data.roomCode;
      const updated = await roomStore.update(code, (room) => {
        if (room.hostId !== playerId(socket)) return { error: 'Only the host can start.' };
        if (room.status !== 'waiting') return { error: 'The match is not waiting.' };
        if (room.players.length < 2) return { error: 'At least two players are required.' };
        room.status = 'playing';
        room.endsAt = Date.now() + room.duration * 1000;
        for (const player of room.players) {
          player.score = 0;
          player.index = 0;
          player.lastAnswerAt = 0;
        }
        return { started: true };
      });
      if (!updated.room) return callback({ ok: false, error: 'Party not found.' });
      if (updated.result?.error) return callback({ ok: false, error: updated.result.error });
      const questions = buildQuestions(600, Math.random, updated.room.gameMode);
      await roomStore.setQuestions(code, questions);
      await broadcastRoom(updated.room);
      io.to(code).emit('game:started', { endsAt: updated.room.endsAt });
      for (const player of updated.room.players) {
        await sendQuestion(io.to(player.socketId), updated.room, player);
      }
      callback({ ok: true });
    } catch (error) {
      console.error(error);
      callback({ ok: false, error: 'The match could not be started.' });
    }
  });

  socket.on('game:answer', async (input = {}, callback = () => {}) => {
    try {
      const code = socket.data.roomCode;
      const question = await roomStore.getQuestion(code, Number(input.index));
      if (!question) return callback({ ok: false });
      const id = playerId(socket);
      const updated = await roomStore.update(code, (room) => {
        const player = room.players.find((candidate) => candidate.id === id);
        if (!player || room.status !== 'playing') return { error: true };
        if (Date.now() >= room.endsAt) return { expired: true };
        if (Number(input.index) !== player.index || Date.now() - player.lastAnswerAt < 100) return { error: true };
        player.lastAnswerAt = Date.now();
        const correct = input.code === question.correct;
        if (correct) player.score++;
        player.index++;
        return { correct, score: player.score };
      });
      if (updated.result?.expired) {
        await endGame(code);
        return callback({ ok: false });
      }
      if (!updated.room || updated.result?.error) return callback({ ok: false });
      socket.emit('game:feedback', {
        correct: updated.result.correct,
        answer: question.name,
        correctCode: question.correct,
        score: updated.result.score
      });
      await broadcastRoom(updated.room);
      setTimeout(async () => {
        const current = await roomStore.get(code);
        const currentPlayer = current?.players.find((candidate) => candidate.id === id);
        if (current && currentPlayer) await sendQuestion(socket, current, currentPlayer);
      }, 450);
      callback({ ok: true });
    } catch (error) {
      console.error(error);
      callback({ ok: false });
    }
  });

  socket.on('game:finish', async () => {
    const room = await roomStore.get(socket.data.roomCode);
    if (room?.status === 'playing' && Date.now() >= room.endsAt) await endGame(room.code);
  });

  socket.on('room:reset', async (input, acknowledgement) => {
    const callback = typeof input === 'function' ? input : typeof acknowledgement === 'function' ? acknowledgement : () => {};
    try {
      const code = socket.data.roomCode;
      const updated = await roomStore.update(code, (room) => {
        if (room.hostId !== playerId(socket) || room.status !== 'finished') return { error: true };
        room.status = 'waiting';
        room.endsAt = null;
        for (const player of room.players) {
          player.score = 0;
          player.index = 0;
          player.lastAnswerAt = 0;
        }
        return { reset: true };
      });
      if (!updated.room || updated.result?.error) return callback({ ok: false });
      await roomStore.clearQuestions(code);
      await broadcastRoom(updated.room);
      callback({ ok: true });
    } catch (error) {
      console.error(error);
      callback({ ok: false });
    }
  });

  socket.on('room:leave', () => leaveCurrentRoom(socket).catch(console.error));
  socket.on('disconnect', async () => {
    const code = socket.data.roomCode;
    if (!code) return;
    const id = playerId(socket);
    const updated = await roomStore.update(code, (room) => {
      const player = room.players.find((candidate) => candidate.id === id);
      if (player && player.socketId === socket.id) {
        player.connected = false;
        player.lastSeen = Date.now();
      }
      return { disconnected: true };
    });
    if (updated.room) await broadcastRoom(updated.room);
  });
});

if (require.main === module) {
  server.listen(PORT, () => console.log(`Nation Quest running at http://localhost:${PORT}`));
}

module.exports = server;
Object.assign(module.exports, { app, server, rooms, roomStore, makeCode, publicRooms, endGame });
