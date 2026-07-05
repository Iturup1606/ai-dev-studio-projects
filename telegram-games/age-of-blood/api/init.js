// Явный маршрут POST /api/init — дублирует catch-all для cold-start надёжности.
module.exports = require('./_bridge.js')('/api/init');
