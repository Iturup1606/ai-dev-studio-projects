// Навыки героев — i18n-ключи в shared/heroes-config.json.
//
// Английские name/desc — канон (иконки, VFX, боевые регулярки завязаны на
// точное совпадение строки). Для показа игроку у каждого навыка обязаны
// быть nameKey/descKey формата heroSkill.<heroId>.<slot>.<field> — их
// подхватывает и фронт (heroSkillText), и боевой лог (skillNameKey в
// combat-engine). Тест сторожит, чтобы новый герой не уехал без ключей.
const test = require('node:test');
const assert = require('node:assert/strict');

const cfg = require('../../shared/heroes-config.json');

test('у каждого навыка каждого героя есть nameKey и descKey канонической формы', () => {
  assert.ok(cfg.heroes.length > 0, 'каталог не пуст');
  let skills = 0;
  for (const h of cfg.heroes) {
    assert.ok(Array.isArray(h.skills) && h.skills.length > 0, `${h.heroId}: нет навыков`);
    for (const s of h.skills) {
      skills += 1;
      assert.equal(s.nameKey, `heroSkill.${h.heroId}.${s.slot}.name`, `${h.heroId}#${s.slot}: nameKey`);
      assert.equal(s.descKey, `heroSkill.${h.heroId}.${s.slot}.desc`, `${h.heroId}#${s.slot}: descKey`);
      // Канонический английский текст на месте — ключи его ДОПОЛНЯЮТ, а не заменяют.
      assert.ok(s.name && s.desc, `${h.heroId}#${s.slot}: исходный name/desc не удалён`);
    }
  }
  // Порог привязан к размеру ростера, а не зашит числом: новый каталог —
  // 49 героев × 4 навыка = 196, прежняя константа 200+ считалась под 56.
  assert.ok(skills >= cfg.heroes.length * 4, `навыков меньше, чем 4 на героя: ${skills}`);
});
