const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const heroesConfig = require('../../shared/heroes-config.json');
const { simulateBattle, pickTarget, createSeededRng } = require('../combat-engine');

const CLASS_COMBAT_ROLE = { танк: 'tank', маг: 'mage', лучник: 'archer', ассасин: 'assassin', конница: 'cavalry' };
const VALID_ROLES = new Set(['tank', 'mage', 'archer', 'assassin', 'cavalry', 'support']);

// Та же цепочка разрешения роли, что в server.js HERO_TEMPLATES / heroToBattler
const resolveCombatRole = (h) => h.combatRole || CLASS_COMBAT_ROLE[h.class] || undefined;
const heroById = (id) => heroesConfig.heroes.find((h) => h.heroId === id);

describe('combat roles — config invariants', () => {
  it('every hero has a valid combatRole', () => {
    // Новый ростер (49 героев донора battle-arena): генератор
    // build-new-heroes-config.mjs проставляет combatRole явно каждому герою,
    // flexible-универсалов без роли больше нет — stat-inferred fallback
    // остаётся лишь страховкой для героев вне каталога.
    for (const h of heroesConfig.heroes) {
      assert.ok(h.combatRole, `${h.heroId} (${h.class}) is missing combatRole`);
      assert.ok(VALID_ROLES.has(h.combatRole), `${h.heroId} has invalid combatRole ${h.combatRole}`);
    }
  });

  it('атакер never resolves to tank (front-line DPS: cavalry, assassin or archer)', () => {
    // Решение владельца прежнее: класс «атакер» не должен становиться танком.
    // В новом ростере у атакеров три DPS-разрешения: cavalry/assassin и
    // archer (ba_silverwind — лучник донора, класс «атакер» сохранён).
    for (const h of heroesConfig.heroes.filter((x) => x.class === 'атакер')) {
      assert.ok(['cavalry', 'assassin', 'archer'].includes(resolveCombatRole(h)),
        `${h.heroId} атакер must be cavalry/assassin/archer, got ${resolveCombatRole(h)}`);
    }
  });

  it('audit-confirmed reassignments are pinned', () => {
    // Ребейз пина под новый ростер: прежний список держался на старых
    // stat-inferred раскладках. Теперь донор сам раздаёт классы, и инвариант
    // переносится на эквивалент: STR-тяжёлые танки НЕ улетают в ассасины —
    // класс «танк» авторитетен (та самая ошибка inferRole, ради которой
    // пин и появился: Dragonblood Warden / Blood Titan читались ассасинами).
    for (const id of ['ba_magma', 'ba_crusher', 'ba_lionheart', 'ba_inferno']) {
      const h = heroById(id);
      assert.equal(h.class, 'танк', `${id} должен оставаться танком по классу`);
      assert.equal(resolveCombatRole(h), 'tank', `${id} → tank (STR-тяжёлый танк не ассасин)`);
    }
    // Саппорты с танковыми статами остаются саппортами (старый кейс
    // ba_celestial/ba_starweaver: inferRole делал их танками).
    assert.equal(resolveCombatRole(heroById('ba_dawnacolyte')), 'support');
    assert.equal(resolveCombatRole(heroById('ba_lunara')), 'support');
    // STR-тяжёлые атакеры — кавалерия, а не танк (смысл прежнего пина).
    assert.equal(resolveCombatRole(heroById('infernal_war_god')), 'cavalry');
    assert.equal(resolveCombatRole(heroById('ba_naga')), 'cavalry');
    // Лучник донора: класс «атакер», разрешается в archer, а не в tank.
    assert.equal(resolveCombatRole(heroById('ba_silverwind')), 'archer');
    // Однозначные классы совпадают с CLASS_COMBAT_ROLE (поведение не изменилось)
    assert.equal(resolveCombatRole(heroById('ba_stonehoof')), 'tank');
    assert.equal(resolveCombatRole(heroById('ba_tempest')), 'cavalry');
    assert.equal(resolveCombatRole(heroById('ba_voidreaper')), 'assassin');
  });
});

describe('combat roles — server wiring', () => {
  it('HERO_TEMPLATES reads combatRole before the class mapping', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    assert.ok(
      src.includes('role: h.combatRole || CLASS_COMBAT_ROLE[h.class] || undefined'),
      'server.js HERO_TEMPLATES must prefer h.combatRole over CLASS_COMBAT_ROLE',
    );
  });
});

describe('combat roles — engine behavior after reassignment', () => {
  const battlerFromConfig = (id, over = {}) => {
    const h = heroById(id);
    return {
      name: h.name || id,
      templateId: id,
      role: resolveCombatRole(h),
      level: 10,
      stats: { ...h.base },
      maxHp: 100000,
      skills: [],
      ...over,
    };
  };

  it('mage no longer gets the anti-tank counter bonus vs ex-tank attackers', () => {
    const mage = battlerFromConfig('ba_duskthorn', {
      role: 'mage',
      stats: { str: 50, int: 900, sta: 50, agi: 50, acc: 500 },
    });
    const brawler = battlerFromConfig('ba_briarback'); // combatRole: cavalry
    assert.equal(brawler.role, 'cavalry');
    const result = simulateBattle([mage], [brawler], null, { seed: 'roles-counter', maxRounds: 3 });
    const hits = result.log.filter((e) => e.attacker === mage.name && e.target === brawler.name && e.damage > 0);
    assert.ok(hits.length > 0, 'expected landed mage hits');
    assert.ok(hits.every((e) => !e.roleCounter),
      'cavalry brawler must not be countered as a tank by mages');

    // Контраст: настоящий танк по-прежнему контрится магом
    const titan = battlerFromConfig('ba_stonehoof'); // combatRole: tank
    const vsTank = simulateBattle(
      [battlerFromConfig('ba_duskthorn', { role: 'mage', stats: { str: 50, int: 900, sta: 50, agi: 50, acc: 500 } })],
      [titan], null, { seed: 'roles-counter', maxRounds: 3 },
    );
    assert.ok(vsTank.log.some((e) => e.attacker !== titan.name && e.roleCounter === true),
      'real tanks must still be countered by mages');
  });

  it('слабость монстра помечена в логе отдельно от ролевой контры (isWeakness)', () => {
    // Клиент реплея подписывает «СЛАБОСТЬ» (×1.35) иначе, чем «КОНТРА» (×1.18);
    // обе идут roleCounter, различает их только isWeakness.
    const mk = () => battlerFromConfig('ba_duskthorn', { role: 'mage', stats: { str: 50, int: 900, sta: 50, agi: 50, acc: 500 } });
    const weakFoe = battlerFromConfig('ba_briarback', { weakTo: 'mage' }); // cavalry, слаб к магам
    const r1 = simulateBattle([mk()], [weakFoe], null, { seed: 'roles-weak', maxRounds: 3 });
    const h1 = r1.log.filter((e) => e.target === weakFoe.name && e.damage > 0 && e.kind !== 'dot');
    assert.ok(h1.length > 0 && h1.every((e) => e.isWeakness === true && e.roleCounter === true));

    const titan = battlerFromConfig('ba_stonehoof'); // обычный танк без weakTo — ролевая контра мага
    const r2 = simulateBattle([mk()], [titan], null, { seed: 'roles-weak', maxRounds: 3 });
    const h2 = r2.log.filter((e) => e.target === titan.name && e.roleCounter === true);
    assert.ok(h2.length > 0 && h2.every((e) => !e.isWeakness));
  });

  it('бывший танк не тянет удары на себя — он больше не центр строя', () => {
    // 1.9.21: правило владельца «бьют того, кто в центре». Танка в отряде нет,
    // поэтому центр занимает средний живой боец, а cavalry-боец (бывший танк)
    // ударов на себя не собирает.
    const brawler = battlerFromConfig('ba_briarback'); // cavalry
    const squishy = battlerFromConfig('ba_duskthorn', { role: 'mage' });
    const melee = battlerFromConfig('ba_voidreaper', { role: 'cavalry', side: 'A' });
    brawler.side = 'B';
    squishy.side = 'B';
    brawler.curHp = brawler.maxHp;
    squishy.curHp = squishy.maxHp;
    const enemies = [brawler, squishy];
    const rng = createSeededRng('roles-aggro');
    let brawlerHits = 0;
    const N = 400;
    for (let i = 0; i < N; i += 1) {
      if (pickTarget(melee, enemies, null, rng, 1) === brawler) brawlerHits += 1;
    }
    assert.equal(brawlerHits, 0, 'cavalry-боец не должен собирать удары как танк');

    // Контраст: поставь в тот же отряд танка — и весь урон уходит в него.
    const titan = battlerFromConfig('ba_stonehoof'); // combatRole: tank
    titan.side = 'B';
    titan.curHp = titan.maxHp;
    const withTank = [brawler, squishy, titan];
    for (let i = 0; i < 50; i += 1) {
      assert.equal(pickTarget(melee, withTank, null, rng, 1), titan,
        'танк в составе автоматически становится центром строя');
    }
  });

});
