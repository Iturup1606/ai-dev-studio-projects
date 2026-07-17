const { describe, it } = require('node:test');
const assert = require('node:assert');
const { TITLES, isTitleUnlocked, unlockedTitles, equipTitle, currentTitle } = require('../titles');

const mkUser = (over = {}) => ({ lordLevel: 1, pveTier: 0, towerFloor: 0, wins: 0, ...over });
const titleById = (id) => TITLES.find((t) => t.id === id);

describe('titles — unlock conditions', () => {
  it('novice is always unlocked', () => {
    assert.equal(isTitleUnlocked(mkUser(), titleById('novice')), true);
  });

  it('level titles unlock at their lord level', () => {
    assert.equal(isTitleUnlocked(mkUser({ lordLevel: 4 }), titleById('warrior')), false);
    assert.equal(isTitleUnlocked(mkUser({ lordLevel: 5 }), titleById('warrior')), true);
    assert.equal(isTitleUnlocked(mkUser({ lordLevel: 15 }), titleById('bloodlord')), true);
    assert.equal(isTitleUnlocked(mkUser({ lordLevel: 30 }), titleById('darkbringer')), true);
  });

  it('abyss_warrior unlocks by floors OR wins (either path)', () => {
    assert.equal(isTitleUnlocked(mkUser({ pveTier: 20 }), titleById('abyss_warrior')), true);
    assert.equal(isTitleUnlocked(mkUser({ wins: 50 }), titleById('abyss_warrior')), true);
    assert.equal(isTitleUnlocked(mkUser({ pveTier: 19, wins: 49 }), titleById('abyss_warrior')), false);
  });

  it('executioner unlocks at tower floor 15', () => {
    assert.equal(isTitleUnlocked(mkUser({ towerFloor: 14 }), titleById('executioner')), false);
    assert.equal(isTitleUnlocked(mkUser({ towerFloor: 15 }), titleById('executioner')), true);
  });

  it('legend needs 3 fully-completed achievements', () => {
    assert.equal(isTitleUnlocked(mkUser(), titleById('legend')), false);
    // wins 200 + heroes 30 + lordLevel 30 = 3 maxed achievements
    const u = mkUser({ wins: 200, lordLevel: 30, heroes: Array(30).fill({}) });
    assert.equal(isTitleUnlocked(u, titleById('legend')), true);
  });

  it('unlockedTitles lists exactly the unlocked ids', () => {
    const list = unlockedTitles(mkUser({ lordLevel: 15 }));
    assert.ok(list.includes('novice') && list.includes('warrior') && list.includes('bloodlord'));
    assert.ok(!list.includes('darkbringer'), 'level-30 title stays locked at 15');
  });
});

describe('titles — select / save / cannot equip locked', () => {
  it('equips an unlocked title and stores it on the user', () => {
    const u = mkUser({ lordLevel: 5 });
    const r = equipTitle(u, 'warrior');
    assert.equal(r.ok, true);
    assert.equal(u.equippedTitle, 'warrior');
  });

  it('a locked title cannot be equipped', () => {
    const u = mkUser({ lordLevel: 1 });
    const r = equipTitle(u, 'darkbringer');
    assert.equal(r.ok, false);
    assert.equal(r.code, 'LOCKED');
    assert.notEqual(u.equippedTitle, 'darkbringer', 'locked title never stored');
  });

  it('an unknown title id is rejected', () => {
    const r = equipTitle(mkUser(), 'emperor_of_nothing');
    assert.equal(r.ok, false);
    assert.equal(r.code, 'BAD_TITLE');
  });

  it('equipped title survives a KV serialize round-trip', () => {
    const u = mkUser({ lordLevel: 15 });
    equipTitle(u, 'bloodlord');
    const reloaded = JSON.parse(JSON.stringify(u));
    assert.equal(currentTitle(reloaded), 'bloodlord', 'title shown after reload');
  });
});

describe('titles — display fallback', () => {
  it('currentTitle falls back to novice when the stored title is invalid', () => {
    assert.equal(currentTitle(mkUser({ equippedTitle: 'garbage' })), 'novice');
    assert.equal(currentTitle(mkUser({ equippedTitle: undefined })), 'novice');
  });

  it('currentTitle falls back to novice if the stored title is no longer unlocked', () => {
    // A title stored while unlocked, but the account no longer meets it (e.g. reset).
    const u = mkUser({ lordLevel: 1, equippedTitle: 'darkbringer' });
    assert.equal(currentTitle(u), 'novice', 'never displays a locked title');
  });
});
