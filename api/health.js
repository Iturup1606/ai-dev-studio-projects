// Явный маршрут GET /api/health (и rewrite GET /health → сюда).
module.exports = require('./_bridge.js')('/api/health');
