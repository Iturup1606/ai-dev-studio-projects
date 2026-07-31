const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const heroesConfig = require('../../shared/heroes-config.json');
const { simulateBattle, pickTarget, createSeededRng } = require('../combat-engine');

const CLASS_COMBAT_ROLE = { танк: 'tank', маг: 'mage', лучник: 'archer', ассасин: 'assassin', конница: 'cavalry' };
const VALID_ROLES = new Set(['tank', 'mage', 'archer', 'assassin', 'cavalry', 'support']);
// Универсалы без combatRole — задокументированный flexible DPS (stat-inferred)
const FLEXIBLE_UNIVERSAL = new Set(['candle_acolyte', 'blood_candle_sister', 'ember_battle_priest']);

// Та же цепочка разрешения роли, что в server.js HERO_TEMPLATES / heroToBattler
const resolveCombatRole = (h) => h.combatRole || CLASS_COMBAT_ROLE[h.class] || undefined;
const heroById = (id) => heroesConfig.heroes.find((h) => h.heroId === id);

describe('combat roles — config invariants', () => {
  it('every hero except flexible универсал has a valid combatRole', () => {
    for (const h of heroesConfig.heroes) {
      if (FLEXIBLE_UNIVERSAL.has(h.heroId)) {
        assert.equal(h.combatRole, undefined, `${h.heroId} must stay stat-inferred (flexible DPS)`);
        continue;
      }
      assert.ok(h.combatRole, `${h.heroId} (${h.class}) is missing combatRole`);
      assert.ok(VALID_ROLES.has(h.combatRole), `${h.heroId} has invalid combatRole ${h.combatRole}`);
    }
  });

  it('атакер never resolves to tank (front-line DPS: cavalry or assassin)', () => {
    for (const h of heroesConfig.heroes.filter((x) => x.class === 'атакер')) {
      assert.ok(['cavalry', 'assassin'].includes(resolveCombatRole(h)),
        `${h.heroId} атакер must be cavalry/assassin, got ${resolveCombatRole(h)}`);
    }
  });

  it('audit-confirmed reassignments are pinned', () => {
    // STR/STA-тяжёлые атакеры больше не танки
    for (const id of ['graveyard_brawler', 'red_anvil_veteran', 'mawborn_executioner',
      'infernal_war_god', 'seraph_of_judgment', 'ravager_king_tharn',
      'cinder_axe_marauder', 'bloodtide_corsair']) {
      assert.equal(resolveCombatRole(heroById(id)), 'cavalry', `${id} → cavalry`);
    }
    // Саппорты, которых inferRole делал танками
    assert.equal(resolveCombatRole(heroById('red_grail_saint')), 'support');
    assert.equal(resolveCombatRole(heroById('moon_crown_valkyrie')), 'support');
    // Bruiser — явный танк
    assert.equal(resolveCombatRole(heroById('ironblood_marshal')), 'tank');
    // Однозначные классы совпадают с CLASS_COMBAT_ROLE (поведение не изменилось)
    assert.equal(resolveCombatRole(heroById('blood_titan_arvok')), 'tank');
    assert.equal(resolveCombatRole(heroById('ashen_dragon_hunter')), 'archer');
    assert.equal(resolveCombatRole(heroById('veilblade_duelist')), 'assassin');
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
    const mage = battlerFromConfig('grave_mist_adept', {
      role: 'mage',
      stats: { str: 50, int: 900, sta: 50, agi: 50, acc: 500 },
    });
    const brawler = battlerFromConfig('graveyard_brawler'); // combatRole: cavalry
    assert.equal(brawler.role, 'cavalry');
    const result = simulateBattle([mage], [brawler], null, { seed: 'roles-counter', maxRounds: 3 });
    const hits = result.log.filter((e) => e.attacker === mage.name && e.target === brawler.name && e.damage > 0);
    assert.ok(hits.length > 0, 'expected landed mage hits');
    assert.ok(hits.every((e) => !e.roleCounter),
      'cavalry brawler must not be countered as a tank by mages');

    // Контраст: настоящий танк по-прежнему контрится магом
    const titan = battlerFromConfig('blood_titan_arvok'); // combatRole: tank
    const vsTank = simulateBattle(
      [battlerFromConfig('grave_mist_adept', { role: 'mage', stats: { str: 50, int: 900, sta: 50, agi: 50, acc: 500 } })],
      [titan], null, { seed: 'roles-counter', maxRounds: 3 },
    );
    assert.ok(vsTank.log.some((e) => e.attacker !== titan.name && e.roleCounter === true),
      'real tanks must still be countered by mages');
  });

  it('бывший танк не тянет удары на себя — он больше не центр строя', () => {
    // 1.9.21: правило владельца «бьют того, кто в центре». Танка в отряде нет,
    // поэтому центр занимает средний живой боец, а cavalry-боец (бывший танк)
    // ударов на себя не собирает.
    const brawler = battlerFromConfig('graveyard_brawler'); // cavalry
    const squishy = battlerFromConfig('grave_mist_adept', { role: 'mage' });
    const melee = battlerFromConfig('dusk_lancer', { role: 'cavalry', side: 'A' });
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
    const titan = battlerFromConfig('blood_titan_arvok'); // combatRole: tank
    titan.side = 'B';
    titan.curHp = titan.maxHp;
    const withTank = [brawler, squishy, titan];
    for (let i = 0; i < 50; i += 1) {
      assert.equal(pickTarget(melee, withTank, null, rng, 1), titan,
        'танк в составе автоматически становится центром строя');
    }
  });

});
