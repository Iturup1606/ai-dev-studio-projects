// Перки уровней навыка, которым некуда сработать (2.1.x, аудит боя): «−1 ход»
// у навыка с перезарядкой 2 и «+цель» у площадного платят +10% урона. Считают
// это две копии — сервер (combat-engine deadPerkCount) и карточка
// (skillStats skillDeadPerkCount). Здесь сторожим, чтобы они не разошлись:
// расхождение копий формулы — главный источник жалоб «интерфейс врёт».
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { skillDeadPerkCount, skillDeadPerkEffectCount, DEAD_PERK_DAMAGE_BONUS, SKILL_MAX_LEVEL } from './skillStats';

const require = createRequire(import.meta.url);
const engine = require('../../../backend/combat-engine.js');
const skillLevels = require('../../../backend/combat/skill-levels.js');
const { heroes } = require('../../../shared/heroes-config.json');

describe('мёртвые перки навыка', () => {
  it('клиент и сервер держат одну надбавку', () => {
    expect(DEAD_PERK_DAMAGE_BONUS).toBe(engine.DEAD_PERK_DAMAGE_BONUS);
  });

  it('карточка считает мёртвые перки ровно как бой — по всем навыкам каталога', () => {
    for (const hero of heroes) {
      for (const skill of hero.skills || []) {
        for (let lv = 0; lv <= SKILL_MAX_LEVEL; lv += 1) {
          const s = { ...skill, level: lv };
          expect(skillDeadPerkCount(s), `${hero.heroId}/${skill.slot} ур.${lv}`).toBe(engine.deadPerkCount(s));
        }
      }
    }
  });

  // 13.09: навыки БЕЗ урона платят за пустые перки силой эффекта (щит, бафф,
  // контроль, лечение) — чипы карточки обязаны считать их как бой.
  it('пустые перки навыков без урона — карточка как бой', () => {
    for (const hero of heroes) {
      for (const skill of hero.skills || []) {
        for (let lv = 0; lv <= SKILL_MAX_LEVEL; lv += 1) {
          const s = { ...skill, level: lv };
          expect(skillDeadPerkEffectCount(s), `${hero.heroId}/${skill.slot} ур.${lv}`).toBe(skillLevels.deadPerkEffectCount(s));
        }
      }
    }
  });
});
