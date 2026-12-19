const COUNTRIES = require('./countries');
const CAPITALS = require('./capitals');

const DURATIONS = new Set([60, 300, 600]);
const USERNAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]{2,19}$/;

function shuffled(items, random = Math.random) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function cleanName(value) {
  return String(value || '').trim().replace(/\s+/g, ' ').slice(0, 20);
}

function normalizeSettings(input = {}) {
  const duration = Number(input.duration);
  const maxPlayers = Number(input.maxPlayers);
  return {
    duration: DURATIONS.has(duration) ? duration : 60,
    maxPlayers: Number.isInteger(maxPlayers) && maxPlayers >= 2 && maxPlayers <= 8 ? maxPlayers : 2,
    isPublic: Boolean(input.isPublic),
    gameMode: input.gameMode === 'capitals' ? 'capitals' : 'flags'
  };
}

function validUsername(value) {
  return USERNAME_PATTERN.test(String(value || ''));
}

function buildQuestions(count = 600, random = Math.random, gameMode = 'flags') {
  const questions = [];
  while (questions.length < count) {
    for (const country of shuffled(COUNTRIES, random)) {
      const distractors = shuffled(COUNTRIES.filter(([code]) => code !== country[0]), random).slice(0, 3);
      const capitals = gameMode === 'capitals';
      questions.push({
        correct: country[0],
        name: capitals ? CAPITALS[country[0]] : country[1],
        prompt: country[1],
        mode: capitals ? 'capitals' : 'flags',
        choices: shuffled([country, ...distractors], random).map(([code, name]) => ({
          code,
          name: capitals ? CAPITALS[code] : name
        }))
      });
      if (questions.length === count) break;
    }
  }
  return questions;
}

module.exports = { COUNTRIES, CAPITALS, DURATIONS, USERNAME_PATTERN, shuffled, cleanName, normalizeSettings, validUsername, buildQuestions };
