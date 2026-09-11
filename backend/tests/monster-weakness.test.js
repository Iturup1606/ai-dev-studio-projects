// Слабости монстров к классам героев (1.9.1).
//
// Кольцо контр в движке было и раньше (танк→конница→лучник→ассасин→маг→танк),
// но давало +18% и НИГДЕ не показывалось игроку — перекраивать отряд ради него
// было не за чем. Теперь у каждого монстра есть явная слабость: она уходит в
// battleMeta (и рисуется в бою), а урон «своего» класса выше на 35%.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { MONSTER_WEAKNESS, monsterWeakness, buildEnemyHeroTeam } = require('../pve-monsters');
const { buildSuperMonsterTeam } = require('../pve-bosses');
const { counterRoleFor, MONSTER_WEAKNESS_BONUS, simulateBattle } = require('../combat-engine');

// 2.1.x (решение владельца: «лучников и конницы у нас нет»): классов героев
// четыре — танк, атакер, маг, поддержка; слабость врага — один из боевых трёх.
// Прежние «конница/лучник/ассасин» — внутренние стили атакера, не классы.
const ROLES = ['tank', 'attacker', 'mage'];

describe('таблица слабостей', () => {
  it('каждая слабость — существующий класс героев', () => {
    for (const [id, role] of Object.entries(MONSTER_WEAKNESS)) {
      assert.ok(ROLES.includes(role), `${id}: неизвестный класс ${role}`);
    }
  });

  it('в таблице представлены все три боевых класса — состав придётся менять', () => {
    const used = new Set(Object.values(MONSTER_WEAKNESS));
    for (const role of ROLES) {
      assert.ok(used.has(role), `никто не слаб к классу ${role}`);
    }
  });

  it('без записи в таблице слабость берётся из треугольника контр', () => {
    // Внутренний стиль атакера («конница») ищет контру своего семейства.
    assert.equal(monsterWeakness('нет_такого_монстра', 'cavalry'), counterRoleFor('attacker'));
    assert.equal(counterRoleFor('attacker'), 'tank');
    assert.equal(monsterWeakness('нет_такого_монстра', 'странная_роль'), 'attacker');
  });

  it('у рубежных боссов слабость меняется от рубежа к рубежу — один отряд не проходит всё', () => {
    // Классов слабости три, рубежей пять — повтор неизбежен, но соседние
    // рубежи не совпадают и все три класса в ходу.
    const weaknesses = [10, 20, 30, 40, 50]
      .map((floor) => buildSuperMonsterTeam(floor, 20, 1700000000000)[0].weakTo);
    for (let i = 1; i < weaknesses.length; i += 1) {
      assert.notEqual(weaknesses[i], weaknesses[i - 1], `рубежи подряд с одной слабостью: ${weaknesses.join(', ')}`);
    }
    assert.equal(new Set(weaknesses).size, ROLES.length, `не все классы в ходу: ${weaknesses.join(', ')}`);
  });
});

describe('слабость доезжает до боя и до игрока', () => {
  it('каждый собранный враг несёт weakTo', () => {
    for (const ctx of [{ type: 'pve', floor: 40, difficulty: 40 }, { type: 'tower', floor: 30, difficulty: 30 }]) {
      for (const enemy of buildEnemyHeroTeam({}, ctx)) {
        assert.ok(enemy.weakTo, `${enemy.templateId}: слабость не проставлена`);
      }
    }
  });

  it('превью врагов для клиента отдаёт weakTo и роль', () => {
    const SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    const idx = SRC.indexOf('function enemyPreviewFromTeam');
    const fn = SRC.slice(idx, idx + 700);
    assert.match(fn, /weakTo: e\.weakTo/, 'без этого поля игрок слабость не увидит');
    assert.match(fn, /role: e\.role/);
  });

  it('урон «своего» класса выше — и заметно выше общего кольца контр', () => {
    assert.ok(MONSTER_WEAKNESS_BONUS >= 1.3, 'ради +18% состав никто менять не станет');
    const monster = {
      name: 'Мишень', templateId: 'dummy', unitType: 'monster', level: 10,
      stats: { str: 100, int: 10, sta: 300, agi: 10, acc: 10 }, maxHp: 40000,
      role: 'tank', weakTo: 'mage', skills: [],
    };
    const hero = (role) => ([{
      templateId: `h_${role}`, name: `Герой ${role}`, level: 30, role,
      stats: { str: 400, int: 400, sta: 200, agi: 100, acc: 100 }, maxHp: 20000, skills: [],
    }]);
    // Сравниваем ПЕРВЫЙ удар, а не суммарный урон: суммарный упирается в запас HP
    // цели (оба класса её добивают) и разницы бы не показал.
    const damageOf = (role) => {
      let total = 0;
      let hits = 0;
      for (let i = 0; i < 30; i += 1) {
        const res = simulateBattle(hero(role), [{ ...monster }], null, { seed: `weak-${role}-${i}` });
        const first = (res.log || []).find((e) => e.attackerSide === 'A' && e.damage > 0 && !e.isCrit);
        if (first) { total += first.damage; hits += 1; }
      }
      return hits ? total / hits : 0;
    };
    // Маг бьёт слабость (×1.35), атакер — нет.
    assert.ok(damageOf('mage') > damageOf('attacker') * 1.15,
      'класс из слабости должен наносить заметно больше');
  });
});
