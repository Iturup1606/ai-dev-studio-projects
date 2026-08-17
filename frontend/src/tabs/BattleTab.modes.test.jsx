/**
 * Арена и режимы боя: контракт (2.0.20).
 *
 * Раздел был без тестов, хотя именно через него идут все бои игрока. Тест
 * сторожит то, что ломалось: набор режимов, замок арены до нужного уровня
 * лорда и покупка попыток — их пропажа означает, что игрок не может ни
 * подраться, ни докупить бои, а заметно это только в проде.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const src = fs.readFileSync(path.join(__dirname, 'BattleTab.jsx'), 'utf8');

describe('режимы боя', () => {
  it('арена, башня, монстры и мир на месте', () => {
    for (const mode of ['pvp', 'tower', 'monsters', 'world']) {
      expect(src).toMatch(new RegExp(`battleMode === '${mode}'`));
    }
  });

  it('арена закрыта до нужного уровня лорда, а не открыта всем', () => {
    // Замок ставился намеренно: на низком уровне игроку нечем драться, и
    // арена превращалась в череду поражений.
    expect(src).toMatch(/pvpLordLocked/);
    expect(src).toMatch(/if \(!pvpLordLocked\) onChange\('pvp'\)/);
  });

  it('попытки можно докупить в арене и башне', () => {
    expect(src).toMatch(/onBuyBattles\('pvp'\)/);
    expect(src).toMatch(/onBuyBattles\?\.? *\(?'tower'|onBuyBattles\('tower'\)/);
  });
});

describe('история боёв арены', () => {
  it('панель истории существует и получает журнал', () => {
    expect(src).toMatch(/export function PvpHistoryPanel\(\{ pvpLog/);
  });
});
