const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { isValidGuestUserId } = require('../guest-auth');
const { validateMapSelection, markMapStageCompletedToday, resolveBattleContextFromSession } = require('../battle-context');
const { authenticatedUserId } = require('../solana-routes');
const { distributedClaimKey } = require('../anti-cheat/distributed-claim');
const { recordTokenEvent, verifyRewardEvent, commitRewardEvent } = require('../token-events');
const { persistMiddleware, enqueueSave } = require('../request-persist');

describe('security regressions', () => {
  it('accepts only namespaced guest ids', () => {
    assert.equal(isValidGuestUserId('guest_01234567'), true);
    assert.equal(isValidGuestUserId('123456789'), false);
    assert.equal(isValidGuestUserId('guest_short'), false);
    assert.equal(isValidGuestUserId('admin_01234567'), false);
  });

  it('Solana identity comes only from authenticated middleware', () => {
    assert.equal(authenticatedUserId({ body: { userId: 'victim' }, query: { userId: 'victim' } }), '');
    assert.equal(authenticatedUserId({ authenticatedUserId: 'verified', body: { userId: 'victim' } }), 'verified');
  });

  it('registers protected Solana routes after auth middleware', () => {
    const source = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');
    assert.ok(source.indexOf('app.use(authMiddleware)') < source.indexOf('registerSolanaRoutesSafe(app'));
  });

  it('does not gate equipment crafting by hero level on server or client', () => {
    const server = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');
    const craftRoute = server.slice(
      server.indexOf("app.post('/api/equipment/craft'"),
      server.indexOf("app.post('/api/equipment/equip'"),
    );
    assert.doesNotMatch(craftRoute, /maxHeroLevel|recipe\.reqLevel/);

    const client = fs.readFileSync(path.join(__dirname, '../../frontend/src/App.jsx'), 'utf8');
    const forgeUi = client.slice(client.indexOf('function ForgeTab('), client.indexOf('function BackpackTab('));
    assert.doesNotMatch(forgeUi, /maxHeroLevel|levelLocked|Нужен герой/);
  });

  it('rejects map reward parameter exploit and locked stages', () => {
    const user = { mapProgress: { forest: 2, desert: -1, winter: -1 } };
    assert.equal(validateMapSelection(user, -1_000_000, 10_000_000).ok, false);
    assert.equal(validateMapSelection(user, 0, 3).code, 'MAP_STAGE_LOCKED');
    assert.deepEqual(validateMapSelection(user, 0, 2).value, {
      type: 'map', worldIdx: 0, stageIdx: 2, isBoss: false, difficulty: 3,
    });
  });

  it('blocks a completed map stage until the next UTC day', () => {
    const user = { mapProgress: { forest: 2, desert: -1, winter: -1 } };
    markMapStageCompletedToday(user, 0, 1);
    assert.equal(validateMapSelection(user, 0, 1).code, 'MAP_STAGE_DAILY_COMPLETED');
    user.mapDailyAttempts.dayKey = '2026-07-11';
    assert.equal(validateMapSelection(user, 0, 1).ok, true);
  });

  it('uses session map context and rejects request mismatch', () => {
    const session = { type: 'map', worldIdx: 1, stageIdx: 4, difficulty: 15 };
    assert.equal(resolveBattleContextFromSession(session, { worldIdx: 1, stageIdx: 4 }).ok, true);
    assert.equal(resolveBattleContextFromSession(session, { worldIdx: 2, stageIdx: 4 }).code, 'BATTLE_MAP_MISMATCH');
  });

  it('validates reward event without consuming before payout commit', () => {
    const user = { id: 'guest_reward_test', solana: {} };
    recordTokenEvent(user, 'pvp_win', 'battle_1');
    assert.equal(verifyRewardEvent(user, 'pvp_win_bonus', { battleId: 'battle_1' }).ok, true);
    assert.equal(user.solana.tokenEvents['pvp_win:battle_1'].used, undefined);
    assert.equal(commitRewardEvent(user, 'pvp_win_bonus', { battleId: 'battle_1' }).ok, true);
    assert.equal(user.solana.tokenEvents['pvp_win:battle_1'].used, true);
  });

  // Регрессия 1.4.9: клиентский floor из body перекрывал серверный контекст —
  // клейм наград за непройденные этажи башни.
  it('rejects tower milestone claim for a floor above towerFloor', () => {
    const user = { id: 'guest_tower_test', towerFloor: 20, solana: {} };
    assert.equal(verifyRewardEvent(user, 'tower_floor_milestone', { floor: 100 }).ok, false);
    assert.equal(verifyRewardEvent(user, 'tower_floor_milestone', { floor: 30 }).ok, false);
    const ok = verifyRewardEvent(user, 'tower_floor_milestone', { floor: 20 });
    assert.equal(ok.ok, true);
    assert.equal(ok.floor, 20);
    // Без towerFloor вообще — тоже отказ.
    const fresh = { id: 'guest_tower_zero', solana: {} };
    assert.equal(verifyRewardEvent(fresh, 'tower_floor_milestone', { floor: 10 }).ok, false);
  });

  it('builds bounded Redis claim keys', () => {
    const key = distributedClaimKey('token/reward', 'user with spaces', 'claim?unsafe');
    assert.match(key, /^aob:claim:[a-zA-Z0-9:_-]+$/);
    assert.ok(key.length < 600);
  });

  it('returns 503 instead of success when persistence fails', async () => {
    let statusCode = 200;
    let payload;
    let resolveResponse;
    const responseDone = new Promise((resolve) => { resolveResponse = resolve; });
    const req = { path: '/api/action', url: '/api/action' };
    const res = {
      headersSent: false,
      status(code) { statusCode = code; return this; },
      json(body) { payload = body; resolveResponse(); return this; },
    };
    persistMiddleware(req, res, () => {
      enqueueSave(Promise.reject(new Error('storage down')));
      res.json({ ok: true });
    });
    await responseDone;
    assert.equal(statusCode, 503);
    assert.equal(payload.code, 'PERSISTENCE_FAILED');
  });
});
