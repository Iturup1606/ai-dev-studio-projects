// Режим просмотра чужого аккаунта (/admin/view/<id>) обязан быть READ-ONLY.
//
// Админ смотрит игру глазами игрока — и ни одно нажатие не должно уйти в его
// профиль. Ловим это на самом низком уровне: в api(), через который идут ВСЕ
// запросы игры. Полного входа в аккаунт нет намеренно — там любое действие
// выглядело бы в аудите как действие самого игрока.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { api, setViewerSnapshot, isViewerMode } from './api';

const SNAPSHOT = { id: 'guest_777', resources: { gold: 900 }, heroes: [{ uid: 'h1' }] };

afterEach(() => {
  setViewerSnapshot(null);
  vi.restoreAllMocks();
});

describe('просмотр чужого аккаунта', () => {
  it('мутирующий запрос не уходит в сеть', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    setViewerSnapshot(SNAPSHOT);
    await expect(api('/api/building/speedup', { userId: 'guest_777', slot: 1 }))
      .rejects.toThrow(/Режим просмотра/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('профиль игрока отдаётся из снимка, тоже без сети', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    setViewerSnapshot(SNAPSHOT);
    await expect(api('/api/user/guest_777')).resolves.toEqual(SNAPSHOT);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('загрузка игры получает профиль вместо обрыва связи', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    setViewerSnapshot(SNAPSHOT);
    // /api/init формально POST, но по смыслу «дай профиль»: без подмены
    // просмотр падал на «Не удалось подключиться к игровому серверу».
    await expect(api('/api/init', { userId: 'guest_777' })).resolves.toEqual({ user: SNAPSHOT });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('личное чтение не уходит в сеть — сессии игрока у админа нет', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    setViewerSnapshot(SNAPSHOT);
    await expect(api('/api/mail/list')).resolves.toEqual({});
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('почта игрока читается из снимка', async () => {
    const mail = { messages: [{ id: 'm1', title: 'Награда' }], summary: { unread: 1 } };
    setViewerSnapshot(SNAPSHOT, mail);
    await expect(api('/api/mail/guest_777')).resolves.toEqual(mail);
    // Без почты в снимке раздел просто пуст — не падает.
    setViewerSnapshot(SNAPSHOT);
    await expect(api('/api/mail/guest_777')).resolves.toEqual({});
  });

  it('снимок снимается — обычная игра работает как раньше', () => {
    setViewerSnapshot(SNAPSHOT);
    expect(isViewerMode()).toBe(true);
    setViewerSnapshot(null);
    expect(isViewerMode()).toBe(false);
  });
});
