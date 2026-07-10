/**
 * Критичные API-маршруты для smoke-теста после деплоя (этап 1).
 * Параметры :userId заменяются на тестовый id.
 */

const CRITICAL_API_ROUTES = [
  { method: 'GET', path: '/api/health', expectStatus: [200, 503] },
  { method: 'GET', path: '/api/health/routes', expectStatus: [200] },
  { method: 'POST', path: '/api/init', body: { userId: '__SMOKE_USER__', profile: { first_name: 'Smoke' } }, expectStatus: [200] },
  { method: 'GET', path: '/api/user/__SMOKE_USER__', expectStatus: [200, 404] },
  { method: 'GET', path: '/api/game-config', expectStatus: [200] },
  { method: 'GET', path: '/api/equipment/catalog', expectStatus: [200] },
  { method: 'GET', path: '/api/craft/config', expectStatus: [200] },
  { method: 'GET', path: '/api/leaderboard', expectStatus: [200] },
  { method: 'GET', path: '/api/leaderboard/floors', expectStatus: [200] },
  { method: 'GET', path: '/api/leaderboard/guilds', expectStatus: [200] },
  { method: 'GET', path: '/api/pvp/leaderboard', expectStatus: [200] },
  { method: 'GET', path: '/api/pvp/season/__SMOKE_USER__', expectStatus: [200, 404] },
  { method: 'GET', path: '/api/solana/config', expectStatus: [200] },
  { method: 'GET', path: '/api/solana/health', expectStatus: [200, 503] },
  { method: 'POST', path: '/api/solana/rewards/claim', expectStatus: [400, 401, 403, 409, 502, 503] },
  { method: 'GET', path: '/api/solana/balance/11111111111111111111111111111111', expectStatus: [200, 400, 401, 403, 404] },
  { method: 'GET', path: '/api/tower/status/__SMOKE_USER__', expectStatus: [200, 404] },
  { method: 'GET', path: '/api/wheel/status/__SMOKE_USER__', expectStatus: [200, 404] },
  { method: 'GET', path: '/api/rank/tiers/__SMOKE_USER__', expectStatus: [200, 404] },
  { method: 'GET', path: '/api/backpack/status/__SMOKE_USER__', expectStatus: [200, 404] },
  { method: 'GET', path: '/api/guild/list', expectStatus: [200] },
  { method: 'GET', path: '/api/guild/mine/__SMOKE_USER__', expectStatus: [200, 404] },
  { method: 'GET', path: '/api/alliance/config', expectStatus: [200] },
  { method: 'GET', path: '/api/alliance/forts/__SMOKE_USER__', expectStatus: [200, 404] },
  { method: 'GET', path: '/api/alliance/war/leaderboard', expectStatus: [200] },
  { method: 'POST', path: '/api/preregister', body: { email: 'smoke@example.com', consent: true, language: 'ru', source: 'age-of-blood-landing' }, expectStatus: [200, 400] },
  { method: 'GET', path: '/api/beta/status', expectStatus: [200, 401, 404] },
  { method: 'POST', path: '/api/beta/verify-invite', expectStatus: [400, 401, 404] },
  { method: 'POST', path: '/api/solana/wallet/challenge', expectStatus: [400, 401, 403, 404, 503] },
  { method: 'POST', path: '/api/solana/wallet/verify', expectStatus: [400, 401, 403, 404, 409, 503] },
  { method: 'POST', path: '/api/analytics/event', body: { event: 'smoke_test' }, expectStatus: [200, 403] },
  { method: 'POST', path: '/api/lord/add-xp', body: { userId: '__SMOKE_USER__', amount: 10 }, expectStatus: [200, 403, 404] },
  { method: 'POST', path: '/api/battle/pve-preview', body: { userId: '__SMOKE_USER__', floor: 1 }, expectStatus: [200, 404, 403] },
  { method: 'POST', path: '/api/territory/collect-all', body: { userId: '__SMOKE_USER__' }, expectStatus: [200, 404] },
];

module.exports = { CRITICAL_API_ROUTES };
