// Описание навыка обязано совпадать с тем, что навык ДЕЛАЕТ.
//
// Нашлось на живом примере: у Chronarch of the Void описание «Метеоритной бури»
// во ВСЕХ трёх локалях обещало «накладывает: замедление», а в behavior навыка
// slow не было вовсе — интерфейс врал игроку, и заметить это можно было только
// сравнив текст с поведением вручную. Заодно это ломало и самого героя: его
// пассивка resonance даёт ×1.3 урона по цели с дебаффом, а вешать дебафф было
// нечем, потому что ИИ применяет почти только ульту.
//
// Проверяем по английской локали: это исходный текст, с которого переведены
// остальные, и именно он лежит в heroes-config.json как desc.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const cfg = require('../../shared/heroes-config.json');
const LOCALE = path.join(__dirname, '..', '..', 'frontend', 'src', 'i18n', 'locales', 'en.js');

// Слово в описании → ключ в behavior. Только однозначные: «applies expose»
// может лежать и в mark, поэтому у expose два допустимых ключа.
const STATUS_KEYS = {
  slow: ['slow'], stun: ['stun'], silence: ['silence'], blind: ['blind'],
  freeze: ['freeze'], taunt: ['taunt'], shield: ['shield'], burn: ['burn'],
  bleed: ['bleed'], wither: ['wither'], poison: ['poison'], regen: ['regen'],
  fortify: ['fortify'], evasion: ['evasion'], haste: ['haste'],
  expose: ['expose', 'mark'], curse: ['curse', 'curseOnHit'],
};

function localeSkillDescs() {
  const src = fs.readFileSync(LOCALE, 'utf8');
  const out = {};
  let cur = null;
  for (const line of src.split('\n')) {
    const hero = line.match(/^ {4}([a-z_0-9]+): \{$/);
    if (hero) { cur = hero[1]; out[cur] = {}; continue; }
    const skill = line.match(/^ {6}([1-4]): \{ name: "[^"]*", desc: "([^"]*)" \}/);
    if (skill && cur) out[cur][skill[1]] = skill[2];
  }
  return out;
}

describe('описание навыка ↔ его поведение', () => {
  const descs = localeSkillDescs();

  it('локаль вообще разобралась (иначе тест молча проверял бы пустоту)', () => {
    const heroes = Object.keys(descs).filter((k) => Object.keys(descs[k]).length);
    assert.ok(heroes.length > 40, `разобрано героев: ${heroes.length}`);
  });

  it('всё, что описание обещает наложить, навык действительно накладывает', () => {
    const problems = [];
    for (const hero of cfg.heroes) {
      const loc = descs[hero.heroId];
      if (!loc) continue;
      for (const skill of hero.skills || []) {
        const desc = loc[String(skill.slot)];
        if (!desc) continue;
        const applies = desc.match(/applies ([^.;]*)/i);
        if (!applies) continue;
        for (const raw of applies[1].split(/,| and /)) {
          const word = raw.trim().toLowerCase();
          const key = Object.keys(STATUS_KEYS).find((k) => word.includes(k));
          if (!key) continue;
          const behavior = skill.behavior || {};
          if (!STATUS_KEYS[key].some((k) => behavior[k])) {
            problems.push(`${hero.heroId} слот ${skill.slot}: описание обещает «${word}», в behavior его нет`);
          }
        }
      }
    }
    assert.deepEqual(problems, [], `\n  ${problems.join('\n  ')}\n`);
  });
});
