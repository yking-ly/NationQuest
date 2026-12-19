const socketPath = ['localhost', '127.0.0.1'].includes(location.hostname) ? '/socket.io' : '/api/socket-io/socket.io';
const socket = io({ autoConnect: false, path: socketPath, transports: ['websocket'] });
const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const views = $$('.view');
const elements = {
  connectionDot: $('#connection-dot'), connectionText: $('#connection-text'), name: $('#player-name'),
  nameField: $('#player-name-field'), accountBar: $('#account-bar'), accountUsername: $('#account-username'),
  authEmail: $('#auth-email'), authPassword: $('#auth-password'), authError: $('#auth-error'), authStatus: $('#auth-status'),
  usernameInput: $('#username-input'), usernameError: $('#username-error'),
  roomCode: $('#room-code'), maxPlayers: $('#max-players'), publicRoom: $('#public-room'),
  homeError: $('#home-error'), lobbyError: $('#lobby-error'), resultsError: $('#results-error'),
  publicRooms: $('#public-rooms'), partyCode: $('#party-code'), lobbyMode: $('#lobby-mode'), lobbyDuration: $('#lobby-duration'),
  lobbyCapacity: $('#lobby-capacity'), lobbyAccess: $('#lobby-access'), playerCount: $('#player-count'),
  lobbyPlayers: $('#lobby-players'), startGame: $('#start-game'), hostNote: $('#host-note'),
  gameCode: $('#game-code'), gameTimer: $('#game-timer'), mainClock: $('#main-clock'), myScore: $('#my-score'),
  questionKicker: $('#question-kicker'), flagStage: $('#flag-stage'), flag: $('#flag'),
  capitalStage: $('#capital-stage'), capitalCountry: $('#capital-country'),
  answers: $('#answers'), feedback: $('#feedback'), liveLeaderboard: $('#live-leaderboard'),
  resultTitle: $('#result-title'), finalLeaderboard: $('#final-leaderboard'), rematch: $('#rematch'), rematchNote: $('#rematch-note')
};

let room = null;
let question = null;
let clockId = null;
let answerLocked = true;
let mode = null;
let soloCountries = [];
let soloOrder = [];
let soloIndex = 0;
let soloScore = 0;
let soloEndsAt = 0;
let soloGameMode = 'flags';
let authEnabled = false;
let supabaseClient = null;
let currentSession = null;
let currentUsername = '';
const guestId = localStorage.getItem('flagQuestGuestId') || crypto.randomUUID();
let currentPlayerId = guestId;
localStorage.setItem('flagQuestGuestId', guestId);

elements.name.value = localStorage.getItem('flagQuestName') || '';
const linkedRoom = new URLSearchParams(location.search).get('room');
if (linkedRoom) elements.roomCode.value = linkedRoom.toUpperCase().slice(0, 6);

function showView(id) {
  for (const view of views) view.hidden = view.id !== id;
  scrollTo({ top: 0, behavior: 'smooth' });
}

function playerName() {
  if (currentUsername) return currentUsername;
  const name = elements.name.value.trim();
  if (name) localStorage.setItem('flagQuestName', name);
  return name;
}

function connectGameSocket() {
  elements.connectionText.textContent = 'Connecting';
  currentPlayerId = currentSession?.user.id || guestId;
  socket.auth = currentSession ? { token: currentSession.access_token, guestId } : { guestId };
  if (!socket.connected) socket.connect();
}

function showSignedOut() {
  currentSession = null;
  currentUsername = '';
  socket.disconnect();
  elements.connectionDot.classList.remove('online');
  elements.connectionText.textContent = 'Sign in';
  elements.accountBar.hidden = true;
  showError(elements.authError);
  elements.authStatus.textContent = '';
  showView('auth-view');
}

async function loadAccount(session) {
  currentSession = session;
  currentPlayerId = session.user.id;
  const { data: profile, error } = await supabaseClient
    .from('profiles').select('username').eq('id', session.user.id).maybeSingle();
  if (error) {
    showView('auth-view');
    return showError(elements.authError, 'Your profile could not be loaded. Check the database setup.');
  }
  if (!profile) {
    elements.accountBar.hidden = true;
    elements.connectionText.textContent = 'Choose username';
    showView('username-view');
    return;
  }
  currentUsername = profile.username;
  elements.accountUsername.textContent = `@${currentUsername}`;
  elements.accountBar.hidden = false;
  elements.nameField.hidden = true;
  connectGameSocket();
  if (['loading-view', 'auth-view', 'username-view'].some((id) => !document.getElementById(id).hidden)) showView('home-view');
}

async function initializeAuth() {
  try {
    const response = await fetch('/api/config');
    const config = await response.json();
    authEnabled = Boolean(config.auth?.enabled);
    if (!authEnabled) {
      elements.nameField.hidden = false;
      connectGameSocket();
      showView('home-view');
      return;
    }
    if (!window.supabase?.createClient) throw new Error('Authentication library unavailable');
    supabaseClient = window.supabase.createClient(config.auth.url, config.auth.publishableKey);
    supabaseClient.auth.onAuthStateChange((event, session) => {
      setTimeout(() => {
        if (event === 'SIGNED_OUT' || !session) showSignedOut();
        else if (event === 'SIGNED_IN' && session.user.id !== currentSession?.user?.id) loadAccount(session);
        else if (event === 'TOKEN_REFRESHED') {
          currentSession = session;
          socket.auth = { token: session.access_token, guestId };
        }
      }, 0);
    });
    const { data: { session }, error } = await supabaseClient.auth.getSession();
    if (error) throw error;
    if (session) await loadAccount(session);
    else showSignedOut();
  } catch {
    showView('auth-view');
    showError(elements.authError, 'Authentication is unavailable. Check your Supabase configuration.');
  }
}

function authCredentials() {
  const email = elements.authEmail.value.trim();
  const password = elements.authPassword.value;
  showError(elements.authError);
  elements.authStatus.textContent = '';
  if (!email || !email.includes('@')) {
    showError(elements.authError, 'Enter a valid email address.');
    return null;
  }
  if (password.length < 8) {
    showError(elements.authError, 'Password must contain at least 8 characters.');
    return null;
  }
  return { email, password };
}

async function emailSignIn() {
  const credentials = authCredentials();
  if (!credentials) return;
  const { data, error } = await supabaseClient.auth.signInWithPassword(credentials);
  if (error) return showError(elements.authError, error.message);
  await loadAccount(data.session);
}

async function emailSignUp() {
  const credentials = authCredentials();
  if (!credentials) return;
  const { data, error } = await supabaseClient.auth.signUp({
    ...credentials,
    options: { emailRedirectTo: `${location.origin}${location.pathname}` }
  });
  if (error) return showError(elements.authError, error.message);
  if (data.session) await loadAccount(data.session);
  else elements.authStatus.textContent = 'Check your email to confirm your account, then sign in.';
}

async function googleSignIn() {
  showError(elements.authError);
  const { error } = await supabaseClient.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: `${location.origin}${location.pathname}` }
  });
  if (error) showError(elements.authError, error.message);
}

async function claimUsername() {
  const username = elements.usernameInput.value.trim();
  showError(elements.usernameError);
  if (!/^[A-Za-z][A-Za-z0-9_]{2,19}$/.test(username)) {
    return showError(elements.usernameError, 'Use 3–20 characters, start with a letter, and use only letters, numbers, or underscores.');
  }
  const { error } = await supabaseClient.from('profiles').insert({
    id: currentSession.user.id,
    username
  });
  if (error?.code === '23505') return showError(elements.usernameError, 'That username is already taken.');
  if (error) return showError(elements.usernameError, 'Username could not be saved. Please try again.');
  await loadAccount(currentSession);
}

async function signOut() {
  if (supabaseClient) await supabaseClient.auth.signOut({ scope: 'local' });
  showSignedOut();
}

function showError(element, message = '') {
  element.textContent = message;
}

function durationLabel(seconds) {
  return `${seconds / 60} minute${seconds === 60 ? '' : 's'}`;
}

function gameModeLabel(gameMode) {
  return gameMode === 'capitals' ? 'Capitals' : 'Flags';
}

function emitWithReply(event, payload, onSuccess, errorElement = elements.homeError) {
  showError(errorElement);
  socket.emit(event, payload, (response = {}) => {
    if (!response.ok) return showError(errorElement, response.error || 'Something went wrong.');
    onSuccess?.(response);
  });
}

function enterRoom(response) {
  mode = 'multiplayer';
  $('#game-view').classList.remove('solo');
  room = response.room;
  history.replaceState({}, '', `?room=${room.code}`);
  renderRoom();
}

function renderPublicRooms(rooms) {
  elements.publicRooms.replaceChildren();
  if (!rooms.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    empty.textContent = 'No open parties yet. Create the first one!';
    elements.publicRooms.append(empty);
    return;
  }
  for (const openRoom of rooms) {
    const item = document.createElement('div');
    item.className = 'room-item';
    const copy = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = `${openRoom.host}’s party`;
    const meta = document.createElement('span');
    meta.textContent = `${gameModeLabel(openRoom.gameMode)} · ${durationLabel(openRoom.duration)} · ${openRoom.players}/${openRoom.maxPlayers} players`;
    copy.append(title, meta);
    const button = document.createElement('button');
    button.className = 'mini-button';
    button.type = 'button';
    button.textContent = 'Join';
    button.addEventListener('click', () => joinCode(openRoom.code));
    item.append(copy, button);
    elements.publicRooms.append(item);
  }
}

function playerRow(player, index, final = false) {
  const item = document.createElement('li');
  if (player.id === currentPlayerId) item.classList.add('me');
  const rank = document.createElement('span');
  rank.className = 'rank';
  rank.textContent = index + 1;
  const name = document.createElement('strong');
  name.textContent = player.name;
  const score = document.createElement('b');
  score.textContent = `${player.score} ${final ? 'correct' : ''}`;
  item.append(rank, name, score);
  return item;
}

function renderLeaderboard(target, final = false) {
  target.replaceChildren();
  const sorted = [...(room?.players || [])].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  sorted.forEach((player, index) => target.append(playerRow(player, index, final)));
}

function renderRoom() {
  if (!room) return;
  if (room.status === 'waiting') showView('lobby-view');
  if (room.status === 'finished') showResults();

  elements.partyCode.firstChild.textContent = `${room.code} `;
  elements.lobbyMode.textContent = gameModeLabel(room.gameMode);
  elements.lobbyDuration.textContent = durationLabel(room.duration);
  elements.lobbyCapacity.textContent = `${room.maxPlayers} players`;
  elements.lobbyAccess.textContent = room.isPublic ? 'Public' : 'Private';
  elements.playerCount.textContent = `${room.players.length} / ${room.maxPlayers}`;
  elements.gameCode.textContent = room.code;

  elements.lobbyPlayers.replaceChildren();
  for (const player of room.players) {
    const card = document.createElement('div');
    card.className = 'player-card';
    const avatar = document.createElement('span');
    avatar.textContent = player.name.slice(0, 1).toUpperCase();
    const name = document.createElement('strong');
    name.textContent = player.name;
    const role = document.createElement('small');
    role.textContent = player.id === room.hostId ? 'HOST' : 'READY';
    card.append(avatar, name, role);
    elements.lobbyPlayers.append(card);
  }

  const isHost = currentPlayerId === room.hostId;
  elements.startGame.hidden = !isHost;
  elements.hostNote.hidden = isHost;
  elements.rematch.hidden = !isHost;
  elements.rematchNote.hidden = isHost;
  elements.startGame.disabled = room.players.length < 2;
  renderLeaderboard(elements.liveLeaderboard);
  elements.myScore.textContent = room.players.find(({ id }) => id === currentPlayerId)?.score || 0;
}

function joinCode(code) {
  emitWithReply('room:join', { name: playerName(), code }, enterRoom);
}

function copyInvite() {
  const url = `${location.origin}${location.pathname}?room=${room.code}`;
  navigator.clipboard?.writeText(url).then(() => {
    const original = $('#copy-link').textContent;
    $('#copy-link').textContent = 'Link copied!';
    setTimeout(() => { $('#copy-link').textContent = original; }, 1200);
  }).catch(() => prompt('Copy this invite link:', url));
}

function startClock(endsAt, onEnd) {
  clearInterval(clockId);
  let ended = false;
  const tick = () => {
    const remaining = Math.max(0, endsAt - Date.now());
    const seconds = Math.ceil(remaining / 1000);
    elements.gameTimer.textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    elements.mainClock.classList.toggle('warning', seconds <= 10);
    if (!remaining && !ended) {
      ended = true;
      clearInterval(clockId);
      onEnd?.();
    }
  };
  tick();
  clockId = setInterval(tick, 250);
}

function renderQuestion(nextQuestion) {
  question = nextQuestion;
  answerLocked = false;
  elements.feedback.textContent = '';
  const capitals = question.mode === 'capitals';
  elements.questionKicker.textContent = capitals ? 'NAME THE CAPITAL' : 'NAME THIS COUNTRY';
  elements.flagStage.hidden = capitals;
  elements.capitalStage.hidden = !capitals;
  if (capitals) elements.capitalCountry.textContent = question.prompt;
  else elements.flag.src = `https://flagcdn.com/w640/${question.flagCode}.png`;
  elements.answers.replaceChildren();
  question.choices.forEach((choice, index) => {
    const button = document.createElement('button');
    button.className = 'answer';
    button.type = 'button';
    button.dataset.code = choice.code;
    const key = document.createElement('span');
    key.className = 'answer-key';
    key.textContent = index + 1;
    const name = document.createElement('span');
    name.textContent = choice.name;
    button.append(key, name);
    button.addEventListener('click', () => answer(button));
    elements.answers.append(button);
  });
}

function answer(button) {
  if (answerLocked || !question) return;
  answerLocked = true;
  $$('.answer').forEach((choice) => { choice.disabled = true; });
  if (mode === 'solo') {
    const correct = button.dataset.code === question.correctCode;
    const correctButton = elements.answers.querySelector(`[data-code="${question.correctCode}"]`);
    correctButton?.classList.add('correct');
    if (correct) soloScore++;
    else button.classList.add('wrong');
    elements.myScore.textContent = soloScore;
    const answerName = question.choices.find(({ code }) => code === question.correctCode).name;
    elements.feedback.textContent = correct ? `Correct — ${answerName}!` : `That was ${answerName}.`;
    setTimeout(() => { if (Date.now() < soloEndsAt) nextSoloQuestion(); }, 450);
    return;
  }
  socket.emit('game:answer', { index: question.index, code: button.dataset.code }, (response) => {
    if (!response?.ok) answerLocked = false;
  });
}

function shuffled(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function nextSoloQuestion() {
  if (soloIndex >= soloOrder.length) {
    soloOrder = shuffled(soloCountries);
    soloIndex = 0;
  }
  const correct = soloOrder[soloIndex++];
  const distractors = shuffled(soloCountries.filter(([code]) => code !== correct[0])).slice(0, 3);
  renderQuestion({
    index: soloIndex - 1,
    mode: soloGameMode,
    flagCode: soloGameMode === 'flags' ? correct[0] : null,
    correctCode: correct[0],
    prompt: correct[1],
    choices: shuffled([correct, ...distractors]).map(([code, name, capital]) => ({
      code,
      name: soloGameMode === 'capitals' ? capital : name
    }))
  });
}

async function startSolo() {
  showError(elements.homeError);
  try {
    if (!soloCountries.length) {
      const response = await fetch('/api/countries');
      if (!response.ok) throw new Error('Countries unavailable');
      soloCountries = await response.json();
    }
    if (room) socket.emit('room:leave');
    mode = 'solo';
    room = null;
    soloScore = 0;
    soloIndex = 0;
    soloOrder = shuffled(soloCountries);
    soloGameMode = $('input[name="game-mode"]:checked').value;
    const duration = Number($('input[name="duration"]:checked').value);
    soloEndsAt = Date.now() + duration * 1000;
    $('#game-view').classList.add('solo');
    elements.gameCode.textContent = 'SOLO';
    elements.myScore.textContent = '0';
    showView('game-view');
    startClock(soloEndsAt, showSoloResults);
    nextSoloQuestion();
  } catch {
    showError(elements.homeError, 'Solo mode could not load. Please try again.');
  }
}

function showSoloResults() {
  answerLocked = true;
  showView('results-view');
  elements.resultTitle.textContent = `You answered ${soloScore} ${soloScore === 1 ? 'question' : 'questions'} correctly!`;
  elements.finalLeaderboard.replaceChildren(playerRow({ id: currentPlayerId, name: 'You', score: soloScore }, 0, true));
  elements.rematch.hidden = false;
  elements.rematch.textContent = 'Play again ↻';
  elements.rematchNote.hidden = true;
}

function showResults() {
  mode = 'multiplayer';
  $('#game-view').classList.remove('solo');
  clearInterval(clockId);
  showView('results-view');
  const sorted = [...room.players].sort((a, b) => b.score - a.score);
  const winner = sorted[0];
  const tied = sorted.filter(({ score }) => score === winner.score).length > 1;
  elements.resultTitle.textContent = tied ? `It’s a tie at ${winner.score}!` : `${winner.name} wins with ${winner.score}!`;
  renderLeaderboard(elements.finalLeaderboard, true);
  elements.rematch.textContent = 'Back to lobby ↻';
}

$('#google-sign-in').addEventListener('click', googleSignIn);
$('#email-sign-in').addEventListener('click', emailSignIn);
$('#email-sign-up').addEventListener('click', emailSignUp);
$('#claim-username').addEventListener('click', claimUsername);
$('#sign-out').addEventListener('click', signOut);
$('.auth-sign-out').addEventListener('click', signOut);
elements.authPassword.addEventListener('keydown', (event) => { if (event.key === 'Enter') emailSignIn(); });
elements.usernameInput.addEventListener('keydown', (event) => { if (event.key === 'Enter') claimUsername(); });

$('#create-room').addEventListener('click', () => {
  const duration = Number($('input[name="duration"]:checked').value);
  emitWithReply('room:create', {
    name: playerName(), duration, gameMode: $('input[name="game-mode"]:checked').value,
    maxPlayers: Number(elements.maxPlayers.value), isPublic: elements.publicRoom.checked
  }, enterRoom);
});
$('#play-solo').addEventListener('click', startSolo);
$('#join-room').addEventListener('click', () => joinCode(elements.roomCode.value));
elements.roomCode.addEventListener('input', () => { elements.roomCode.value = elements.roomCode.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
elements.roomCode.addEventListener('keydown', (event) => { if (event.key === 'Enter') joinCode(elements.roomCode.value); });
$('#refresh-rooms').addEventListener('click', () => socket.emit('rooms:list', renderPublicRooms));
elements.partyCode.addEventListener('click', copyInvite);
$('#copy-link').addEventListener('click', copyInvite);
elements.startGame.addEventListener('click', () => emitWithReply('room:start', null, null, elements.lobbyError));
elements.rematch.addEventListener('click', () => {
  if (mode === 'solo') startSolo();
  else emitWithReply('room:reset', null, null, elements.resultsError);
});
$$('.leave-button').forEach((button) => button.addEventListener('click', () => {
  clearInterval(clockId);
  if (mode === 'multiplayer') socket.emit('room:leave');
  mode = null;
  room = null;
  history.replaceState({}, '', location.pathname);
  showView('home-view');
}));
$('#home-button').addEventListener('click', () => {
  clearInterval(clockId);
  if (mode === 'multiplayer' && room) socket.emit('room:leave');
  mode = null;
  room = null;
  history.replaceState({}, '', location.pathname);
  showView('home-view');
});
document.addEventListener('keydown', (event) => {
  if (!$('#game-view').hidden && !answerLocked && ['1','2','3','4'].includes(event.key)) {
    elements.answers.children[Number(event.key) - 1]?.click();
  }
});

socket.on('connect', () => {
  elements.connectionDot.classList.add('online');
  elements.connectionText.textContent = 'Online';
  socket.emit('rooms:list', renderPublicRooms);
  if (mode === 'multiplayer' && room?.code) {
    emitWithReply('room:join', { name: playerName(), code: room.code }, enterRoom, elements.homeError);
  }
});
socket.on('player:identity', (id) => { currentPlayerId = id; });
socket.on('disconnect', () => {
  elements.connectionDot.classList.remove('online');
  elements.connectionText.textContent = 'Reconnecting';
});
socket.on('connect_error', (error) => {
  elements.connectionDot.classList.remove('online');
  elements.connectionText.textContent = 'Offline';
  if (authEnabled) showError(elements.homeError, error.message || 'Could not connect to the game server.');
});
socket.on('rooms:update', renderPublicRooms);
socket.on('room:update', (nextRoom) => {
  if (mode === 'solo') return;
  mode = 'multiplayer';
  room = nextRoom;
  renderRoom();
});
socket.on('game:started', ({ endsAt }) => {
  if (mode === 'solo') return;
  showView('game-view');
  startClock(endsAt, () => socket.emit('game:finish'));
  elements.feedback.textContent = 'Get ready…';
});
socket.on('game:question', renderQuestion);
socket.on('game:feedback', ({ correct, answer, correctCode, score }) => {
  if (mode === 'solo') return;
  elements.myScore.textContent = score;
  const correctButton = elements.answers.querySelector(`[data-code="${correctCode}"]`);
  correctButton?.classList.add('correct');
  elements.feedback.textContent = correct ? `Correct — ${answer}!` : `That was ${answer}.`;
});
socket.on('game:ended', (finalRoom) => {
  if (mode === 'solo') return;
  room = finalRoom;
  showResults();
});

initializeAuth();
