import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getUserId, setCanonicalUserId, startFreshGuest, getGuestSecret } from './platform';

// The reported bug: an old local guest (Rut) is restored on load before the real
// account (Afina) is resolved. These prove the local-identity priority: once the
// session resolves Afina, getUserId() (used to build the next /api/init) returns
// Afina, and a "reload" never brings Rut back.
const RUT = 'guest_10000001';
const AFINA = 'guest_10000034';

describe('account priority — local identity', () => {
  beforeEach(() => localStorage.clear());

  it('a cached canonical id (Rut) is what the browser would send first', () => {
    localStorage.setItem('age_of_blood_user_id', RUT);
    expect(getUserId()).toBe(RUT);
  });

  it('resolving the real account (Afina) overwrites the stale guest id', () => {
    localStorage.setItem('age_of_blood_user_id', RUT);
    localStorage.setItem('eradon_guest_id', RUT);
    localStorage.setItem('eradon_canonical_user_id', RUT);

    setCanonicalUserId(AFINA); // what loadUser() does with data.user.id from /api/init

    // Simulate a reload: getUserId() now resolves to Afina, never Rut.
    expect(getUserId()).toBe(AFINA);
    expect(localStorage.getItem('age_of_blood_user_id')).toBe(AFINA);
    expect(localStorage.getItem('eradon_guest_id')).toBe(AFINA);
    expect(localStorage.getItem('eradon_canonical_user_id')).toBe(AFINA);
  });

  it('the old playerId is cleared — Rut is not recoverable from identity keys', () => {
    localStorage.setItem('age_of_blood_user_id', RUT);
    localStorage.setItem('eradon_guest_id', RUT);
    setCanonicalUserId(AFINA);
    const identityKeys = ['age_of_blood_user_id', 'eradon_guest_id', 'eradon_canonical_user_id'];
    for (const k of identityKeys) {
      expect(localStorage.getItem(k)).not.toBe(RUT);
    }
  });

  it('Rut and Afina stay distinct — the switch never blends the two ids', () => {
    localStorage.setItem('age_of_blood_user_id', RUT);
    setCanonicalUserId(AFINA);
    expect(getUserId()).not.toBe(RUT);
    expect(getUserId()).toBe(AFINA);
  });
});

describe('startFreshGuest — explicit "play as guest"', () => {
  beforeEach(() => localStorage.clear());

  it('mints a brand-new guest id, makes it canonical, and drops any old secret', () => {
    localStorage.setItem('age_of_blood_user_id', RUT);
    localStorage.setItem('aob_guest_secret', 'old-secret');
    const id = startFreshGuest();
    expect(id).toMatch(/^guest_/);
    expect(id).not.toBe(RUT);
    expect(getUserId()).toBe(id);              // canonical now points at the fresh guest
    expect(getGuestSecret()).toBeNull();        // server will mint a fresh one
  });

  it('never returns the same id twice (a new account each time)', () => {
    expect(startFreshGuest()).not.toBe(startFreshGuest());
  });
});

// initWebApp() и WebApp.disableVerticalSwipes() (Bot API 7.7+).
//
// Свайп вниз на скроллящихся экранах (карта мира и т.п.) внутри Telegram
// перехватывался самим WebView как жест сворачивания — disableVerticalSwipes
// закрывает этот разрыв. initWebApp срабатывает один раз, на module-load,
// поэтому мокаем '@twa-dev/sdk' заново и переимпортируем модуль в каждом
// тесте (vi.resetModules + динамический import) — иначе второй тест увидел
// бы уже проинициализированный (webAppReady=true) модуль из кэша первого.
describe('platform.js — initWebApp вызывает disableVerticalSwipes', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('метод доступен в WebApp — вызывается ровно один раз', async () => {
    const disableVerticalSwipes = vi.fn();
    vi.doMock('@twa-dev/sdk', () => ({
      default: { ready: vi.fn(), expand: vi.fn(), disableVerticalSwipes },
    }));
    await import('./platform');
    expect(disableVerticalSwipes).toHaveBeenCalledTimes(1);
  });

  it('метода нет (клиент Telegram старше Bot API 7.7) — модуль не падает', async () => {
    const ready = vi.fn();
    const expand = vi.fn();
    // Специально без disableVerticalSwipes — как в старых клиентах Telegram.
    vi.doMock('@twa-dev/sdk', () => ({
      default: { ready, expand },
    }));
    await expect(import('./platform')).resolves.toBeTruthy();
    expect(ready).toHaveBeenCalledTimes(1);
    expect(expand).toHaveBeenCalledTimes(1);
  });

  it('вызывается ПОСЛЕ ready/expand', async () => {
    const calls = [];
    vi.doMock('@twa-dev/sdk', () => ({
      default: {
        ready: vi.fn(() => calls.push('ready')),
        expand: vi.fn(() => calls.push('expand')),
        disableVerticalSwipes: vi.fn(() => calls.push('disableVerticalSwipes')),
      },
    }));
    await import('./platform');
    expect(calls.indexOf('ready')).toBeLessThan(calls.indexOf('disableVerticalSwipes'));
    expect(calls.indexOf('expand')).toBeLessThan(calls.indexOf('disableVerticalSwipes'));
  });
});
