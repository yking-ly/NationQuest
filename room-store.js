const ROOM_TTL_SECONDS = 60 * 60 * 2;
const PUBLIC_ROOMS_KEY = 'flag-quest:public-rooms';

function createRoomStore(redisUrl) {
  const memory = new Map();
  let client;
  let ready;

  function redis() {
    if (!redisUrl) return null;
    if (!client) {
      const { createClient } = require('redis');
      client = createClient({ url: redisUrl });
      client.on('error', (error) => console.error('Redis error:', error.message));
      ready = client.connect();
    }
    return client;
  }

  async function connectedRedis() {
    const active = redis();
    if (ready) await ready;
    return active;
  }

  const roomKey = (code) => `flag-quest:room:${code}`;
  const questionsKey = (code) => `flag-quest:questions:${code}`;

  async function get(code) {
    if (!redisUrl) return memory.get(code) || null;
    const value = await (await connectedRedis()).get(roomKey(code));
    return value ? JSON.parse(value) : null;
  }

  async function exists(code) {
    if (!redisUrl) return memory.has(code);
    return Boolean(await (await connectedRedis()).exists(roomKey(code)));
  }

  async function save(room) {
    if (!redisUrl) {
      memory.set(room.code, room);
      return room;
    }
    const active = await connectedRedis();
    const stored = { ...room };
    delete stored.questions;
    const transaction = active.multi().set(roomKey(room.code), JSON.stringify(stored), { EX: ROOM_TTL_SECONDS });
    if (room.isPublic && room.status === 'waiting') transaction.sAdd(PUBLIC_ROOMS_KEY, room.code);
    else transaction.sRem(PUBLIC_ROOMS_KEY, room.code);
    await transaction.exec();
    return room;
  }

  async function create(room) {
    if (!redisUrl) {
      if (memory.has(room.code)) return false;
      memory.set(room.code, room);
      return true;
    }
    const created = await (await connectedRedis()).set(roomKey(room.code), JSON.stringify(room), {
      EX: ROOM_TTL_SECONDS,
      NX: true
    });
    return created === 'OK';
  }

  async function remove(code) {
    if (!redisUrl) {
      memory.delete(code);
      return;
    }
    const active = await connectedRedis();
    await active.multi().del(roomKey(code)).del(questionsKey(code)).sRem(PUBLIC_ROOMS_KEY, code).exec();
  }

  async function setQuestions(code, questions) {
    if (!redisUrl) {
      const room = memory.get(code);
      if (room) room.questions = questions;
      return;
    }
    await (await connectedRedis()).set(questionsKey(code), JSON.stringify(questions), { EX: ROOM_TTL_SECONDS });
  }

  async function getQuestion(code, index) {
    if (!redisUrl) return memory.get(code)?.questions?.[index] || null;
    const value = await (await connectedRedis()).get(questionsKey(code));
    return value ? JSON.parse(value)[index] || null : null;
  }

  async function clearQuestions(code) {
    if (!redisUrl) {
      const room = memory.get(code);
      if (room) room.questions = [];
      return;
    }
    await (await connectedRedis()).del(questionsKey(code));
  }

  async function listPublic() {
    if (!redisUrl) return [...memory.values()].filter((room) => room.isPublic && room.status === 'waiting');
    const active = await connectedRedis();
    const codes = await active.sMembers(PUBLIC_ROOMS_KEY);
    if (!codes.length) return [];
    const values = await active.mGet(codes.map(roomKey));
    const rooms = values.filter(Boolean).map(JSON.parse);
    const stale = codes.filter((_code, index) => !values[index]);
    if (stale.length) await active.sRem(PUBLIC_ROOMS_KEY, stale);
    return rooms.filter((room) => room.isPublic && room.status === 'waiting');
  }

  async function update(code, mutate) {
    if (!redisUrl) {
      const room = memory.get(code);
      if (!room) return { room: null, result: null };
      const result = await mutate(room);
      if (result?.deleteRoom) memory.delete(code);
      else memory.set(code, room);
      return { room: result?.deleteRoom ? null : room, result };
    }

    const active = await connectedRedis();
    const lockKey = `flag-quest:lock:${code}`;
    const token = `${process.pid}:${Date.now()}:${Math.random()}`;
    for (let attempt = 0; attempt < 20; attempt++) {
      if (await active.set(lockKey, token, { NX: true, PX: 3000 })) {
        try {
          const room = await get(code);
          if (!room) return { room: null, result: null };
          const result = await mutate(room);
          if (result?.deleteRoom) await remove(code);
          else await save(room);
          return { room: result?.deleteRoom ? null : room, result };
        } finally {
          await active.eval(
            "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) end return 0",
            { keys: [lockKey], arguments: [token] }
          );
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error('The room is busy. Please try again.');
  }

  async function count() {
    if (!redisUrl) return memory.size;
    return (await listPublic()).length;
  }

  return { memory, get, exists, save, create, remove, update, setQuestions, getQuestion, clearQuestions, listPublic, count };
}

module.exports = { createRoomStore, ROOM_TTL_SECONDS };
