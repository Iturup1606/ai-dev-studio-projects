// Привилегии Elite-пропуска (1.9.47, решение владельца).
//
// Что даёт Elite сверх обычного пропуска:
//   подземелье и башня — восстановление боёв на 50% быстрее;
//   арена — 15 боёв в день вместо 10;
//   карты — вторая попытка на каждый этап, на всех трёх картах.
//
// Тесты держат ровно это и, главное, следят чтобы ОБЫЧНЫЙ игрок ничего не
// получил задаром: привилегия, которая случайно достаётся всем, обесценивает
// покупку и замечается не сразу.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const energy = require('../battle-energy');
const bc = require('../battle-context');
const { currentSeasonInfo } = require('../pvp-season');

const SEASON = currentSeasonInfo().seasonId;
const elite = () => ({ battlePass: { [SEASON]: { elite: true } } });
const premium = () => ({ battlePass: { [SEASON]: { premium: true } } });
const plain = () => ({});

describe('Elite: восстановление боёв вдвое быстрее', () => {
  it('подземелье — 10 минут обычно, 5 у Elite', () => {
    assert.equal(energy.dungeonEnergy.regenFor(plain()), 10 * 60 * 1000);
    assert.equal(energy.dungeonEnergy.regenFor(elite()), 5 * 60 * 1000);
  });

  it('башня — 5 минут обычно, 2.5 у Elite', () => {
    assert.equal(energy.towerEnergy.regenFor(plain()), 5 * 60 * 1000);
    assert.equal(energy.towerEnergy.regenFor(elite()), 2.5 * 60 * 1000);
  });

  it('обычный пропуск ускорения НЕ даёт — это привилегия только Elite', () => {
    assert.equal(energy.dungeonEnergy.regenFor(premium()), energy.dungeonEnergy.regenFor(plain()));
  });

  it('множитель ровно 50%', () => {
    assert.equal(energy.ELITE_REGEN_MULT, 0.5);
  });

  it('бои действительно копятся вдвое быстрее', () => {
    // 20 минут простоя: обычному это +2 боя, владельцу Elite +4.
    const ago = Date.now() - 20 * 60 * 1000;
    const p = { ...plain(), dungeonEnergy: 0, dungeonEnergyUpdatedAt: ago };
    const e = { ...elite(), dungeonEnergy: 0, dungeonEnergyUpdatedAt: ago };
    assert.equal(energy.dungeonEnergy.get(p), 2);
    assert.equal(energy.dungeonEnergy.get(e), 4);
  });
});

describe('Elite: 15 боёв арены в день', () => {
  it('кап 10 обычно, 15 у Elite', () => {
    assert.equal(energy.ELITE_PVP_MAX, 15);
    assert.equal(energy.pvpEnergy.publicState(plain()).max, 10);
    assert.equal(energy.pvpEnergy.publicState(elite()).max, 15);
  });

  it('на экране показывается ПЕРСОНАЛЬНЫЙ кап', () => {
    // Иначе владелец Elite видел бы «10/10» при фактических 15, и лишние бои
    // читались бы как ошибка.
    const e = elite();
    const st = energy.pvpEnergy.publicState(e);
    assert.equal(st.current, 15, 'новый день выдаёт полный запас Elite');
    assert.equal(st.max, 15);
  });

  it('обычный пропуск даёт прежние 10', () => {
    assert.equal(energy.pvpEnergy.publicState(premium()).max, 10);
  });
});

describe('Elite: вторая попытка на этап карты', () => {
  it('обычному один заход, Elite — два', () => {
    assert.equal(bc.MAP_ATTEMPTS_DEFAULT, 1);
    assert.equal(bc.MAP_ATTEMPTS_ELITE, 2);
    assert.equal(bc.mapStageAttemptsAllowed(plain()), 1);
    assert.equal(bc.mapStageAttemptsAllowed(elite()), 2);
  });

  it('работает на всех трёх картах, а не только на первой', () => {
    for (const world of [0, 1, 2]) {
      const e = elite();
      bc.markMapStageCompletedToday(e, world, 3);
      assert.equal(bc.mapStageAttemptsUsed(e, world, 3), 1, `карта ${world}: первая попытка`);
      bc.markMapStageCompletedToday(e, world, 3);
      assert.equal(bc.mapStageAttemptsUsed(e, world, 3), 2, `карта ${world}: вторая попытка`);
      bc.markMapStageCompletedToday(e, world, 3);
      assert.equal(bc.mapStageAttemptsUsed(e, world, 3), 2, `карта ${world}: третьей быть не должно`);
    }
  });

  it('обычный игрок второй попытки не получает', () => {
    const p = plain();
    bc.markMapStageCompletedToday(p, 0, 0);
    bc.markMapStageCompletedToday(p, 0, 0);
    assert.equal(bc.mapStageAttemptsUsed(p, 0, 0), 1);
  });

  it('попытки считаются отдельно по каждому этапу', () => {
    const e = elite();
    bc.markMapStageCompletedToday(e, 0, 0);
    bc.markMapStageCompletedToday(e, 0, 0);
    assert.equal(bc.mapStageAttemptsUsed(e, 0, 1), 0, 'соседний этап не тронут');
  });

  it('старый профиль (уникальные ключи) читается как одна попытка', () => {
    // Совместимость: до 1.9.47 в completed лежали только уникальные ключи.
    const e = elite();
    e.mapDailyAttempts = { dayKey: new Date().toISOString().slice(0, 10), completed: ['0:0'] };
    assert.equal(bc.mapStageAttemptsUsed(e, 0, 0), 1, 'у него осталась вторая попытка');
  });
});
