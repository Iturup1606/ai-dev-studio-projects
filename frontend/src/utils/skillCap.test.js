// Жалоба владельца: «навыки прокачиваются только до 5 уровня».
//
// Потолок разъехался: сервер и шкала урона считают до десяти (economy
// MAX_SKILL_LEVEL = 10, ступени 6/8/10 добавлены вместе с подъёмом потолка), а
// в кнопке апгрейда стояла пятёрка от старой шкалы — купленные ступени были
// недостижимы. Здесь сторожим, чтобы два потолка снова не разошлись.
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { SKILL_MAX_LEVEL } from './skillStats';

const require = createRequire(import.meta.url);
const { MAX_SKILL_LEVEL, skillUpgradeCostOptions } = require('../../../backend/economy.js');

describe('потолок прокачки навыка', () => {
  it('клиент и сервер держат один потолок', () => {
    expect(SKILL_MAX_LEVEL).toBe(MAX_SKILL_LEVEL);
  });

  it('сервер продаёт уровни вплоть до потолка — кнопка не должна гаснуть раньше', () => {
    for (let lv = 0; lv < SKILL_MAX_LEVEL; lv += 1) {
      expect(skillUpgradeCostOptions(lv).maxed, `уровень ${lv} должен продаваться`).toBeFalsy();
    }
    expect(skillUpgradeCostOptions(SKILL_MAX_LEVEL).maxed).toBe(true);
  });
});
