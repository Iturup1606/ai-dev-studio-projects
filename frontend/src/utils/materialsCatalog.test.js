/**
 * Клиентский каталог материалов не должен отставать от серверного (2.0.20).
 *
 * Жалоба владельца: «добавь в панель отправку ядра заточки, их там нет».
 * Причина: ядра и камни заточки жили только на сервере — падали игрокам, но
 * в клиентском каталоге их не было, поэтому они не показывались ни в рюкзаке,
 * ни в админской выдаче. Тест ловит любое такое расхождение впредь.
 */
import { describe, it, expect } from 'vitest';
import { CRAFT_MATERIALS } from './backpackItems';
import { MATERIAL_KEYS } from '../../../backend/craft-config';

describe('каталог материалов', () => {
  it('на клиенте есть каждый материал, который выдаёт сервер', () => {
    const missing = MATERIAL_KEYS.filter((k) => !CRAFT_MATERIALS[k]);
    expect(missing).toEqual([]);
  });

  it('материалы заточки на месте — их отсутствие уже стоило игрокам показа', () => {
    for (const key of ['temper_core', 'crimson_lot', 'oath_seal']) {
      expect(CRAFT_MATERIALS[key]).toBeTruthy();
      expect(CRAFT_MATERIALS[key].name).toBeTruthy();
      expect(CRAFT_MATERIALS[key].icon).toBeTruthy();
    }
  });
});
