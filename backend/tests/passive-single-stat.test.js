const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { heroes } = require('../../shared/heroes-config.json');

// Решение владельца (2026-09-12): пассивка даёт герою ОДНУ характеристику, а
// через командира отряд получает ДРУГУЮ (behavior.leaderStat). Две
// характеристики себе сразу («и атака, и защита») — то, от чего уходили.
const SELF = ['passiveAtk', 'passiveDef', 'passiveHp', 'passiveSpd', 'passiveCrit'];
const TEAM = ['passiveAtk', 'passiveDef', 'passiveHp', 'passiveCrit'];

describe('пассивки героев: одна своя характеристика + другая отряду', () => {
  for (const h of heroes) {
    it(h.heroId, () => {
      const p = h.skills.find((s) => s.passive);
      assert.ok(p, 'у героя есть пассивка');
      const b = p.behavior || {};
      const own = SELF.filter((k) => Number(b[k]) > 0);
      assert.equal(own.length, 1, `своих характеристик: ${own.join(', ')}`);
      assert.ok(TEAM.includes(b.leaderStat), `leaderStat: ${b.leaderStat}`);
      assert.notEqual(b.leaderStat, own[0], 'отряду — другая характеристика');
    });
  }
});
