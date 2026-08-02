// Ник привязан к своему аккаунту (1.9.39).
//
// Жалоба владельца: «в браузере нормальное имя, а на телефоне выдаёт имя
// старого аккаунта, хотя я ввёл другой логин и пароль».
//
// Причина была в двух местах сразу:
//  1. Вход менял сессию и id, но локальное состояние ПРОФИЛЯ на устройстве
//     оставалось от прошлого аккаунта.
//  2. Загрузчик игры, увидев у нового профиля автогенерат «Лорд AB12», брал
//     ник из localStorage и ЗАПИСЫВАЛ его на сервер (/api/profile/nick). То
//     есть чужое имя не просто показывалось — оно прилипало к новому аккаунту.
//
// Тесты держат обе стороны: чистку при смене владельца устройства и то, что
// локальный ник действителен только для своего аккаунта.
import { describe, it, expect, beforeEach } from 'vitest';
import { ACCOUNT_KEYS, forgetPreviousAccountState } from '../utils/resetSession';

/** Та же выборка ника, что делает useGameLoader. */
function resolveLocalNick(userId) {
  const owner = String(localStorage.getItem('eradon_nick_uid') || '').trim();
  if (owner && userId && owner !== String(userId)) return '';
  return String(localStorage.getItem('eradon_nick') || '').trim();
}

beforeEach(() => { localStorage.clear(); });

describe('локальный ник принадлежит аккаунту', () => {
  it('свой аккаунт — ник берётся', () => {
    localStorage.setItem('eradon_nick', 'Азамат');
    localStorage.setItem('eradon_nick_uid', 'user_1');
    expect(resolveLocalNick('user_1')).toBe('Азамат');
  });

  it('ЧУЖОЙ аккаунт — ник игнорируется, а не подставляется новому профилю', () => {
    localStorage.setItem('eradon_nick', 'Азамат');
    localStorage.setItem('eradon_nick_uid', 'user_1');
    expect(resolveLocalNick('user_2')).toBe('');
  });

  it('ник без владельца (старые устройства) остаётся рабочим', () => {
    // Мигрируем мягко: на устройствах, где ключа владельца ещё нет, ник
    // продолжает работать — иначе игрок разом потеряет своё имя.
    localStorage.setItem('eradon_nick', 'Азамат');
    expect(resolveLocalNick('user_1')).toBe('Азамат');
  });

  it('без ника ничего не выдумывается', () => {
    localStorage.setItem('eradon_nick_uid', 'user_1');
    expect(resolveLocalNick('user_1')).toBe('');
  });
});

describe('смена аккаунта на устройстве', () => {
  it('состояние профиля прошлого аккаунта стирается', () => {
    localStorage.setItem('eradon_nick', 'Азамат');
    localStorage.setItem('eradon_nick_uid', 'user_1');
    localStorage.setItem('eradon_gender', 'male');
    localStorage.setItem('eradon_squad', '["a","b"]');
    forgetPreviousAccountState();
    expect(localStorage.getItem('eradon_nick')).toBeNull();
    expect(localStorage.getItem('eradon_nick_uid')).toBeNull();
    expect(localStorage.getItem('eradon_gender')).toBeNull();
    expect(localStorage.getItem('eradon_squad')).toBeNull();
  });

  it('авторизацию НЕ трогаем — её только что выдал сервер', () => {
    localStorage.setItem('aob_session', 'token123');
    localStorage.setItem('eradon_canonical_user_id', 'user_2');
    forgetPreviousAccountState();
    expect(localStorage.getItem('aob_session')).toBe('token123');
    expect(localStorage.getItem('eradon_canonical_user_id')).toBe('user_2');
  });

  it('ключ владельца ника входит в список состояния аккаунта', () => {
    expect(ACCOUNT_KEYS).toContain('eradon_nick_uid');
    expect(ACCOUNT_KEYS).toContain('eradon_nick');
  });

  it('настройки устройства переживают смену аккаунта', () => {
    localStorage.setItem('eradon_locale', 'ru');
    localStorage.setItem('aob_sound', '1');
    forgetPreviousAccountState();
    expect(localStorage.getItem('eradon_locale')).toBe('ru');
    expect(localStorage.getItem('aob_sound')).toBe('1');
  });
});
