// Инварианты ЗАМЕНЫ ростера battle-arena (04.09).
//
// Новый каталог: shared/heroes-config.json (49 героев battle-arena).
// Старый каталог: shared/heroes-config.legacy.json (бэкап, 56 героев).
// Таблица: backend/hero-replacement-map.js (OLD_TO_NEW_FULL + стартеры).
//
// Этот тест — гейт выката замены: нарушение любого пункта = потерянный
// прогресс или битый контент у живых игроков.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const NEW = require('../../shared/heroes-config.json');
const LEGACY = require('../../shared/heroes-config.legacy.json');
const { OLD_TO_NEW_FULL, STARTER_HERO_IDS } = require('../hero-replacement-map');

const BY_ID = Object.fromEntries(NEW.heroes.map((h) => [h.heroId, h]));
const LEGACY_IDS = LEGACY.heroes.map((h) => h.heroId);
const STAR_CAP_LIVE = 5;
const SKILL_SLOTS_LIVE = 4;

describe('таблица замены OLD_TO_NEW_FULL', () => {
  it('покрывает КАЖДЫЙ герой старого каталога', () => {
    const missing = LEGACY_IDS.filter((id) => !OLD_TO_NEW_FULL[id]);
    assert.deepEqual(missing, [], 'непокрытые id — у их владельцев герои останутся битыми');
  });

  it('каждая цель существует в новом каталоге', () => {
    for (const [oldId, newId] of Object.entries(OLD_TO_NEW_FULL)) {
      assert.ok(BY_ID[newId], `${oldId} → ${newId}: цели нет в новом каталоге`);
    }
  });

  it('не больше 2 источников на цель и не больше 10 коллизий всего', () => {
    // Больше двух на одну цель — чей-то ростер заметно сожмётся дедупом.
    const counts = {};
    for (const t of Object.values(OLD_TO_NEW_FULL)) counts[t] = (counts[t] || 0) + 1;
    const over = Object.entries(counts).filter(([, n]) => n > 2);
    assert.deepEqual(over, [], 'цель с 3+ источниками');
    assert.ok(Object.keys(counts).length >= 46, `целей ${Object.keys(counts).length} < 46 — слишком много слияний`);
  });

  it('звёздный потолок целей не ниже живого (5★)', () => {
    for (const [oldId, newId] of Object.entries(OLD_TO_NEW_FULL)) {
      assert.ok((BY_ID[newId]?.maxStars || 0) >= STAR_CAP_LIVE,
        `${oldId} → ${newId}: maxStars ${BY_ID[newId]?.maxStars}`);
    }
  });

  it('у каждой цели полный набор навыков (4 слота)', () => {
    for (const h of NEW.heroes) {
      assert.equal((h.skills || []).length, SKILL_SLOTS_LIVE, `${h.heroId}: навыков ${(h.skills || []).length}`);
    }
  });

  it('стартеры существуют в новом каталоге и имеют полные киты', () => {
    for (const id of STARTER_HERO_IDS) {
      assert.ok(BY_ID[id], `стартер ${id} отсутствует`);
      assert.equal((BY_ID[id].skills || []).length, SKILL_SLOTS_LIVE, `${id}: кит неполный`);
    }
  });
});

describe('новый каталог', () => {
  it('heroId уникальны', () => {
    const ids = NEW.heroes.map((h) => h.heroId);
    assert.equal(new Set(ids).size, ids.length);
  });

  it('у каждого героя есть портрет и листы анимаций на диске', () => {
    const missing = [];
    for (const h of NEW.heroes) {
      for (const p of [h.portrait, h.battleSide]) {
        if (!fs.existsSync(path.join(__dirname, '..', '..', 'frontend', 'public', p))) missing.push(p);
      }
      for (const sh of Object.values(h.animatedSheets || {})) {
        if (!fs.existsSync(path.join(__dirname, '..', '..', 'frontend', 'public', sh.src))) missing.push(sh.src);
      }
    }
    assert.deepEqual(missing.slice(0, 10), [], `нет файлов: ${missing.length}`);
  });

  it('у каждого навыка есть файл иконки на диске', () => {
    const missing = [];
    for (const h of NEW.heroes) {
      for (const s of h.skills || []) {
        if (s.icon && s.icon.startsWith('/images/') && !fs.existsSync(path.join(__dirname, '..', '..', 'frontend', 'public', s.icon))) {
          missing.push(s.icon);
        }
      }
    }
    assert.deepEqual(missing.slice(0, 10), [], `нет иконок: ${missing.length}`);
  });
});

describe('мифики ростера (05.09)', () => {
  // Пять настоящих мификов донора. Прежняя тройка (velvet_hellblade,
  // frostmourne_empress, chronarch_of_the_void) понижена до legendary — её
  // мифичность была артефактом генератора, а не данными донора.
  const MYTHIC_IDS = ['ba_dragonlord', 'ba_tempestgod', 'ba_chaos', 'ba_phoenix', 'ba_gaia'];
  const DEMOTED_IDS = ['velvet_hellblade', 'frostmourne_empress', 'chronarch_of_the_void'];

  it('ровно пять мификов — герои донора с rarity mythic', () => {
    const myth = NEW.heroes.filter((h) => h.rarity === 'mythic').map((h) => h.heroId).sort();
    assert.deepEqual(myth, [...MYTHIC_IDS].sort());
  });

  it('у каждого мифика полные animatedSheets и файлы листов на диске', () => {
    // Мифики пришли без листов анимации (в каталоге лежали только card/idle/
    // portrait, причём idle был копией карточки): в бою они стояли статичной
    // картинкой среди анимированных. Листы донора: idle 5×5=25fr fps12,
    // attack 5×5=25fr fps30 hit13, super 5×5=25fr fps28 hit14.
    for (const id of MYTHIC_IDS) {
      const h = BY_ID[id];
      for (const kind of ['idle', 'attack', 'super']) {
        const sh = h.animatedSheets?.[kind];
        assert.ok(sh, `${id}: нет листа ${kind}`);
        assert.equal(sh.cols, 5, `${id}/${kind}: cols`);
        assert.equal(sh.rows, 5, `${id}/${kind}: rows`);
        assert.equal(sh.frames, 25, `${id}/${kind}: frames`);
        assert.ok(
          fs.existsSync(path.join(__dirname, '..', '..', 'frontend', 'public', sh.src)),
          `${id}: нет файла ${sh.src}`,
        );
      }
      assert.equal(h.animatedSheets.idle.fps, 12, `${id}: idle fps`);
      assert.equal(h.animatedSheets.attack.fps, 30, `${id}: attack fps`);
      assert.equal(h.animatedSheets.attack.hit, 13, `${id}: attack hit`);
      assert.equal(h.animatedSheets.super.fps, 28, `${id}: super fps`);
      assert.equal(h.animatedSheets.super.hit, 14, `${id}: super hit`);
    }
  });

  it('пониженная тройка — legendary-норма экономики (tier 5, dust 150)', () => {
    // После понижения у тройки осталось «мифическое наследие»: tier 6 и
    // dustPerCard 400 при редкости legendary. Игрок получал бы мифическую
    // пыль за легендарную карту — прямой слив экономики.
    for (const id of DEMOTED_IDS) {
      const h = BY_ID[id];
      assert.equal(h.rarity, 'legendary', `${id}: редкость`);
      assert.equal(h.tier, 5, `${id}: tier`);
      assert.equal(h.dustPerCard, 150, `${id}: dustPerCard`);
    }
  });

  it('дисплейная role совпадает с пересчитанной боевой ролью', () => {
    // Раньше role бралась из донорского combatRole, а class/combatRole — из
    // пересчёта генератора: у 22 героев поля расходились (ба_stormherald —
    // танк по классу, но «Attacker» в role). Фронт показывает role, движок
    // читает combatRole — расхождение обманывало игрока в карточке героя.
    const EN = { tank: 'Tank', support: 'Support', mage: 'Mage' };
    for (const h of NEW.heroes) {
      assert.equal(h.role, EN[h.combatRole] || 'Attacker', `${h.heroId}: role ≠ combatRole`);
    }
  });
});
