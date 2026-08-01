// Жалоба 01.08: таймер мирового босса «осталось 21:56» стоит на месте, помогает
// только перезаход. Сервер тикает верно (замер на проде: два чтения с
// интервалом 14 с дали ровно −14 с) — экран рисовал константу из ответа и
// перерисовывал её каждую секунду без изменений.
import { describe, it, expect } from 'vitest';
import { liveRemaining, liveWindow, windowCrossed } from './windowClock';

const T0 = 1_785_500_000_000;

describe('liveRemaining', () => {
  it('вычитает прошедшее с момента ответа — часы идут', () => {
    expect(liveRemaining(60_000, T0, T0)).toBe(60_000);
    expect(liveRemaining(60_000, T0, T0 + 1_000)).toBe(59_000);
    expect(liveRemaining(60_000, T0, T0 + 14_000)).toBe(46_000);
  });

  it('не уходит в минус', () => {
    expect(liveRemaining(5_000, T0, T0 + 9_999)).toBe(0);
  });

  it('без метки времени показывает значение как есть (не ломаем экран)', () => {
    expect(liveRemaining(42_000, undefined, T0 + 10_000)).toBe(42_000);
    expect(liveRemaining(42_000, null, T0)).toBe(42_000);
    // 0 — начальное состояние до первого ответа сервера. Если считать его
    // настоящей меткой, из остатка вычтется «время с 1970 года» и таймер
    // покажет 00:00 ещё до загрузки.
    expect(liveRemaining(42_000, 0, T0)).toBe(42_000);
  });

  it('часы клиента «в прошлом» не ускоряют отсчёт', () => {
    expect(liveRemaining(60_000, T0, T0 - 30_000)).toBe(60_000);
  });

  it('мусор на входе не роняет экран', () => {
    expect(liveRemaining(undefined, T0, T0)).toBe(0);
    expect(liveRemaining(null, T0, T0)).toBe(0);
    expect(liveRemaining(-5, T0, T0)).toBe(0);
    expect(liveRemaining('нет', T0, T0)).toBe(0);
  });
});

describe('liveWindow', () => {
  it('оба остатка становятся живыми, остальные поля не трогаются', () => {
    const win = { active: false, index: -1, total: 3, msLeft: 0, msUntilNext: 92_000, attacksLeft: 3 };
    const live = liveWindow(win, T0, T0 + 12_000);
    expect(live.msUntilNext).toBe(80_000);
    expect(live.msLeft).toBe(0);
    expect(live.active).toBe(false);
    expect(live.attacksLeft).toBe(3);
    expect(live.total).toBe(3);
  });

  it('открытое окно: тикает msLeft', () => {
    const win = { active: true, msLeft: 3_600_000, msUntilNext: 0 };
    expect(liveWindow(win, T0, T0 + 600_000).msLeft).toBe(3_000_000);
  });

  it('пустое окно возвращается как есть', () => {
    expect(liveWindow(null, T0, T0)).toBe(null);
    expect(liveWindow(undefined, T0, T0)).toBe(undefined);
  });
});

describe('windowCrossed — когда перезапрашивать состояние', () => {
  it('пока время идёт — не перезапрашиваем', () => {
    const win = { active: true, msLeft: 60_000, msUntilNext: 0 };
    expect(windowCrossed(win, T0, T0 + 59_000)).toBe(false);
  });

  it('окно закрылось — перезапрос', () => {
    const win = { active: true, msLeft: 60_000, msUntilNext: 0 };
    expect(windowCrossed(win, T0, T0 + 60_000)).toBe(true);
    expect(windowCrossed(win, T0, T0 + 61_000)).toBe(true);
  });

  it('окно открылось (дождались msUntilNext) — перезапрос', () => {
    const win = { active: false, msLeft: 0, msUntilNext: 30_000 };
    expect(windowCrossed(win, T0, T0 + 29_000)).toBe(false);
    expect(windowCrossed(win, T0, T0 + 30_000)).toBe(true);
  });

  it('нулевой источник не даёт бесконечных перезапросов', () => {
    // Так выглядит закрытое событие: и msLeft, и msUntilNext нули. Если бы это
    // считалось «истекло», экран дёргал бы сервер каждую секунду.
    expect(windowCrossed({ active: false, msLeft: 0, msUntilNext: 0 }, T0, T0 + 5_000)).toBe(false);
    expect(windowCrossed({ active: true, msLeft: 0, msUntilNext: 0 }, T0, T0 + 5_000)).toBe(false);
    expect(windowCrossed(null, T0, T0)).toBe(false);
  });
});
