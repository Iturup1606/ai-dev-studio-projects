/**
 * Кап DoT-тиков против мирового босса (аудит §10, docs/BALANCE_AUDIT.md).
 *
 * До фикса тик burn/poison/dot считался от maxHp ЦЕЛИ: против боевой копии
 * мирового босса (30M HP) это 360K/тик — в ~245 раз больше среднего удара
 * героя, рейтинг события решал burn с «огненного» имени навыка.
 * Фикс: против целей с capDotTicks тик ≤ 3 × ожидаемый удар кастера.
 *
 * Проверяем:
 *  1. По боссу (capDotTicks) тик капируется, burn всё ещё вешается.
 *  2. PvP-цель без флага: тик равен прежней формуле (1.2% maxHp) — не тронут.
 *  3. Жирная НЕ-мировая цель (isBoss без capDotTicks — данж/гильд/дейли):
 *     тик НЕ капируется даже при 30M HP.
 *  4. Кап хранится на статусе → работает после смерти кастера.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  simulateBattle,
  expectedHitForDotCap,
  dotTickCapForCaster,
  BOSS_BATTLE_ROUNDS,
} = require('../combat-engine');
const { getHeroBalanceMods } = require('../hero-balance');
const heroesConfig = require('../../shared/heroes-config.json');

// 2.0.19: масштаб берём из боевого модуля, а не зашиваем числом — тесты
// уже разъезжались с сервером, когда шкалу поднимали.
const HERO_STAT_SCALE = require('../combat-scale').HERO_STAT_SCALE;
const RARITY_STAT_BOOST = { legendary: 1.95, mythic: 2.26 };
const TEMPLATES = Object.fromEntries(heroesConfig.heroes.map((h) => [h.heroId, h]));

// Тот же подход к сборке, что в combat-elimination.test.js: формулы
// statsAtLevel/heroMaxHp из server.js, без юзер-полей.
function buildFighter(templateId, { level = 26, stars = 4 } = {}) {
  const t = TEMPLATES[templateId];
  const mult = (1 + (level - 1) * 0.06) * (1 + (stars - 1) * 0.12) * (1 + Math.max(0, (t.tier ?? 2) - 2) * 0.10);
  const boost = RARITY_STAT_BOOST[t.rarity] || 1.5;
  const r = Math.round;
  const stats = {
    str: r(t.base.str * mult * boost) * HERO_STAT_SCALE,
    int: r(t.base.int * mult * boost) * HERO_STAT_SCALE,
    sta: r(t.base.sta * mult) * HERO_STAT_SCALE,
    agi: r(t.base.agi * mult * boost) * HERO_STAT_SCALE,
    acc: r(t.base.acc * mult * boost) * HERO_STAT_SCALE,
  };
  const mods = getHeroBalanceMods(templateId);
  const maxHp = r(r(stats.sta * 40 + 600 * HERO_STAT_SCALE) * mods.hpMult);
  return {
    templateId,
    name: t.name,
    rarity: t.rarity,
    role: t.combatRole,
    element: t.backendElement,
    level,
    stats,
    maxHp,
    hp: maxHp,
    skills: (t.skills || []).map((s) => ({ ...s, level: 1 })),
    statBonuses: {},
    critChanceBonus: 0,
    equipSpecials: {},
    damageMult: mods.damageMult,
    healMult: mods.healMult,
  };
}

// Копия мирового босса (routes/world-boss.js buildWorldBossTeam, морвелла).
function buildWorldBoss({ capDotTicks = true } = {}) {
  return {
    templateId: 'morvella_blood_eclipse', monsterId: 'morvella_blood_eclipse',
    unitType: 'monster', name: 'Morvella', role: 'mage', element: 'blood',
    rarity: 'mythic', level: 1, skills: [],
    stats: { str: 3200, int: 6400, sta: 48000, agi: 4000, acc: 4000 },
    maxHp: 30_000_000, hp: 30_000_000,
    weakTo: 'assassin', isBoss: true,
    capDotTicks,
    statBonuses: {}, critChanceBonus: 0, equipSpecials: {}, damageMult: 1, healMult: 1,
  };
}

// DoT-носитель: у ba_celestial burn на первом навыке (Moonfire) — он
// срабатывает с первых раундов и на 26 уровне. Раньше носителем был ba_ember,
// но с 2026-09-13 его Flame Edge накладывает уязвимость, а не горение.
// Важно: пассивка носителя даёт только HP/DEF и НЕ мутирует str/int/acc —
// поэтому кап, посчитанный по «сырому» прототипу, совпадает с капом в бою.
// Герои с passiveAtk/passiveCrit здесь не подходят: applyPassives поднимает
// статы при входе в бой, и боевой кап честно вырастает вместе с ударом.
const CASTER = 'ba_celestial';
const SEEDS = 60;

function collectTicks(result) {
  return result.log.filter((e) => e.kind === 'dot');
}

describe('boss DoT cap', () => {
  it('по мировому боссу тик капируется 3× ожидаемого удара кастера', () => {
    const proto = buildFighter(CASTER);
    const cap = dotTickCapForCaster(proto);
    // sanity: без капа тик был бы 1.2% × 30M = 360 000
    assert.ok(cap < 50_000, `кап должен быть на порядки ниже 360K, получили ${cap}`);
    let burns = 0;
    let maxTick = 0;
    for (let i = 0; i < SEEDS; i++) {
      const r = simulateBattle([buildFighter(CASTER)], [buildWorldBoss()], null, { maxRounds: BOSS_BATTLE_ROUNDS, seed: 31000 + i });
      const ticks = collectTicks(r);
      burns += ticks.length;
      for (const t of ticks) {
        maxTick = Math.max(maxTick, t.damage);
        assert.ok(t.damage <= cap, `тик ${t.damage} превышает кап ${cap}`);
      }
    }
    assert.ok(burns > 0, 'за 60 боёв burn ни разу не применился — проверь харнесс');
    assert.ok(maxTick > 0 && maxTick <= cap);
  });

  it('PvP-цель без capDotTicks: тик по общим правилам 1.9.68 (стаки + потолок 4.5% maxHp)', () => {
    // Цель — обычный герой (танк): флага нет, per-caster кап (3× удар) не применяется.
    // Базовая линия изменилась с 1.9.68: DoT стакуется (power до 2.5×3), поэтому
    // прежний коридор [0.5, 2.5] × 1.2% maxHp больше не верхняя граница. Новый
    // потолок — агрегатный кап DOT_TICK_CAP_PCT (4.5% maxHp за раунд); именно он,
    // а не наш босс-кап, ограничивает тик по героям.
    const target = buildFighter('ba_warlord');
    let ticks = 0;
    for (let i = 0; i < SEEDS; i++) {
      const r = simulateBattle([buildFighter(CASTER)], [buildFighter('ba_warlord')], null, { seed: 32000 + i });
      for (const t of collectTicks(r)) {
        ticks += 1;
        // Добивающий тик логирует лишь остаток HP цели — в коридор не входит.
        if (t.targetHpLeft === 0) continue;
        // Низ — одиночное наложение минимальной силы: max(6, maxHp × 1.2% × 0.5).
        // Верх — агрегатный потолок 1.9.68: 4.5% maxHp.
        const minNatural = Math.max(6, Math.round(target.maxHp * 0.012 * 0.5));
        const maxNatural = Math.round(target.maxHp * 0.045);
        assert.ok(
          t.damage >= minNatural && t.damage <= maxNatural,
          `тик ${t.damage} вне коридора [${minNatural}, ${maxNatural}] — формула изменилась`,
        );
      }
    }
    assert.ok(ticks > 0, 'за 60 боёв burn ни разу не применился — проверь харнесс');
  });

  it('isBoss БЕЗ capDotTicks (данж/гильд/дейли): тик не капируется даже при 30M HP', () => {
    let ticks = 0;
    for (let i = 0; i < SEEDS; i++) {
      const r = simulateBattle([buildFighter(CASTER)], [buildWorldBoss({ capDotTicks: false })], null, { maxRounds: BOSS_BATTLE_ROUNDS, seed: 33000 + i });
      for (const t of collectTicks(r)) {
        ticks += 1;
        // Некапнутый тик против 30M HP — сотни тысяч (pow ≥ 0.5 → ≥ 180 000).
        assert.ok(t.damage >= 100_000, `тик ${t.damage} подозрительно мал — кап просочился без флага?`);
      }
    }
    assert.ok(ticks > 0, 'за 60 боёв burn ни разу не применился — проверь харнесс');
  });

  it('кап хранится на статусе: тики после смерти кастера остаются капнутыми', () => {
    // Кастомный кастер с ролью tank (босс фокусит его первым и убивает на ~3
    // раунде) и одним burn-навыком; толстый напарник-маг держит бой дальше —
    // тики r4+ идут уже после смерти повесившего burn.
    const pyro = () => ({
      templateId: 'test_pyro', name: 'Test Pyro', role: 'tank', element: 'fire',
      rarity: 'common', level: 10,
      stats: { str: 300, int: 100, sta: 200, agi: 100, acc: 300 },
      maxHp: 200 * 40 + 1800, hp: 200 * 40 + 1800,
      skills: [{ slot: 1, name: 'Hellsplitter', damagePct: 200, cooldown: 2, unlockLevel: 1, level: 10 }],
      statBonuses: {}, critChanceBonus: 0, equipSpecials: {}, damageMult: 1, healMult: 1,
    });
    const fatMage = () => ({
      templateId: 'test_fat_mage', name: 'Fat Mage', role: 'mage', element: 'ice',
      rarity: 'common', level: 10,
      stats: { str: 100, int: 200, sta: 2000, agi: 50, acc: 100 },
      maxHp: 2000 * 40 + 1800, hp: 2000 * 40 + 1800,
      skills: [],
      statBonuses: {}, critChanceBonus: 0, equipSpecials: {}, damageMult: 1, healMult: 1,
    });
    const cap = dotTickCapForCaster(pyro());
    let postDeathTicks = 0;
    for (let i = 0; i < SEEDS; i++) {
      const r = simulateBattle([pyro(), fatMage()], [buildWorldBoss()], null, { maxRounds: BOSS_BATTLE_ROUNDS, seed: 34000 + i });
      const deathEntry = r.log.find((e) => e.targetSide === 'A' && e.target === 'Test Pyro' && e.targetHpLeft === 0);
      if (!deathEntry) continue; // кастер дожил — не этот кейс
      for (const t of collectTicks(r)) {
        if (t.round > deathEntry.round) {
          postDeathTicks += 1;
          assert.ok(t.damage <= cap, `посмертный тик ${t.damage} превышает кап ${cap}`);
        }
      }
    }
    assert.ok(postDeathTicks > 0, 'ни разу не было тика после смерти кастера — проверь харнесс');
  });

  it('expectedHitForDotCap: ролевая развязка str/int как в baseDamage', () => {
    const mage = buildFighter('ba_soulbinder');
    const e = expectedHitForDotCap(mage);
    // у мага считается от int, а не от str
    const fromInt = (mage.stats.int * 1.8 + mage.stats.str * 1.1) * (mage.damageMult || 1);
    assert.ok(Math.abs(e - fromInt * 1.2) / e < 0.35, `ожидание ${e} далеко от базы от int ${fromInt}`);
  });

  it('временный бафф атаки НЕ поднимает кап: tickCap читает только статы, не статусы', () => {
    // Ревью: эксплойт «бафф на 1 раунд → завышенные 3 тика» невозможен, т.к.
    // баффы в движке — статусы (множитель в pushHit), f.stats не мутируются.
    const plain = buildFighter(CASTER);
    const buffed = { ...buildFighter(CASTER), statuses: [{ type: 'buff', expiresRound: 99, power: 2.5 }] };
    assert.equal(dotTickCapForCaster(buffed), dotTickCapForCaster(plain));
  });
});

describe('наблюдаемость капа: счётчики тиков в результате боя', () => {
  // Ответ на вопрос «кап применился N раз?» без реконструкции из симуляций:
  // simulateBattle возвращает dotTicksTotal/dotTicksCapped, агрегат суток
  // копит роут мирового босса (Lua/CAS) и отдаёт в publicWorldBoss.
  it('против босса (capDotTicks): счётчики есть, capped > 0 и ≤ total', () => {
    let total = 0;
    let capped = 0;
    for (let i = 0; i < SEEDS; i++) {
      const r = simulateBattle([buildFighter(CASTER)], [buildWorldBoss()], null, { maxRounds: BOSS_BATTLE_ROUNDS, seed: 35000 + i });
      assert.ok(Number.isInteger(r.dotTicksTotal) && Number.isInteger(r.dotTicksCapped),
        'счётчики обязаны быть в результате боя');
      assert.ok(r.dotTicksCapped <= r.dotTicksTotal,
        `capped ${r.dotTicksCapped} > total ${r.dotTicksTotal}`);
      total += r.dotTicksTotal;
      capped += r.dotTicksCapped;
    }
    assert.ok(total > 0, 'за 60 боёв ни одного DoT-тика — проверь харнесс');
    assert.ok(capped > 0, 'кап ни разу не засчитан против capDotTicks-цели');
    // Против 30M HP каждый тик режется: сырая формула ≥ 180K, кап < 50K.
    assert.equal(capped, total, 'против боевой копии босса капируется каждый тик');
  });

  it('цель без capDotTicks: тики идут, урезанных капом — 0', () => {
    let total = 0;
    for (let i = 0; i < SEEDS; i++) {
      const r = simulateBattle([buildFighter(CASTER)], [buildFighter('ba_warlord')], null, { seed: 36000 + i });
      assert.equal(r.dotTicksCapped, 0, 'без флага кап не должен срабатывать');
      total += r.dotTicksTotal;
    }
    assert.ok(total > 0, 'за 60 боёв ни одного DoT-тика — проверь харнесс');
  });

  it('isBoss БЕЗ capDotTicks (данж/гильд/дейли): счётчик остаётся 0', () => {
    let total = 0;
    for (let i = 0; i < SEEDS; i++) {
      const r = simulateBattle([buildFighter(CASTER)], [buildWorldBoss({ capDotTicks: false })], null, { maxRounds: BOSS_BATTLE_ROUNDS, seed: 37000 + i });
      assert.equal(r.dotTicksCapped, 0, 'прочие боссы кап не получают');
      total += r.dotTicksTotal;
    }
    assert.ok(total > 0, 'за 60 боёв ни одного DoT-тика — проверь харнесс');
  });
});
