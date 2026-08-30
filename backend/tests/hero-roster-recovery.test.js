// БАГ 3: навыки героев сбрасываются к нулю.
//
// Цикл до фикса: remap легаси-id создавал дубликаты templateId → дедуп в
// server.js сокращал ростер (оставляя копию без навыков) → снимок НЕ
// обновлялся → recoverHeroRosterIfNeeded при следующей загрузке видел ростер
// ниже 75% пика и делал ПОЛНУЮ замену user.heroes старым снимком (навыки = 0)
// → CAS сохранял откат → повторялось на каждой загрузке.
//
// Фикс: легальные сжатия (дедуп, fusion) обновляют снимок
// (refreshHeroRosterSnapshot), recovery — merge пропавших вместо полной
// замены, дедуп выбирает копию по прогрессу (звёзды → навыки → уровень).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  migrateUserHeroData,
  recoverHeroRosterIfNeeded,
  refreshHeroRosterSnapshot,
} = require('../hero-migration');

// Минимальный контекст миграции: легаси bronislav/zhdan → новые id каталога.
const ctx = {
  validIds: new Set(['bloodline_militia_spearman', 'ash_village_archer']),
  heroNameById: {
    bloodline_militia_spearman: 'Копейщик ополчения',
    ash_village_archer: 'Лучник пепельной деревни',
  },
  portraitById: {},
  templatesById: {},
};

const hero = (uid, templateId, over = {}) => ({
  uid, templateId, name: templateId, stars: 1, level: 1, skills: [], ...over,
});

describe('БАГ 3: alias-remap сохраняет навыки, повторная миграция — no-op', () => {
  it('4 легаси-героя → 2 templateId, навык level=3 переживает remap', () => {
    const user = {
      id: 'p1',
      heroes: [
        hero('u1', 'bronislav', { skills: [{ slot: 1, level: 3 }] }),
        hero('u2', 'bronislav'),
        hero('u3', 'zhdan'),
        hero('u4', 'zhdan'),
      ],
    };
    migrateUserHeroData(user, ctx);
    assert.deepEqual(
      user.heroes.map((h) => h.templateId).sort(),
      ['ash_village_archer', 'ash_village_archer', 'bloodline_militia_spearman', 'bloodline_militia_spearman'],
      'легаси-id смигрированы в новые (дубликаты возникли — их разрулит дедуп в server.js)',
    );
    const skilled = user.heroes.find((h) => h.uid === 'u1');
    assert.equal(skilled.skills[0].level, 3, 'навык не обнулён миграцией');
    const snapshot = JSON.stringify(user.heroes);
    migrateUserHeroData(user, ctx);
    assert.equal(JSON.stringify(user.heroes), snapshot, 'повторная миграция ничего не меняет');
  });
});

describe('БАГ 3: recovery — merge, а не полная замена снимком', () => {
  it('выживший герой с навыками НЕ затирается, пропавшие добираются из снимка', () => {
    const user = {
      id: 'p2',
      heroes: [hero('u1', 'bloodline_militia_spearman', { level: 20, skills: [{ slot: 1, level: 5 }] })],
      _heroesPeakCount: 4,
      _heroesSnapshot: [
        hero('u1', 'bloodline_militia_spearman'), // старая копия u1 — БЕЗ навыков
        hero('u2', 'bloodline_militia_spearman', { stars: 2 }),
        hero('u3', 'ash_village_archer'),
        hero('u4', 'ash_village_archer'),
      ],
    };
    const survivor = user.heroes[0];
    const recovered = recoverHeroRosterIfNeeded(user, ctx);
    assert.equal(recovered, true, 'ростер ниже 75% пика — recovery сработал');
    assert.equal(user.heroes.length, 4, 'трое пропавших добрались из снимка');
    assert.equal(user.heroes[0], survivor, 'выживший герой остался тем же объектом, не заменён снимком');
    assert.equal(user.heroes[0].skills[0].level, 5, 'прокачка навыков выжившего сохранена');
    assert.equal(user.heroes[0].level, 20, 'уровень выжившего сохранён');
    const u2 = user.heroes.find((h) => h.uid === 'u2');
    assert.equal(u2.stars, 2, 'данные пропавшего героя взяты из снимка');
    assert.equal(user._heroesSnapshot.length, 4, 'снимок обновлён по итоговому ростеру');
    // Повторная загрузка: ростер = пик, recovery больше не срабатывает.
    assert.equal(recoverHeroRosterIfNeeded(user, ctx), false, 'цикл отката остановлен');
  });

  it('recovery не дублирует героев, уже есть в ростере', () => {
    const user = {
      id: 'p3',
      heroes: [hero('u1', 'bloodline_militia_spearman')],
      _heroesPeakCount: 4,
      _heroesSnapshot: [
        hero('u1', 'bloodline_militia_spearman'),
        hero('u2', 'bloodline_militia_spearman'),
        hero('u3', 'ash_village_archer'),
        hero('u4', 'ash_village_archer'),
      ],
    };
    recoverHeroRosterIfNeeded(user, ctx);
    const u1Copies = user.heroes.filter((h) => h.uid === 'u1');
    assert.equal(u1Copies.length, 1, 'герой из ростера не задублирован из снимка');
  });
});

describe('БАГ 3: легальное сжатие (fusion/дедуп) инвалидирует снимок', () => {
  it('после сжигания 2 из 4 + refreshHeroRosterSnapshot recovery НЕ срабатывает', () => {
    const user = {
      id: 'p4',
      heroes: [
        hero('u1', 'bloodline_militia_spearman'),
        hero('u2', 'bloodline_militia_spearman'),
        hero('u3', 'ash_village_archer'),
        hero('u4', 'ash_village_archer'),
      ],
    };
    refreshHeroRosterSnapshot(user);
    // Fusion: сожгли u3 и u4 — легальное сжатие, снимок обновляем тем же вызовом,
    // что ставит server.js после fusion и дедупа.
    const burned = new Set(['u3', 'u4']);
    user.heroes = user.heroes.filter((h) => !burned.has(h.uid));
    refreshHeroRosterSnapshot(user);

    assert.equal(user._heroesPeakCount, 2, 'пик сдвинут на новый размер ростера');
    assert.equal(recoverHeroRosterIfNeeded(user, ctx), false,
      'recovery не принимает легальное сжатие за потерю — сожжённые НЕ возвращаются');
    assert.equal(user.heroes.length, 2);
  });

  it('без refresh снимка recovery бы сработал (контроль условия)', () => {
    const user = {
      id: 'p5',
      heroes: [hero('u1', 'bloodline_militia_spearman')],
      _heroesPeakCount: 4,
      _heroesSnapshot: [hero('u1', 'bloodline_militia_spearman'), hero('u2', 'ash_village_archer'), hero('u3', 'ash_village_archer'), hero('u4', 'ash_village_archer')],
    };
    assert.equal(recoverHeroRosterIfNeeded(user, ctx), true, '1 из 4 < 75% пика — recovery нужен');
  });
});

describe('БАГ 3: связки в server.js (source-check)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

  it('дедуп выбирает копию по прогрессу, включая навыки', () => {
    assert.match(src, /const progressionScore = \(hero\) =>/, 'есть скоринг прогресса');
    assert.match(src, /skillScore[\s\S]{0,200}skills.*level/s, 'навыки входят в скоринг');
    assert.match(src, /progressionScore\(h\) > progressionScore\(kept\)/, 'выбор копии по скорингу');
  });

  it('дедуп НЕ выбрасывает уровни навыков проигравшей копии — мержит в оставшегося', () => {
    // Пара «1★ с прокачанными навыками» vs «2★ без навыков»: скоринг оставит
    // двухзвёздного, но уровни навыков обязаны переехать к нему по слотам —
    // иначе вложенные алмазы сгорали одной картой в рюкзак.
    assert.match(src, /mergeSkillLevels/, 'есть перенос уровней навыков');
    assert.match(src, /Math\.min\(MAX_SKILL_LEVEL, Math\.max/, 'перенос с потолком MAX_SKILL_LEVEL');
  });

  it('дедуп и fusion обновляют снимок ростера', () => {
    const dedupIdx = src.indexOf('дубликаты → рюкзак');
    assert.ok(dedupIdx > 0);
    assert.match(src.slice(dedupIdx, dedupIdx + 500), /refreshHeroRosterSnapshot\(u\)/,
      'после дедупа снимок инвалидируется');
    const fuseIdx = src.indexOf('burnedUids.has(h.uid)');
    assert.ok(fuseIdx > 0);
    assert.match(src.slice(fuseIdx, fuseIdx + 700), /refreshHeroRosterSnapshot\(user\)/,
      'после fusion снимок инвалидируется');
  });
});
