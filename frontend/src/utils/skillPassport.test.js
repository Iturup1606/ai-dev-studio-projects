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
  .map((h) => ({ hero: h, skill: (h.skills || []).find((s) => s.behavior?.passiveId) }))
  .filter((x) => x.skill);

describe('паспорт навыка и механика пассивки', () => {
  it('у каждого героя пассивка описана своей механикой, а не общей прибавкой', () => {
    expect(passiveSkills.length).toBeGreaterThan(40);
    for (const { hero, skill } of passiveSkills) {
      const chip = passiveMechanicChip(skill);
      expect(chip, `${hero.heroId}: механика пассивки не описана`).toBeTruthy();
      const key = chip.labelKey.replace('passiveMech.', '');
      expect(ru.passiveMech[key], `нет русского текста для ${chip.labelKey}`).toBeTruthy();
    }
  });

  it('описания пассивок реально разные — иначе жалоба вернётся', () => {
    const texts = new Set();
    for (const { skill } of passiveSkills) {
      const chip = passiveMechanicChip(skill);
      const tpl = ru.passiveMech[chip.labelKey.replace('passiveMech.', '')];
      texts.add(tpl.replace('{n}', chip.labelParams.n).replace('{t}', chip.labelParams.t ?? ''));
    }
    // 54 героя, 37 разных пассивок — карточка обязана различать хотя бы два
    // десятка формулировок, а не показывать всем одно и то же.
    expect(texts.size).toBeGreaterThanOrEqual(20);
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
      expect(lines[0], `${hero.heroId}: первая строка — своя характеристика`).toContain(ownStat);
      if (cmdRoles.has(role)) {
        expect(lines[1], `${hero.heroId}: строка командира`).toMatch(/^Если герой — командир/);
        expect(lines[1]).toContain(teamStat);
        expect(lines[2], `${hero.heroId}: строка не командира`).toMatch(/^Если герой не командир/);
      } else {
        expect(lines[1], `${hero.heroId}: себе и командиру`).toContain('себе и командиру');
        expect(lines[1]).toContain(teamStat);
      }
    }
  });

  it('доли командирской строки — из таблицы, по которой считает бой', () => {
    const lead = passivesTable.leadership;
    expect(lead.commanderShare).toBeGreaterThan(lead.followerShare);
    expect(lead.followerShare).toBeGreaterThan(0);
  });
});
