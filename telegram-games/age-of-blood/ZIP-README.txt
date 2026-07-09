Age of Blood — полная сборка
============================

Быстрый старт (локально):

  1. cd backend && npm install && cp .env.example .env 2>/dev/null; node server.js
  2. cd frontend && npm install && npm run dev
  3. Открой http://127.0.0.1:5173

Продакшен-сборка уже в frontend/dist (можно отдавать статикой + API на :3001).

В архив НЕ входят:
  - node_modules (установите npm install в backend и frontend)
  - backend/.env и секреты
  - backend/game-data.json (создаётся при первом запуске)
  - .git

Подробнее: DEPLOY.md
