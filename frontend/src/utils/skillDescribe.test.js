import { describe, it, expect } from 'vitest';
import cfg from '../../../shared/heroes-config.json';
import ru from '../i18n/locales/ru.js';
import en from '../i18n/locales/en.js';
import zh from '../i18n/locales/zh.js';
import { describeSkill, describeCooldown, describeNextPerk } from './skillDescribe';

// Текст навыка собирается из механики (заказ владельца по референсу). Тест
// сторожит, что каждый из 216 навыков на трёх языках даёт осмысленный текст:
// без пустых подстановок, «undefined», NaN и незакрытых {шаблонов}.
const tFor = (msgs) => (key, params = {}) => {
  const tpl = key.split('.').reduce((a, k) => a?.[k], msgs);
  if (typeof tpl !== 'string') throw new Error(`нет ключа ${key}`);
  return tpl.replace(/\{(\w+)\}/g, (_, k) => (params[k] === undefined ? `{${k}}` : String(params[k])));
};
const LOCALES = { ru, en, zh };
const skills = cfg.heroes.flatMap((h) => h.skills.map((s) => ({ hero: h, skill: s })));

describe('текст навыка из механики', () => {
  for (const [locale, msgs] of Object.entries(LOCALES)) {
    it(`все навыки дают чистый текст (${locale})`, () => {
      const t = tFor(msgs);
      for (const { hero, skill } of skills) {
        const role = (hero.combatRole || '').toLowerCase();
        for (const level of [1, 5, 10]) {
          const lines = describeSkill({ ...skill, level, rarityMult: 1.2, scope: 'selfOrTeam' }, { t, locale, role });
          const tag = `${hero.heroId}#${skill.slot} ур.${level} (${locale})`;
          expect(lines.length, `${tag}: пустой текст`).toBeGreaterThan(0);
          for (const line of lines) {
            expect(line, tag).not.toMatch(/undefined|NaN|\{\w+\}|null/);
          }
          describeCooldown({ ...skill, level }, { t, locale });
          describeNextPerk({ ...skill, level }, { t });
        }
      }
    });
  }

  it('рост «сейчас → следующий уровень» есть, пока навык не на максимуме', () => {
    const t = tFor(ru);
    const hit = skills.find(({ skill }) => skill.damagePct > 0).skill;
    expect(describeSkill({ ...hit, level: 3 }, { t, locale: 'ru' })[0]).toMatch(/→/);
    expect(describeSkill({ ...hit, level: 10 }, { t, locale: 'ru' })[0]).not.toMatch(/→/);
  });

  it('падежи ходов по-русски', () => {
    const t = tFor(ru);
    const cd = (n) => describeCooldown({ slot: 1, cooldown: n, level: 0 }, { t, locale: 'ru' });
    expect(cd(2)).toBe('КД: 2 хода');
    expect(cd(5)).toBe('КД: 5 ходов');
  });
});
