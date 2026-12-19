const COUNTRIES = require('../countries');
const CAPITALS = require('../capitals');

module.exports = (_request, response) => response.json(
  COUNTRIES.map(([code, name]) => [code, name, CAPITALS[code]])
);
