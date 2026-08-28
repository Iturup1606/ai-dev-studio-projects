// Детерминированные сердца порогов мирового босса (28.08, жалобы
// «3 сердца за 3 дня»): +1 boss_heart на 50% и +1 на 100% нормы урона.
// boss_heart идёт явным полем hearts, НЕ через пул материалов — по дизайну
// он не входит в пулы (единственный источник пула — бой мирового босса).
const test = require('node:test');
const assert = require('node:assert/strict');
const wb = require('../world-boss');

test('пороги 50% и 100% несут по одному сердцу, остальные — без сердец', () => {
  const byPct = Object.fromEntries(wb.MILESTONES.map((m) => [m.pct, m.hearts || 0]));
  assert.deepEqual(byPct, { 10: 0, 25: 0, 50: 1, 75: 0, 100: 1 });
});

test('публичные пороги отдают hearts для отображения в UI', () => {
  const world = {
    current: {
      date: wb.utcDateKey(), bossId: wb.WORLD_BOSSES[0].id, maxHp: 1000, hp: 500,
      damage: { u1: 600 }, best: {}, attacks: {}, claimed: {}, rankClaimed: {},
      closed: false, ranking: null,
    },
    previous: null,
    championId: null,
  };
  const pub = wb.publicWorldBoss(world, 'u1', Date.now(), { teamPower: 1000 });
  const hearts = Object.fromEntries(pub.milestones.map((m) => [m.pct, m.hearts]));
  assert.equal(hearts[50], 1, 'порог 50% показывает сердце');
  assert.equal(hearts[100], 1, 'порог 100% показывает сердце');
  assert.equal(hearts[10], 0, 'порог 10% без сердца');
});

test('доступные к получению пороги считаются по норме и журналу (сердца не меняют механику)', () => {
  const state = {
    damage: { u1: 60 },
    claimed: { u1: [10] },
  };
  const norm = 100;
  const pending = wb.pendingMilestones(state, 'u1', norm).map((m) => m.pct);
  assert.deepEqual(pending, [25, 50], 'пройденные и незабранные пороги на месте');
  assert.ok(wb.markMilestoneClaimed(state, 'u1', 50));
  assert.deepEqual(wb.pendingMilestones(state, 'u1', norm).map((m) => m.pct), [25], 'забранный порог не выдаётся повторно');
});
