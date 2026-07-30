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
