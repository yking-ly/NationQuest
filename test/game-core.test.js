const test = require('node:test');
const assert = require('node:assert/strict');
const { COUNTRIES, CAPITALS, cleanName, normalizeSettings, validUsername, buildQuestions } = require('../game-core');

test('country dataset contains 195 unique codes', () => {
  assert.equal(COUNTRIES.length, 195);
  assert.equal(new Set(COUNTRIES.map(([code]) => code)).size, 195);
  assert.equal(Object.keys(CAPITALS).length, 195);
  assert.ok(COUNTRIES.every(([code]) => CAPITALS[code]));
});

test('room settings only allow supported durations and 2–8 players', () => {
  assert.deepEqual(normalizeSettings({ duration: 300, maxPlayers: 8, isPublic: true, gameMode: 'capitals' }), {
    duration: 300, maxPlayers: 8, isPublic: true, gameMode: 'capitals'
  });
  assert.deepEqual(normalizeSettings({ duration: 42, maxPlayers: 99 }), {
    duration: 60, maxPlayers: 2, isPublic: false, gameMode: 'flags'
  });
});

test('capital questions show a country and four capital choices', () => {
  for (const question of buildQuestions(25, () => 0.42, 'capitals')) {
    assert.equal(question.mode, 'capitals');
    assert.ok(question.prompt);
    assert.equal(question.name, CAPITALS[question.correct]);
    assert.equal(question.choices.length, 4);
    assert.ok(question.choices.some(({ code, name }) => code === question.correct && name === question.name));
  }
});

test('questions have four unique choices containing the answer', () => {
  for (const question of buildQuestions(25, () => 0.42)) {
    assert.equal(question.choices.length, 4);
    assert.equal(new Set(question.choices.map(({ code }) => code)).size, 4);
    assert.ok(question.choices.some(({ code }) => code === question.correct));
  }
});

test('player names are normalized and capped', () => {
  assert.equal(cleanName('  World   Player  '), 'World Player');
  assert.equal(cleanName('x'.repeat(30)).length, 20);
});

test('usernames begin with a letter and only use letters, digits, or underscores', () => {
  assert.equal(validUsername('Explorer_7'), true);
  assert.equal(validUsername('7Explorer'), false);
  assert.equal(validUsername('_Explorer'), false);
  assert.equal(validUsername('ab'), false);
  assert.equal(validUsername('name-with-dash'), false);
  assert.equal(validUsername('a'.repeat(21)), false);
});
