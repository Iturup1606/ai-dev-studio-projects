// Согласованность боевых баз героев (1.9.0).
//
// Игроки заметили: легендарный ТАНК Sanguine Bulwark на 12 уровне имел 3.6К HP,
// а легендарный АССАСИН — 5.0К. Причина оказалась в данных: движок считает HP от
// `base.sta` (heroMaxHp = sta*40 + 600), а таблица дизайна лежит в `stats.sta`.
// У двух героев эти таблицы разошлись в разы: у Sanguine Bulwark была САМАЯ
// высокая проектная выносливость среди легендарных танков (stats.sta 330) и
// САМАЯ низкая боевая (base.sta 24).
//
// Тесты ниже ловят именно этот класс ошибки: расхождение base ↔ stats внутри
// редкости и нарушение ролевого порядка «танк держит больше ассасина».
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const CONFIG = JSON.parse(fs.readFileSync(
  path.join(__dirname, '..', '..', 'shared', 'heroes-config.json'), 'utf8',
));
const HEROES = CONFIG.heroes;

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Боевая выносливость героя: то, из чего движок считает HP. */
function staAtLevel(hero, level = 12, stars = 1) {
  const tierMult = 1 + Math.max(0, (hero.tier || 2) - 2) * 0.10;
  const mult = (1 + (level - 1) * 0.06) * (1 + (stars - 1) * 0.12) * tierMult;
  return Math.round(hero.base.sta * mult);
}

function hpAtLevel(hero, level = 12) {
  return Math.round((staAtLevel(hero, level) * 40 + 600) * 1.05);
}

const role = (hero) => String(hero.combatRole || '').toLowerCase();

describe('база героев согласована с таблицей дизайна', () => {
  it('у каждого героя есть base и stats с выносливостью', () => {
    for (const hero of HEROES) {
      assert.ok(hero.base?.sta > 0, `${hero.name}: нет base.sta`);
      assert.ok(hero.stats?.sta > 0, `${hero.name}: нет stats.sta`);
    }
  });

  it('внутри редкости отношение stats.sta / base.sta не пляшет', () => {
    const byRarity = new Map();
    for (const hero of HEROES) {
      const ratio = hero.stats.sta / hero.base.sta;
      byRarity.set(hero.rarity, [...(byRarity.get(hero.rarity) || []), { hero, ratio }]);
    }
    for (const [rarity, rows] of byRarity) {
      const mid = median(rows.map((r) => r.ratio));
      for (const { hero, ratio } of rows) {
        assert.ok(
          ratio <= mid * 1.4 && ratio >= mid * 0.6,
          `${hero.name} (${rarity}): base.sta=${hero.base.sta} против stats.sta=${hero.stats.sta} — `
          + `отношение ${ratio.toFixed(1)} при медиане редкости ${mid.toFixed(1)}. `
          + `Ожидается ≈${Math.round(hero.stats.sta / mid)}.`,
        );
      }
    }
  });
});

describe('ролевой порядок по здоровью', () => {
  const hpOf = (rarity, wanted) => HEROES
    .filter((h) => h.rarity === rarity && role(h) === wanted)
    .map((h) => ({ name: h.name, hp: hpAtLevel(h) }));

  it('легендарный танк держит больше любого легендарного ассасина', () => {
    const tanks = hpOf('legendary', 'tank');
    const assassins = hpOf('legendary', 'assassin');
    assert.ok(tanks.length && assassins.length);
    const weakestTank = tanks.reduce((a, b) => (a.hp <= b.hp ? a : b));
    const toughestAssassin = assassins.reduce((a, b) => (a.hp >= b.hp ? a : b));
    assert.ok(
      weakestTank.hp > toughestAssassin.hp,
      `${weakestTank.name} (танк, ${weakestTank.hp} HP) не должен быть слабее `
      + `${toughestAssassin.name} (ассасин, ${toughestAssassin.hp} HP)`,
    );
  });

  it('в среднем танки самые живучие, лучники самые хрупкие', () => {
    const avg = (wanted) => {
      const rows = HEROES.filter((h) => role(h) === wanted).map((h) => hpAtLevel(h));
      return rows.reduce((s, v) => s + v, 0) / rows.length;
    };
    const tank = avg('tank');
    for (const other of ['mage', 'cavalry', 'assassin', 'archer', 'support']) {
      assert.ok(tank > avg(other), `танки должны быть живучее роли ${other}`);
    }
    assert.ok(avg('archer') < avg('assassin'), 'лучники — самые хрупкие');
  });
});

// Карточка героя в каталоге (1.9.39).
//
// Второй слой жалобы «легендарки слабее эпиков»: в каталоге combatProfile.atk
// был просто скопирован из stats.str. Для мага и танка это давало заниженную
// атаку — легендарный хрономант показывал 575 против 936 у эпического ассасина.
// У СВОИХ героев сервер (mapHeroForPublic) считает атаку по роли, поэтому
// карточка «до покупки» и карточка «после» противоречили друг другу.
describe('карточка каталога считает бой так же, как сервер', () => {
  const roleOf = (h) => String(h.combatRole || h.role || '').toLowerCase();

  /** Ровно формула mapHeroForPublic. */
  function expectedAtk(hero) {
    const s = hero.stats || {};
    const r = roleOf(hero);
    const mage = r === 'mage' || r === 'support' || (s.int || 0) > (s.str || 0) * 1.05;
    return Math.round(mage
      ? (s.int || 0) * 1.8 + (s.str || 0) * 1.1
      : (s.str || 0) * 1.8 + (s.int || 0) * 1.1);
  }

  it('атака в каталоге зависит от роли, а не равна одной лишь силе', () => {
    for (const hero of HEROES) {
      if (!hero.combatProfile) continue;
      assert.equal(
        hero.combatProfile.atk, expectedAtk(hero),
        `${hero.name}: каталог показывает ATK ${hero.combatProfile.atk}, а сервер посчитает ${expectedAtk(hero)}`,
      );
    }
  });

  it('защита и скорость в каталоге тоже по серверной формуле', () => {
    for (const hero of HEROES) {
      const cp = hero.combatProfile;
      if (!cp) continue;
      const s = hero.stats || {};
      // 2.0.21: защита = стойкость один к одному. Точность из формулы убрана —
      // из-за смеси вещь с «+1065 защиты» поднимала клетку лишь на 426.
      assert.equal(cp.def, Math.round(s.sta || 0), `${hero.name}: DEF`);
      assert.equal(cp.spd, s.agi || 0, `${hero.name}: SPD`);
      assert.equal(cp.int, Math.round(s.int || 0), `${hero.name}: INT`);
    }
  });

  it('внутри каждой редкости самая слабая атака выше, чем у той же роли рангом ниже', () => {
    // Ролевой разброс никуда не денется (танк бьёт слабее ассасина — это норма
    // жанра), но ОДНА И ТА ЖЕ роль обязана расти с редкостью.
    //
    // 1.9.56: лестница заканчивается на легендарке. Мифик по характеристикам ей
    // РАВЕН намеренно — его редкость живёт в уроне навыков, это отдельное
    // правило и отдельные тесты в hero-rarity-order. Причина смены правила: с
    // превосходством в характеристиках отряд мификов выигрывал арену почти
    // всегда, и выровнять это было нечем — при истечении раундов побеждает тот,
    // у кого выше процент здоровья, поэтому срез урона на них не действовал.
    const RARITIES = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
    const roles = new Set(HEROES.map(roleOf).filter(Boolean));
    for (const role of roles) {
      let prevMax = 0;
      let prevRarity = '';
      for (const rarity of RARITIES) {
        const atks = HEROES
          .filter((h) => h.rarity === rarity && roleOf(h) === role && h.combatProfile)
          .map((h) => h.combatProfile.atk);
        if (!atks.length) continue;
        if (prevMax) {
          assert.ok(
            Math.min(...atks) > prevMax,
            `роль «${role}»: слабейший ${rarity} бьёт на ${Math.min(...atks)}, `
            + `а сильнейший ${prevRarity} — на ${prevMax}`,
          );
        }
        prevMax = Math.max(...atks);
        prevRarity = rarity;
      }
    }
  });
});
