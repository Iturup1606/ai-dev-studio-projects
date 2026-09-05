// Три стихии: синергия одностихийного отряда (1.9.44).
//
// Решение владельца: стихий ровно три, кольца камень-ножницы-бумага НЕТ.
// Стихия влияет на бой РОВНО одним способом — три героя одной стихии получают
// прибавку к урону и здоровью. Так выбор один и понятный: собрать
// одностихийный отряд или взять сильнейших вразнобой.
//
// Нейтральная стихия убрана из каталога: она была не стихией, а штрафом —
// никого не била с прибавкой, зато сама получала +8% от любого стихийного.
// Из-за этого мифик Chronarch of the Void системно проигрывал равному по
// характеристикам огненному мифику (85% против 94% в прогонах движка).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const heroesConfig = require('../../shared/heroes-config.json');
const combat = require('../combat-engine');

const { squadElement, applySquadElementBonus, SAME_ELEMENT_BONUS } = combat;

const ELEMS = ['fire', 'ice', 'lightning'];

describe('каталог: ровно три стихии', () => {
  it('нейтральных героев не осталось', () => {
    const bad = heroesConfig.heroes.filter((h) => !ELEMS.includes(h.backendElement));
    assert.deepEqual(bad.map((h) => `${h.name}:${h.backendElement}`), []);
  });

  it('у каждой стихии свой мифик', () => {
    // 05.09: мификов пять (была тройка helena/frostmourne/chronarch, понижена
    // до legendary — их мифичность была артефактом генератора). Инвариант
    // ослаблен ровно настолько, насколько изменился ростер: мификов пять, и
    // у КАЖДОЙ стихии есть хотя бы один, иначе одностихийный отряд этой
    // стихии снова останется без вершины редкости.
    const myth = heroesConfig.heroes.filter((h) => h.rarity === 'mythic');
    assert.equal(myth.length, 5, 'мификов должно быть пять');
    for (const e of ELEMS) {
      assert.ok(myth.some((h) => h.backendElement === e), `${e}: нет своего мифика`);
    }
  });

  it('у каждой стихии есть легендарный танк', () => {
    const CLASS = { танк: 'tank', маг: 'mage', лучник: 'archer', ассасин: 'assassin', конница: 'cavalry' };
    const role = (h) => h.combatRole || CLASS[h.class];
    for (const e of ELEMS) {
      const tanks = heroesConfig.heroes.filter(
        (h) => h.backendElement === e && h.rarity === 'legendary' && role(h) === 'tank',
      );
      assert.ok(tanks.length >= 1, `${e}: нет легендарного танка`);
    }
  });

  it('у каждой стихии есть все ключевые роли', () => {
    // Требование владельца: маг, атакер, ассасин и поддержка должны быть у
    // всех трёх стихий — иначе одностихийный отряд одной из них будет заведомо
    // ущербным, и бонус за него окажется ловушкой, а не выбором.
    //
    // Поддержек в каталоге всего две, поэтому третью пришлось назначить из
    // мага-лекаря (Pale Frost Shaman, лечение 70%). Урон от этого не изменился:
    // и маг, и поддержка считают его от интеллекта.
    const CLASS = { танк: 'tank', маг: 'mage', лучник: 'archer', ассасин: 'assassin', конница: 'cavalry' };
    const role = (h) => h.combatRole || CLASS[h.class];
    for (const e of ELEMS) {
      const roles = new Set(heroesConfig.heroes.filter((h) => h.backendElement === e).map(role));
      for (const need of ['tank', 'mage', 'cavalry', 'assassin', 'support']) {
        assert.ok(roles.has(need), `${e}: нет роли ${need}`);
      }
    }
  });

  it('каждой стихией можно собрать отряд из трёх на любом этапе', () => {
    // Ребейз под новый ростер: редкости uncommon в каталоге донора нет вовсе
    // (common 2, rare 9, epic 16, legendary 22, mythic 5), поэтому этапы
    // перегруппированы под реальную лестницу: старт (common+rare) → середина
    // (epic) → топ (legendary+mythic). Интент прежний: ни одна стихия не
    // должна выпадать из игры на каком-то этапе прогресса.
    const STAGES = [['common', 'rare'], ['epic'], ['legendary', 'mythic']];
    for (const e of ELEMS) {
      for (const rs of STAGES) {
        const n = heroesConfig.heroes.filter((h) => h.backendElement === e && rs.includes(h.rarity)).length;
        assert.ok(n >= 3, `${e} / ${rs.join('+')}: только ${n} героев — отряд не собрать`);
      }
    }
  });
});

describe('кольца стихий нет', () => {
  it('движок не отдаёт ни кольца, ни его множителя', () => {
    // Владелец убрал камень-ножницы-бумага: стихия не должна давать прибавку
    // к урону по чужой стихии. Если что-то из этого вернётся в экспорт —
    // значит кольцо кто-то воскресил, и тест обязан это заметить.
    for (const key of ['ELEMENT_COUNTER', 'ELEMENT_COUNTER_BONUS', 'ELEMENT_COUNTER_MODES', 'elementCounterMultiplier']) {
      assert.equal(combat[key], undefined, `${key} должен был исчезнуть вместе с кольцом`);
    }
  });

  it('в расчёте урона стихия соперника больше не участвует', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'combat-engine.js'), 'utf8');
    assert.ok(!/elementCounterMultiplier/.test(src), 'вызов множителя стихий удалён');
    assert.ok(!/const counterMult = roleMult \* elemMult/.test(src), 'стихия не умножает урон');
  });
});

describe('бонус за отряд одной стихии', () => {
  const hero = (element, extra = {}) => ({
    name: `h_${element}`, element, stats: { str: 10, int: 10, sta: 10, agi: 10, acc: 10 },
    maxHp: 1000, curHp: 1000, hp: 1000, ...extra,
  });

  it('одна стихия у всех троих — бонус есть', () => {
    assert.equal(squadElement([hero('fire'), hero('fire'), hero('fire')]), 'fire');
  });

  it('смешанный отряд бонуса не получает', () => {
    assert.equal(squadElement([hero('fire'), hero('ice'), hero('fire')]), null);
    const team = applySquadElementBonus([hero('fire'), hero('ice'), hero('fire')]);
    assert.ok(team.every((h) => !h.sameElementSquad));
    assert.ok(team.every((h) => h.maxHp === 1000), 'здоровье не должно меняться');
  });

  it('неполный отряд бонуса не получает — иначе двое били бы как трое', () => {
    assert.equal(squadElement([hero('fire'), hero('fire')]), null);
  });

  it('боец без стихии ломает одностихийность', () => {
    assert.equal(squadElement([hero('fire'), hero('fire'), hero(undefined)]), null);
  });

  it('прибавка ровно 12% к урону и здоровью', () => {
    assert.equal(SAME_ELEMENT_BONUS, 0.12);
    const team = applySquadElementBonus([hero('ice'), hero('ice'), hero('ice')]);
    for (const h of team) {
      assert.equal(h.sameElementSquad, true);
      assert.equal(h.squadElementDamageMult, 1.12);
      assert.equal(h.maxHp, 1120);
    }
  });

  it('исходный отряд не портится — бонус возвращается копией', () => {
    const src = [hero('fire'), hero('fire'), hero('fire')];
    applySquadElementBonus(src);
    assert.ok(src.every((h) => h.maxHp === 1000 && !h.sameElementSquad));
  });
});

describe('стихийная синергия — ровно одна механика', () => {
  const SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

  it('в ролевой синергии стихии больше нет', () => {
    // До 1.9.51 их было ДВЕ: старая applySquadSynergy давала +8% к силе и
    // интеллекту за ДВОИХ одностихийных, а с 1.9.44 добавилась
    // applySquadElementBonus (+12% за ТРОИХ). Отряд из трёх огненных получал
    // обе, а подпись показывала только +8% — это и заметил игрок.
    const i = SRC.indexOf('function applySquadSynergy');
    const body = SRC.slice(i, SRC.indexOf('\n}', i));
    assert.ok(!/elemCounts/.test(body), 'стихийная ветка удалена из ролевой синергии');
    assert.ok(!/hasElemSynergy/.test(body), 'признак стихийной синергии удалён');
    assert.ok(/hasRoleSynergy/.test(body), 'ролевые синергии остались нетронутыми');
  });

  it('снимок мощи называет стихийную прибавку отдельной строкой', () => {
    // Иначе повторится то же самое: бонус есть, а игрок о нём не знает.
    assert.ok(/sameElement: .*SAME_ELEMENT_BONUS/.test(SRC),
      'процент стихийной синергии отдаётся клиенту');
  });
});
