// heroSkillText — резолвер отображаемого текста навыка героя.
//
// Канон — английские name/desc конфига (иконки, VFX, регулярки). Перевод
// живёт в локалях по ключам nameKey/descKey; без перевода — фолбэк на
// английский (деградация как до i18n, ключ на экран не выводится).
import { describe, it, expect } from 'vitest';
import { heroSkillText } from './heroSkillText';
import ru from '../i18n/locales/ru';
import en from '../i18n/locales/en';
import cfg from '../../../shared/heroes-config.json';

const tRu = (() => {
  const get = (obj, path) => path.split('.').reduce((o, k) => o?.[k], obj);
  return (key) => get(ru, key) ?? get(en, key) ?? key;
})();

describe('heroSkillText', () => {
  it('резолвит русский текст по nameKey/descKey', () => {
    // Первый герой нового ростера (Velvet Hellblade) и его русский текст из словаря.
    const skill = cfg.heroes[0].skills[0];
    expect(heroSkillText(skill, 'name', tRu)).toBe(ru.heroSkill[cfg.heroes[0].heroId][1].name);
    expect(heroSkillText(skill, 'name', tRu)).toBe('Кровавый взмах');
    // 2.1.x: описания переписаны — у каждого героя своё, без процентов внутри
    // текста (числа считает skillStatChips и они не устаревают). Поэтому
    // сверяем со словарём, а не со словом «урона» из старого шаблона.
    expect(heroSkillText(skill, 'desc', tRu)).toBe(ru.heroSkill[cfg.heroes[0].heroId][1].desc);
    expect(heroSkillText(skill, 'desc', tRu)).not.toMatch(/\d/);
  });

  it('без ключа или без перевода — фолбэк на исходный английский', () => {
    const legacy = { name: 'Legacy Skill', desc: 'Legacy desc.' }; // без ключей
    expect(heroSkillText(legacy, 'name', tRu)).toBe('Legacy Skill');
    expect(heroSkillText(legacy, 'desc', tRu)).toBe('Legacy desc.');
    const withBadKey = { name: 'X', desc: 'Y', nameKey: 'heroSkill.nope.1.name', descKey: 'heroSkill.nope.1.desc' };
    expect(heroSkillText(withBadKey, 'name', tRu)).toBe('X');
  });

  it('без t возвращает исходную строку (серверные/тестовые вызовы)', () => {
    const skill = cfg.heroes[0].skills[0];
    expect(heroSkillText(skill, 'name')).toBe(skill.name);
  });
});

describe('конфиг ↔ локали', () => {
  it('каждый nameKey/descKey из конфига есть и в ru, и в en словарях', () => {
    const misses = [];
    for (const h of cfg.heroes) {
      for (const s of h.skills) {
        const r = ru.heroSkill?.[h.heroId]?.[s.slot];
        const e = en.heroSkill?.[h.heroId]?.[s.slot];
        if (!r?.name || !r?.desc) misses.push(`ru:${h.heroId}#${s.slot}`);
        if (!e?.name || !e?.desc) misses.push(`en:${h.heroId}#${s.slot}`);
      }
    }
    expect(misses).toEqual([]);
  });

  it('en-словарь совпадает с каноническим английским конфига', () => {
    const diffs = [];
    for (const h of cfg.heroes) {
      for (const s of h.skills) {
        const e = en.heroSkill?.[h.heroId]?.[s.slot];
        if (e?.name !== s.name || e?.desc !== s.desc) diffs.push(`${h.heroId}#${s.slot}`);
      }
    }
    expect(diffs).toEqual([]);
  });
});
