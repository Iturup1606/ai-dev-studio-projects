// 1.5.2: новые ключи энергии арены и докупки боёв должны быть во всех локалях.
// Таймер арены показывает сброс дневного пула в полночь UTC (не «+1 через N мин»),
// а confirm докупки PvP-боёв предупреждает о сгорании остатка в полночь.
import { describe, it, expect } from 'vitest';
import ru from './locales/ru';
import en from './locales/en';
import zh from './locales/zh';

const LOCALES = { ru, en, zh };

describe('локали 1.5.2: энергия арены и докупка боёв', () => {
  it('battle.pvp.energyReset есть во всех локалях, врущий energyTimer удалён', () => {
    for (const [lang, dict] of Object.entries(LOCALES)) {
      expect(dict.battle.pvp.energyReset, lang).toBeTruthy();
      expect(dict.battle.pvp.energyReset, lang).toContain('{n}');
      expect(dict.battle.pvp.energyTimer, lang).toBeUndefined();
    }
  });

  it('confirm.buyBattlesMsgPvp (предупреждение о полуночи UTC) есть во всех локалях', () => {
    for (const [lang, dict] of Object.entries(LOCALES)) {
      expect(dict.confirm.buyBattlesMsg, lang).toBeTruthy();
      expect(dict.confirm.buyBattlesMsgPvp, lang).toBeTruthy();
    }
  });
});
