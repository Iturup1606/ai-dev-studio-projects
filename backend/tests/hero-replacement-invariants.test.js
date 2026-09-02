// Инварианты замены ростера героев 1:1 (план: docs/hero-replacement-progress-plan.md).
//
// Этот тест — ГЕЙТ для любой будущей замены героев: прежде чем новая
// таблица OLD_TO_NEW и новый каталог уедут на прод, они обязаны пройти
// здесь. Нарушение любого инварианта = потеря прогресса у живых игроков
// (звёзды выше потолка, прокачанный навык в несуществующем слоте, битая
// картинка на 30 дней из-за SW-кэша).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { OLD_TO_NEW } = require('../hero-migration');
const heroesConfig = require('../../shared/heroes-config.json');

const TEMPLATES = heroesConfig.heroes;
const BY_ID = Object.fromEntries(TEMPLATES.map((h) => [h.heroId, h]));
// Потолки прогресса, уже достигнутого игроками: новые шаблоны обязаны их
// вместить. 5★ и 4 слота навыков — текущий максимум ростера.
const STAR_CAP_LIVE = 5;
const SKILL_SLOTS_LIVE = 4;

describe('таблица соответствия OLD_TO_NEW', () => {
  it('каждая цель существует в каталоге', () => {
    for (const [oldId, newId] of Object.entries(OLD_TO_NEW)) {
      assert.ok(BY_ID[newId], `${oldId} → ${newId}: цели нет в shared/heroes-config.json`);
    }
  });

  it('звёздный потолок цели не ниже достигнутого игроками', () => {
    for (const [oldId, newId] of Object.entries(OLD_TO_NEW)) {
      const tpl = BY_ID[newId];
      assert.ok(
        (tpl?.maxStars || 0) >= STAR_CAP_LIVE,
        `${oldId} → ${newId}: maxStars ${tpl?.maxStars} < ${STAR_CAP_LIVE} — игрок с прокачанными звёздами потеряет их`,
      );
    }
  });

  it('слотов навыков у цели не меньше, чем прокачано у игроков', () => {
    // Уровни навыков переносятся ПО НОМЕРУ СЛОТА (syncHeroFromTemplate):
    // слот, которого у нового героя нет, стирает вложенные алмазы.
    for (const [oldId, newId] of Object.entries(OLD_TO_NEW)) {
      const tpl = BY_ID[newId];
      assert.ok(
        (tpl?.skills?.length || 0) >= SKILL_SLOTS_LIVE,
        `${oldId} → ${newId}: навыков ${tpl?.skills?.length} < ${SKILL_SLOTS_LIVE} — прокачка слота сгорит`,
      );
    }
  });

  it('у каждого старого id ровно одна цель (нет цепочек и тупиков)', () => {
    for (const [oldId, newId] of Object.entries(OLD_TO_NEW)) {
      assert.ok(!OLD_TO_NEW[newId] || BY_ID[newId], `${oldId}: цель ${newId} — сама легаси (цепочка ремапов)`);
    }
  });
});

describe('ассеты каталога героев (SW кэширует /images на 30 дней)', () => {
  const pub = (p) => path.join(__dirname, '..', '..', 'frontend', 'public', p);
  it('портрет и battle-stance есть у КАЖДОГО героя каталога', () => {
    const missingPortrait = [];
    const missingStance = [];
    for (const h of TEMPLATES) {
      const portraitRel = (h.portrait || `/images/heroes/${h.heroId}.webp`).replace(/^\//, '');
      if (!fs.existsSync(pub(portraitRel))) missingPortrait.push(h.heroId);
      // Путь стойки — из конфига (battleSide, с версией _vN из-за SW-кэша);
      // без него — прямой файл по id.
      const stanceRel = (h.battleSide || `/images/heroes/battle-stance/${h.heroId}.webp`).replace(/^\//, '');
      if (!fs.existsSync(pub(stanceRel))) missingStance.push(h.heroId);
    }
    assert.deepEqual(missingPortrait, [], 'нет портретов');
    assert.deepEqual(missingStance, [], 'нет боевых стоек');
  });
});
