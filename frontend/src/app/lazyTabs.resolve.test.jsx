import { describe, it, expect } from 'vitest';
import * as lazyTabs from './lazyTabs';

/**
 * lazyWithRetry встал на путь загрузки ВСЕХ 13 ленивых вкладок. Ошибка в
 * обёртке ломает не одну вкладку, а вход в игру — особенно на
 * BattleAnimationView, где грузится именованный экспорт, а не default.
 *
 * Тесты в lazyWithRetry.test.js работают на моках и такую ошибку не поймают.
 * Здесь фабрики РЕАЛЬНО импортируют свои модули и проверяется, что каждая
 * отдаёт компонент.
 */
const names = Object.keys(lazyTabs);

describe('все ленивые вкладки реально резолвятся', () => {
  it('экспортов ровно 14', () => {
    expect(names).toHaveLength(14);
  });

  it.each(names)('%s грузится и отдаёт компонент', async (name) => {
    const Component = lazyTabs[name];
    expect(Component.$$typeof, `${name} не React.lazy`).toBeDefined();
    // Внутренности React.lazy: _payload._result — фабрика до первого вызова.
    const factory = Component._payload?._result;
    expect(typeof factory, `${name}: нет фабрики загрузки`).toBe('function');
    const mod = await factory();
    expect(mod, `${name}: модуль не загрузился`).toBeTruthy();
    expect(
      typeof mod.default === 'function' || typeof mod.default === 'object',
      `${name}: в модуле нет default-экспорта компонента`,
    ).toBe(true);
  });
});
