const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const storage = require('../storage');

let original = null;
let existed = false;

before(() => {
  if (storage.useKv) return;
  existed = fs.existsSync(storage.LOCAL_DATA_FILE);
  if (existed) original = fs.readFileSync(storage.LOCAL_DATA_FILE);
});

after(() => {
  if (storage.useKv) return;
  if (existed) fs.writeFileSync(storage.LOCAL_DATA_FILE, original);
  else {
    try { fs.unlinkSync(storage.LOCAL_DATA_FILE); } catch { /* already clean */ }
  }
});

describe('player profile persistence', () => {
  it('preserves hero levels, exp, roster order and battle team after reload', async () => {
    if (storage.useKv) return;
    const userId = 'guest_persistence_regression';
    const user = {
      id: userId,
      resources: { gold: 900, wood: 600 },
      heroes: [
        { uid: 'hero_a_uid', templateId: 'hero_a', level: 3, exp: 45, statLevels: { str: 2 } },
        { uid: 'hero_b_uid', templateId: 'hero_b', level: 3, exp: 20, statLevels: { sta: 1 } },
      ],
      activeHeroId: 'hero_b_uid',
      battleTeam: ['hero_b_uid', 'hero_a_uid'],
      activeSquad: ['hero_b_uid', 'hero_a_uid', null],
      updatedAt: Date.now(),
      _storageVersion: 0,
    };

    await storage.saveGameData({ users: { [userId]: user } });
    const firstVersion = user._storageVersion;
    const loaded = await storage.loadGameData();
    const restored = loaded.users[userId];

    assert.deepEqual(restored.heroes.map((hero) => [hero.uid, hero.level, hero.exp]), [
      ['hero_a_uid', 3, 45],
      ['hero_b_uid', 3, 20],
    ]);
    assert.equal(restored.activeHeroId, 'hero_b_uid');
    assert.deepEqual(restored.battleTeam, ['hero_b_uid', 'hero_a_uid']);
    assert.deepEqual(restored.activeSquad, ['hero_b_uid', 'hero_a_uid', null]);
    assert.ok(firstVersion > 0);

    restored.heroes[0].level = 4;
    await storage.saveGameData({ users: { [userId]: restored } });
    const reloaded = (await storage.loadGameData()).users[userId];
    assert.equal(reloaded.heroes[0].level, 4);
    assert.ok(reloaded._storageVersion > firstVersion);
  });
});
