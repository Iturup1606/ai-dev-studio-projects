const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { chooseAction, RAGE_MAX, SKILLS_FROM_ROUND } = require('../combat/actions');

// Аудит 2026-09-12: удар ярости («Прорыв ярости») стоял раньше очереди готовых
// навыков и забирал 20% ходов PvP, в 93% случаев вытесняя готовый навык (в 58% —
// ульту), хотя сам удар вдвое слабее навыка. У героев он теперь — только когда
// готовых навыков нет; у монстров и боссов порядок прежний.
const strike = { slot: 1, name: 'Test Strike', damagePct: 200, cooldown: 2, unlockLevel: 1, level: 5 };
const fighter = (over = {}) => ({
  name: 'F', level: 40, rage: RAGE_MAX, skills: [strike], cds: { 1: 0, 2: 0, 3: 0, 4: 0 }, ...over,
});
const round = Math.max(SKILLS_FROM_ROUND, 5);

describe('удар ярости у героев не вытесняет готовый навык', () => {
  it('готовый навык важнее полной ярости, ярость не сгорает', () => {
    const f = fighter();
    const a = chooseAction(f, { round }, () => 0.5);
    assert.equal(a.skill?.name, 'Test Strike');
    assert.equal(f.rage, RAGE_MAX);
  });

  it('готовых навыков нет — удар ярости, ярость обнуляется', () => {
    const f = fighter({ cds: { 1: 2, 2: 0, 3: 0, 4: 0 } });
    const a = chooseAction(f, { round }, () => 0.5);
    assert.equal(a.type, 'rage_power');
    assert.equal(f.rage, 0);
  });

  it('у монстра порядок прежний: полная ярость — удар ярости', () => {
    const f = fighter({ unitType: 'monster' });
    assert.equal(chooseAction(f, { round }, () => 0.5).type, 'rage_power');
  });
});
