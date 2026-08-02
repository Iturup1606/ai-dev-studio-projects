// Защита от отката профиля (1.9.39).
//
// Жалоба владельца: «данные меняются на новые, а потом снова откатываются на
// старые в клиенте; на сервере уже всё ок. Таймер постоянно сбрасывается по
// той же причине».
//
// Гонка: поллинг /api/user/:id уходит на сервер, игрок успевает совершить
// действие, ответ действия применяется, и ТОЛЬКО ПОТОМ возвращается ответ
// поллинга — снятый ещё до действия. Он затирал свежее состояние старым.
// Игрок после этого просил бой на этаже, который сервер уже засчитал, и
// получал «invalid or locked tower floor».
import { describe, it, expect, vi } from 'vitest';
import { applyUserUpdate, guardedUserSetter } from './applyUserUpdate';

const u = (updatedAt, extra = {}) => ({ id: 'p1', updatedAt, ...extra });

describe('какой профиль побеждает', () => {
  it('свежий ответ применяется', () => {
    expect(applyUserUpdate(u(100), u(200)).updatedAt).toBe(200);
  });

  it('УСТАРЕВШИЙ ответ отбрасывается — это и есть откат', () => {
    const prev = u(200, { towerFloor: 44 });
    const stale = u(100, { towerFloor: 43 });
    expect(applyUserUpdate(prev, stale)).toBe(prev);
    expect(applyUserUpdate(prev, stale).towerFloor).toBe(44);
  });

  it('ровесник применяется — данные могли измениться в ту же миллисекунду', () => {
    expect(applyUserUpdate(u(200, { gold: 1 }), u(200, { gold: 2 })).gold).toBe(2);
  });

  it('первый профиль применяется всегда', () => {
    expect(applyUserUpdate(null, u(100)).updatedAt).toBe(100);
  });

  it('сброс в null проходит — это выход из аккаунта', () => {
    expect(applyUserUpdate(u(100), null)).toBeNull();
  });

  it('без меток ведём себя как раньше и применяем', () => {
    const prev = { id: 'p1', gold: 1 };
    const next = { id: 'p1', gold: 2 };
    expect(applyUserUpdate(prev, next)).toBe(next);
    expect(applyUserUpdate(u(500), { id: 'p1', gold: 9 }).gold).toBe(9);
  });

  it('смена аккаунта не блокируется метками', () => {
    // У другого игрока свои updatedAt — сравнивать их бессмысленно, иначе
    // вход под вторым аккаунтом мог бы не примениться.
    const prev = { id: 'p1', updatedAt: 900 };
    const other = { id: 'p2', updatedAt: 100 };
    expect(applyUserUpdate(prev, other)).toBe(other);
  });

  it('битые метки не блокируют обновление', () => {
    expect(applyUserUpdate(u(200), u(NaN, { gold: 5 })).gold).toBe(5);
    expect(applyUserUpdate(u(200), u(-1, { gold: 6 })).gold).toBe(6);
  });
});

describe('обёртка над setState', () => {
  it('устаревший ответ поллинга не откатывает бой', () => {
    let state = u(200, { towerFloor: 44 });
    const setState = vi.fn((fn) => { state = fn(state); });
    const setUser = guardedUserSetter(setState);
    setUser(u(100, { towerFloor: 43 })); // ответ поллинга, снятый до боя
    expect(state.towerFloor).toBe(44);
  });

  it('функциональная форма работает как прежде', () => {
    let state = u(100, { gold: 1 });
    const setState = vi.fn((fn) => { state = fn(state); });
    const setUser = guardedUserSetter(setState);
    setUser((prev) => ({ ...prev, updatedAt: 300, gold: prev.gold + 1 }));
    expect(state.gold).toBe(2);
    expect(state.updatedAt).toBe(300);
  });

  it('дедуп поллинга (вернули prev) не ломается', () => {
    const prev = u(100);
    let state = prev;
    const setState = vi.fn((fn) => { state = fn(state); });
    guardedUserSetter(setState)((p) => p);
    expect(state).toBe(prev);
  });
});
