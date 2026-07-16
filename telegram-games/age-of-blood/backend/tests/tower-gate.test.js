const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const BATTLE = fs.readFileSync(path.join(__dirname, '..', 'routes', 'battle.js'), 'utf8');
const GUARD = fs.readFileSync(path.join(__dirname, '..', 'anti-cheat', 'client-guard.js'), 'utf8');

/**
 * The Tower gate is a closure inside registerBattleRoutes, so these assert the
 * source wiring — the same style as the VIP/shop-balance guards. The rule under
 * test: unlock at Lord level 2, enforced against the server profile, never a
 * client-sent level.
 */
describe('tower level gate', () => {
  it('unlock threshold is Lord level 2', () => {
    assert.match(BATTLE, /const TOWER_MIN_LORD_LEVEL = 2;/);
  });

  it('the lock reads user.lordLevel, not a request body field', () => {
    assert.match(
      BATTLE,
      /towerLocked = \(user\) => \(user\.lordLevel \|\| 1\) < TOWER_MIN_LORD_LEVEL/,
      'gate must derive from the stored profile'
    );
  });

  it('client cannot spoof the level — lordLevel/level are forbidden in the body', () => {
    // client-guard strips these before any handler runs.
    assert.match(GUARD, /'level'/, 'level must be a forbidden body field');
  });

  it('tower/fight checks the gate before consuming a battle session', () => {
    const fight = BATTLE.slice(BATTLE.indexOf("app.post('/api/tower/fight'"));
    const gateAt = fight.indexOf('towerLocked(user)');
    const sessionAt = fight.indexOf('consumePveBattleSession');
    assert.ok(gateAt > -1 && sessionAt > -1, 'both must be present');
    assert.ok(gateAt < sessionAt, 'the 403 gate must come before session work');
  });

  it('tower/fight returns the locked payload for a low-level lord', () => {
    assert.match(BATTLE, /if \(towerLocked\(user\)\) return res\.status\(403\)\.json\(towerLockPayload\);/);
    assert.match(BATTLE, /code: 'TOWER_LOCKED_LORD_LEVEL'/);
  });

  it('pve-preview for the tower is gated too, so no battleId is issued below L2', () => {
    const preview = BATTLE.slice(BATTLE.indexOf("mode === 'tower'"));
    assert.match(preview.slice(0, 200), /if \(towerLocked\(user\)\) return res\.status\(403\)/);
  });

  it('tower/status reports unlocked + minLordLevel so the client can explain it', () => {
    const status = BATTLE.slice(BATTLE.indexOf("app.get('/api/tower/status"), BATTLE.indexOf("app.get('/api/tower/status") + 600);
    assert.match(status, /unlocked: !towerLocked\(user\)/);
    assert.match(status, /minLordLevel: TOWER_MIN_LORD_LEVEL/);
  });

  it('the gate lives on all three tower entry points', () => {
    const hits = (BATTLE.match(/towerLocked\(user\)/g) || []).length;
    assert.ok(hits >= 3, `expected status + preview + fight, found ${hits}`);
  });
});
