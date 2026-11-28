const COUNTRIES = [
  ['af','Afghanistan'],['al','Albania'],['dz','Algeria'],['ad','Andorra'],['ao','Angola'],['ag','Antigua and Barbuda'],['ar','Argentina'],['am','Armenia'],['au','Australia'],['at','Austria'],['az','Azerbaijan'],
  ['bs','The Bahamas'],['bh','Bahrain'],['bd','Bangladesh'],['bb','Barbados'],['by','Belarus'],['be','Belgium'],['bz','Belize'],['bj','Benin'],['bt','Bhutan'],['bo','Bolivia'],['ba','Bosnia and Herzegovina'],['bw','Botswana'],['br','Brazil'],['bn','Brunei'],['bg','Bulgaria'],['bf','Burkina Faso'],['bi','Burundi'],
  ['cv','Cabo Verde'],['kh','Cambodia'],['cm','Cameroon'],['ca','Canada'],['cf','Central African Republic'],['td','Chad'],['cl','Chile'],['cn','China'],['co','Colombia'],['km','Comoros'],['cr','Costa Rica'],['ci','Côte d’Ivoire'],['hr','Croatia'],['cu','Cuba'],['cy','Cyprus'],['cz','Czechia'],
  ['cd','Democratic Republic of the Congo'],['dk','Denmark'],['dj','Djibouti'],['dm','Dominica'],['do','Dominican Republic'],
  ['ec','Ecuador'],['eg','Egypt'],['sv','El Salvador'],['gq','Equatorial Guinea'],['er','Eritrea'],['ee','Estonia'],['sz','Eswatini'],['et','Ethiopia'],
  ['fj','Fiji'],['fi','Finland'],['fr','France'],
  ['ga','Gabon'],['gm','The Gambia'],['ge','Georgia'],['de','Germany'],['gh','Ghana'],['gr','Greece'],['gd','Grenada'],['gt','Guatemala'],['gn','Guinea'],['gw','Guinea-Bissau'],['gy','Guyana'],
  ['ht','Haiti'],['hn','Honduras'],['hu','Hungary'],
  ['is','Iceland'],['in','India'],['id','Indonesia'],['ir','Iran'],['iq','Iraq'],['ie','Ireland'],['il','Israel'],['it','Italy'],
  ['jm','Jamaica'],['jp','Japan'],['jo','Jordan'],
  ['kz','Kazakhstan'],['ke','Kenya'],['ki','Kiribati'],['kw','Kuwait'],['kg','Kyrgyzstan'],
  ['la','Laos'],['lv','Latvia'],['lb','Lebanon'],['ls','Lesotho'],['lr','Liberia'],['ly','Libya'],['li','Liechtenstein'],['lt','Lithuania'],['lu','Luxembourg'],
  ['mg','Madagascar'],['mw','Malawi'],['my','Malaysia'],['mv','Maldives'],['ml','Mali'],['mt','Malta'],['mh','Marshall Islands'],['mr','Mauritania'],['mu','Mauritius'],['mx','Mexico'],['fm','Micronesia'],['md','Moldova'],['mc','Monaco'],['mn','Mongolia'],['me','Montenegro'],['ma','Morocco'],['mz','Mozambique'],['mm','Myanmar'],
  ['na','Namibia'],['nr','Nauru'],['np','Nepal'],['nl','Netherlands'],['nz','New Zealand'],['ni','Nicaragua'],['ne','Niger'],['ng','Nigeria'],['kp','North Korea'],['mk','North Macedonia'],['no','Norway'],
  ['om','Oman'],
  ['pk','Pakistan'],['pw','Palau'],['ps','Palestine'],['pa','Panama'],['pg','Papua New Guinea'],['py','Paraguay'],['pe','Peru'],['ph','Philippines'],['pl','Poland'],['pt','Portugal'],
  ['qa','Qatar'],
  ['cg','Republic of the Congo'],['ro','Romania'],['ru','Russia'],['rw','Rwanda'],
  ['kn','Saint Kitts and Nevis'],['lc','Saint Lucia'],['vc','Saint Vincent and the Grenadines'],['ws','Samoa'],['sm','San Marino'],['st','São Tomé and Príncipe'],['sa','Saudi Arabia'],['sn','Senegal'],['rs','Serbia'],['sc','Seychelles'],['sl','Sierra Leone'],['sg','Singapore'],['sk','Slovakia'],['si','Slovenia'],['sb','Solomon Islands'],['so','Somalia'],['za','South Africa'],['kr','South Korea'],['ss','South Sudan'],['es','Spain'],['lk','Sri Lanka'],['sd','Sudan'],['sr','Suriname'],['se','Sweden'],['ch','Switzerland'],['sy','Syria'],
  ['tj','Tajikistan'],['tz','Tanzania'],['th','Thailand'],['tl','Timor-Leste'],['tg','Togo'],['to','Tonga'],['tt','Trinidad and Tobago'],['tn','Tunisia'],['tr','Türkiye'],['tm','Turkmenistan'],['tv','Tuvalu'],
  ['ug','Uganda'],['ua','Ukraine'],['ae','United Arab Emirates'],['gb','United Kingdom'],['us','United States'],['uy','Uruguay'],['uz','Uzbekistan'],
  ['vu','Vanuatu'],['va','Vatican City'],['ve','Venezuela'],['vn','Vietnam'],['ye','Yemen'],['zm','Zambia'],['zw','Zimbabwe']
];

const TOTAL_ROUNDS = 10;
const $ = (selector) => document.querySelector(selector);
const elements = {
  game: $('#game'), result: $('#result'), flag: $('#flag'), answers: $('#answers'),
  score: $('#score'), streak: $('#streak'), round: $('#round-label'), progress: $('#progress-bar'),
  feedback: $('#feedback'), next: $('#next'), finalScore: $('#final-score'),
  resultTitle: $('#result-title'), resultMessage: $('#result-message'), restart: $('#restart')
};

let rounds = [];
let roundIndex = 0;
let score = 0;
let streak = 0;
let locked = false;

console.assert(COUNTRIES.length === 195, `Expected 195 countries, found ${COUNTRIES.length}`);
console.assert(new Set(COUNTRIES.map(([code]) => code)).size === COUNTRIES.length, 'Country codes must be unique');

function shuffled(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function startGame() {
  rounds = shuffled(COUNTRIES).slice(0, TOTAL_ROUNDS);
  roundIndex = score = streak = 0;
  elements.score.textContent = elements.streak.textContent = '0';
  elements.result.hidden = true;
  elements.game.hidden = false;
  showRound();
}

function showRound() {
  locked = false;
  const country = rounds[roundIndex];
  const distractors = shuffled(COUNTRIES.filter((item) => item[0] !== country[0])).slice(0, 3);
  const choices = shuffled([country, ...distractors]);

  elements.round.textContent = `ROUND ${roundIndex + 1} OF ${TOTAL_ROUNDS}`;
  elements.progress.style.width = `${((roundIndex + 1) / TOTAL_ROUNDS) * 100}%`;
  elements.flag.src = `https://flagcdn.com/w640/${country[0]}.png`;
  elements.flag.alt = `Flag to identify — round ${roundIndex + 1}`;
  elements.feedback.textContent = '';
  elements.next.hidden = true;
  elements.answers.replaceChildren(...choices.map((choice, index) => answerButton(choice, country, index)));
}

function answerButton(choice, country, index) {
  const button = document.createElement('button');
  button.className = 'answer';
  button.type = 'button';
  button.dataset.code = choice[0];
  button.innerHTML = `<span class="answer-key">${index + 1}</span><span>${choice[1]}</span>`;
  button.addEventListener('click', () => selectAnswer(button, country));
  return button;
}

function selectAnswer(selected, country) {
  if (locked) return;
  locked = true;
  const correct = selected.dataset.code === country[0];

  if (correct) {
    score++;
    streak++;
    selected.classList.add('correct');
    elements.feedback.textContent = `Correct — that’s ${country[1]}!`;
  } else {
    streak = 0;
    selected.classList.add('wrong');
    elements.answers.querySelector(`[data-code="${country[0]}"]`).classList.add('correct');
    elements.feedback.textContent = `Not quite — that’s ${country[1]}.`;
  }

  elements.score.textContent = score;
  elements.streak.textContent = streak;
  [...elements.answers.children].forEach((button) => { button.disabled = true; });
  elements.next.textContent = roundIndex === TOTAL_ROUNDS - 1 ? 'See results →' : 'Next flag →';
  elements.next.hidden = false;
  elements.next.focus();
}

function nextRound() {
  if (!locked) return;
  if (++roundIndex < TOTAL_ROUNDS) showRound();
  else showResult();
}

function showResult() {
  elements.game.hidden = true;
  elements.result.hidden = false;
  elements.finalScore.textContent = score;
  const result = score === 10
    ? ['Perfect score!', 'You’re a true flag expert. The world map has nothing on you.']
    : score >= 7
      ? ['Great explorer!', 'That was a strong run. A few more trips around the globe and you’ll be unstoppable.']
      : score >= 4
        ? ['Nice run!', 'You’ve got solid flag instincts. Play again and beat your score.']
        : ['The journey begins!', 'Every explorer starts somewhere. Take another trip around the world.'];
  elements.resultTitle.textContent = result[0];
  elements.resultMessage.textContent = result[1];
  elements.restart.focus();
}

elements.next.addEventListener('click', nextRound);
elements.restart.addEventListener('click', startGame);
document.addEventListener('keydown', (event) => {
  if (!elements.game.hidden && !locked && ['1','2','3','4'].includes(event.key)) {
    elements.answers.children[Number(event.key) - 1]?.click();
  } else if (!elements.game.hidden && locked && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    nextRound();
  }
});

startGame();
