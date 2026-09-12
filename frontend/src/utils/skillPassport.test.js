// Жалоба владельца: «навыки как будто одинаковые, пассивки должны быть у
// каждого героя свои». Механики и были разными — на карточку попадали только
// общие прибавки к статам. Здесь сторожим, что карточка показывает саму
// способность и что её числа берутся из таблицы, которую читает бой.
import { describe, it, expect } from 'vitest';
import cfg from '../../../shared/heroes-config.json';
import passivesTable from '../../../shared/passives.json';
import { passiveMechanicChip, skillTaxonomy } from './skillStats';
import { describeSkill } from './skillDescribe';
import ru from '../i18n/locales/ru.js';

const passiveSkills = cfg.heroes
  .map((h) => ({ hero: h, skill: (h.skills || []).find((s) => s.passive) }))
  .filter((x) => x.skill);

describe('паспорт навыка и механика пассивки', () => {
  // 2026-09-12 (решение владельца): особые механики пассивок убраны — пассивка
  // это своя прибавка и бонус через командира (behavior.leaderStat).
  it('у каждого героя пассивка — своя прибавка и бонус через командира', () => {
    expect(passiveSkills.length).toBe(54);
    for (const { hero, skill } of passiveSkills) {
      expect(skill.behavior.passiveId, `${hero.heroId}: у пассивки снова особая механика`).toBeUndefined();
      expect(skill.behavior.leaderStat, `${hero.heroId}: нет бонуса через командира`).toBeTruthy();
    }
  });

  it('пассивки разные — прибавки и бонусы отряду различаются', () => {
    const own = (b) => Object.keys(b).find((k) => /^passive(Atk|Def|Hp|Crit|Spd)$/.test(k));
    const combos = new Set(passiveSkills.map(({ skill }) => `${own(skill.behavior)}>${skill.behavior.leaderStat}`));
    expect(combos.size).toBeGreaterThanOrEqual(5);
  });

  it('числа берутся из таблицы, которую читает бой', () => {
    const lifesteal = passiveMechanicChip({ behavior: { passive: true, passiveId: 'lifesteal' } });
    expect(lifesteal.labelParams.n).toBe(Math.round(passivesTable.passives.lifesteal.pct * 100));
  });

  it('паспорт: тип, школа и цель выводятся из самой механики', () => {
    const passive = skillTaxonomy({ behavior: { passive: true, passiveId: 'thorns' } });
    expect(passive.type).toBe('passive');
    expect(passive.target).toBe('self');

    const aoe = skillTaxonomy({ damagePct: 180, behavior: { aoe: true } }, { role: 'mage' });
    expect(aoe.school).toBe('magic');
    expect(aoe.target).toBe('enemyGroup');

    const heal = skillTaxonomy({ healPct: 12, behavior: { teamHeal: true } });
    expect(heal.school).toBe('heal');
    expect(heal.target).toBe('allyGroup');

    // Все ключи паспорта обязаны иметь текст — иначе на карточке пустой бейдж.
    for (const { hero, skill } of passiveSkills) {
      const tax = skillTaxonomy(skill, { role: (hero.combatRole || '').toLowerCase() });
      expect(ru.skillTax.type[tax.type]).toBeTruthy();
      expect(ru.skillTax.school[tax.school]).toBeTruthy();
      expect(ru.skillTax.target[tax.target]).toBeTruthy();
    }
  });

  // 2026-09-12 (решение владельца): пассивка даёт герою ОДНУ характеристику,
  // а через командира — ДРУГУЮ: командир — всем союзникам, не командир —
  // себе и командиру. Текст пассивки обязан говорить именно это.
  it('текст пассивки: одна характеристика себе, другая — через командира', () => {
    const t = (key, params = {}) => {
      const tpl = key.split('.').reduce((a, k) => a?.[k], ru);
      expect(typeof tpl, `нет текста для ${key}`).toBe('string');
      return tpl.replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? ''));
    };
    const cmdRoles = new Set(['mage', 'cavalry', 'assassin', 'archer']);
    for (const { hero, skill } of passiveSkills) {
      const role = (hero.combatRole || '').toLowerCase();
      const lines = describeSkill({ ...skill, level: 1 }, { t, locale: 'ru', role });
      const ownStat = ru.skillText.stat[Object.keys(skill.behavior).find((k) => /^passive(Atk|Def|Hp|Crit|Spd)$/.test(k))];
      const teamStat = ru.skillText.stat[skill.behavior.leaderStat];
      expect(lines.length, `${hero.heroId}: у пассивки ровно две способности`).toBe(2);
      expect(lines[0], `${hero.heroId}: первая строка — своя характеристика`).toContain(ownStat);
      expect(lines[1]).toContain(teamStat);
      if (cmdRoles.has(role)) {
        expect(lines[1], `${hero.heroId}: строка командира`).toMatch(/^Если герой на месте командира/);
      } else {
        expect(lines[0], `${hero.heroId}: прибавка всему отряду`).toContain('всего отряда');
        expect(lines[1], `${hero.heroId}: себе и командиру`).toContain('себе и командиру');
      }
    }
  });

  it('доли командирской строки — из таблицы, по которой считает бой', () => {
    const lead = passivesTable.leadership;
    expect(lead.commanderShare).toBeGreaterThan(lead.followerShare);
    expect(lead.followerShare).toBeGreaterThan(0);
  });
});
