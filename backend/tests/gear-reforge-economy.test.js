// Экономика перековки (1.9.71): валюта, её источники и закрытая третья карта.
//
// Постановка владельца: руны берутся со второй карты, с разбора снаряжения и в
// лавке мирового босса; третья карта закрыта до отдельного решения. Тесты
// держат именно эти договорённости — цифры баланса могут двигаться, а вот
// «руна падает не с той карты» или «закрытая карта пускает в бой» — поломка.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const r = require('../gear-reforge');
const { MATERIAL_KEYS, MATERIALS } = require('../craft-config');
const { WORLD_IDS, isWorldUnlocked, isWorldClosed } = require('../token-events');
const { validateMapSelection } = require('../battle-context');
const wbShop = require('../world-boss-shop');

describe('руна перековки как материал', () => {
  it('заведена в каталоге и в списке ключей инвентаря', () => {
    assert.ok(MATERIAL_KEYS.includes(r.REFORGE_MATERIAL), 'материал должен быть в MATERIAL_KEYS');
    assert.ok(MATERIALS[r.REFORGE_MATERIAL], 'материал должен быть в каталоге');
  });

  it('переживает смену сезона — снаряжение переносится вместе с ней', () => {
    assert.equal(MATERIALS[r.REFORGE_MATERIAL].seasonPersistent, true);
  });

  it('не попадает в случайные дропы сундуков', () => {
    const { MATERIALS_BY_RARITY } = require('../craft-config');
    for (const pool of Object.values(MATERIALS_BY_RARITY)) {
      assert.ok(!pool.includes(r.REFORGE_MATERIAL), 'руна выдаётся только своими источниками');
    }
  });
});

describe('цена перековки', () => {
  it('замки дорожают ступенями 20 → 50 → 100', () => {
    assert.equal(r.reforgeCost(0), 20);
    assert.equal(r.reforgeCost(1), 50);
    assert.equal(r.reforgeCost(2), 100);
  });

  it('больше двух замков не бывает — цена не растёт дальше', () => {
    assert.equal(r.reforgeCost(3), 100);
    assert.equal(r.reforgeCost(99), 100);
  });

  it('мусорный ввод падает на базовую цену, а не на NaN', () => {
    assert.equal(r.reforgeCost(undefined), 20);
    assert.equal(r.reforgeCost('две'), 20);
    assert.equal(r.reforgeCost(-5), 20);
  });

  it('перековываются только эпик и выше', () => {
    assert.equal(r.canReforgeRarity('common'), false);
    assert.equal(r.canReforgeRarity('rare'), false);
    assert.equal(r.canReforgeRarity('epic'), true);
    assert.equal(r.canReforgeRarity('legendary'), true);
  });
});

describe('источник — вторая карта', () => {
  it('руны падают только со второй карты', () => {
    assert.equal(r.mapReforgeRunes(0, 9), 0, 'первая карта рун не даёт');
    assert.equal(r.mapReforgeRunes(2, 9), 0, 'третья карта рун не даёт');
    assert.ok(r.mapReforgeRunes(1, 9) > 0, 'вторая карта платит за ходку');
  });

  it('платит завершение ходки, а не каждый бой (решение владельца)', () => {
    for (let stage = 0; stage <= 8; stage += 1) {
      assert.equal(r.mapReforgeRunes(1, stage), 0, `этап ${stage + 1} рун давать не должен`);
    }
    assert.equal(r.mapReforgeRunes(1, 9), r.MAP_REFORGE_RUN_RUNES);
  });

  it('одна ходка карты — 100 рун', () => {
    let run = 0;
    for (let stage = 0; stage <= 9; stage += 1) run += r.mapReforgeRunes(1, stage);
    assert.equal(run, 100, 'вся карта целиком даёт ровно сто рун');
  });

  it('ходка — это пять перековок без замков или ровно одна с двумя', () => {
    assert.equal(r.MAP_REFORGE_RUN_RUNES / r.reforgeCost(0), 5);
    assert.equal(r.MAP_REFORGE_RUN_RUNES, r.reforgeCost(2), 'замки остаются осознанным выбором');
  });
});

describe('источник — разбор снаряжения', () => {
  it('дешёвый крафт рун не приносит — иначе его штампуют ради валюты', () => {
    assert.equal(r.salvageRunes('common'), 0);
    assert.equal(r.salvageRunes('uncommon'), 0);
  });

  it('чем выше редкость, тем больше рун', () => {
    assert.ok(r.salvageRunes('epic') > r.salvageRunes('rare'));
    assert.ok(r.salvageRunes('legendary') > r.salvageRunes('epic'));
  });

  it('разбор легендарки не окупает даже одну перековку', () => {
    assert.ok(r.salvageRunes('legendary') < r.reforgeCost(0), 'иначе выгодно ковать ради разбора');
  });

  it('неизвестная редкость — ноль, а не undefined', () => {
    assert.equal(r.salvageRunes('нет такой'), 0);
  });
});

describe('источник — лавка мирового босса', () => {
  it('в витрине есть лот с рунами', () => {
    const lot = wbShop.LOTS.find((l) => l.key === r.REFORGE_MATERIAL);
    assert.ok(lot, 'лот должен быть на витрине');
    assert.equal(lot.kind, 'material');
    assert.ok(lot.limit > 0, 'недельный лимит обязателен — иначе витрина заменяет игру');
  });

  it('недельная закупка соразмерна недельному притоку с карты', () => {
    const lot = wbShop.LOTS.find((l) => l.key === r.REFORGE_MATERIAL);
    const shopWeek = lot.amount * lot.limit;
    const mapWeek = r.MAP_REFORGE_RUN_RUNES * 7;
    assert.ok(shopWeek <= mapWeek, 'лавка не должна перекрывать живую игру');
  });
});

describe('третья карта закрыта', () => {
  const user = { heroes: [{ level: 60 }], mapProgress: { forest: 9, desert: 9, winter: 9 } };

  it('закрыта именно зима', () => {
    assert.equal(isWorldClosed(WORLD_IDS.indexOf('winter')), true);
    assert.equal(isWorldClosed(WORLD_IDS.indexOf('desert')), false);
    assert.equal(isWorldClosed(WORLD_IDS.indexOf('forest')), false);
  });

  it('уровень героя её не открывает', () => {
    assert.equal(isWorldUnlocked(user, WORLD_IDS.indexOf('winter')), false);
    assert.equal(isWorldUnlocked(user, WORLD_IDS.indexOf('desert')), true);
  });

  it('вход в бой отвечает своей причиной, а не требованием уровня', () => {
    const res = validateMapSelection(user, WORLD_IDS.indexOf('winter'), 0);
    assert.equal(res.ok, false);
    assert.equal(res.code, 'MAP_WORLD_CLOSED');
  });

  it('прогресс по зиме сохраняется — карту можно вернуть без потерь', () => {
    assert.equal(user.mapProgress.winter, 9, 'закрытие не трогает прогресс игрока');
  });

  it('вторая карта продолжает пускать', () => {
    const res = validateMapSelection(user, WORLD_IDS.indexOf('desert'), 0);
    assert.equal(res.ok, true);
  });
});

describe('призы этапа карты не врут', () => {
  const { mapStageCrystals, MAP_BOSS_CRYSTALS } = require('../battle-context');

  it('алмазы даёт только босс — этапы 1–9 не дают ничего', () => {
    for (let stage = 0; stage <= 8; stage += 1) {
      assert.equal(mapStageCrystals(stage), 0, `этап ${stage + 1} не должен обещать алмазы`);
    }
    assert.equal(mapStageCrystals(9), MAP_BOSS_CRYSTALS);
  });

  it('карточка этапа не считает алмазы и руны сама', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const ui = fs.readFileSync(
      path.join(__dirname, '..', '..', 'frontend', 'src', 'tabs', 'BattleTab.jsx'),
      'utf8',
    );
    // Старая формула карточки: «5 + worldIdx*3 + selected*2» — именно она
    // обещала алмазы там, где их с 1.9.70 нет.
    assert.ok(!/5 \+ worldIdx\s*\*\s*3/.test(ui), 'клиент снова считает алмазы своей формулой');
    assert.ok(ui.includes('stageRewards'), 'призы этапа должны приходить с сервера');
  });
});
