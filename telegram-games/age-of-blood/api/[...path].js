// ============================================================
//  Vercel serverless: catch-all для всех запросов /api/*
//  Прокидывает запрос в Express-приложение из backend/server.js.
// ============================================================
// Гарантируем serverless-режим backend'а (без app.listen, без setInterval,
// game-data.json в /tmp) даже если переменная не проставлена окружением.
process.env.VERCEL = process.env.VERCEL || '1';

const app = require('../backend/server.js');

module.exports = (req, res) => {
  // Роуты Express зарегистрированы с префиксом /api/... —
  // убеждаемся, что префикс присутствует в req.url перед передачей.
  if (!req.url.startsWith('/api')) {
    req.url = '/api' + (req.url.startsWith('/') ? req.url : '/' + req.url);
  }
  return app(req, res);
};
