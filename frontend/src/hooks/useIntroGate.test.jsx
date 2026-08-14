import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';

/**
 * Гейт IntroScreen (fix/tg-intro-flicker): в Telegram WebView localStorage
 * может сбрасываться между сессиями, поэтому там решение о показе формы
 * ввода имени принимает серверный ник из /api/init, а не локальный кэш.
 * Вне Telegram поведение прежнее — localStorage-гейт.
 */
const isTGMock = vi.fn(() => false);
const apiMock = vi.fn();
vi.mock('../platform', () => ({ isTG: () => isTGMock() }));
vi.mock('../utils/api.js', () => ({ api: (...args) => apiMock(...args) }));

import { useIntroGate } from './useIntroGate';
import { isPlaceholderLordName } from '../utils/lordName';

function setup(user) {
  const setUser = vi.fn();
  const setLordNick = vi.fn();
  const utils = renderHook(
    ({ u }) => useIntroGate({ user: u, setUser, setLordNick }),
    { initialProps: { u: user } },
  );
  return { ...utils, setUser, setLordNick };
}

beforeEach(() => {
  localStorage.clear();
  isTGMock.mockReset().mockReturnValue(false);
  apiMock.mockReset();
});

describe('isPlaceholderLordName', () => {
  it('плейсхолдеры и автогенерат — true, настоящие ники — false', () => {
    for (const n of ['', null, undefined, 'лорд', 'Герой', 'hero', 'Player', 'Лорд AB12', 'Лорд 9Z']) {
      expect(isPlaceholderLordName(n)).toBe(true);
    }
    for (const n of ['Азамат', 'Dracula', 'Лорд Вариан', 'xX_Slayer_Xx']) {
      expect(isPlaceholderLordName(n)).toBe(false);
    }
  });
});

describe('useIntroGate вне Telegram (поведение прежнее)', () => {
  it('пустой localStorage — интро показывается', () => {
    const { result } = setup(null);
    expect(result.current.introShown).toBe(false);
  });

  it('ник в localStorage — интро не показывается', () => {
    localStorage.setItem('eradon_nick', 'Азамат');
    const { result } = setup(null);
    expect(result.current.introShown).toBe(true);
  });

  it('серверный ник вне TG на гейт не влияет (эффект выключен)', () => {
    const { result, rerender } = setup(null);
    rerender({ u: { id: 'u1', firstName: 'Лорд AB12' } });
    expect(result.current.introShown).toBe(false); // как решил localStorage
  });

  it('handleIntroEnter пишет localStorage и НЕ ходит на сервер', () => {
    const { result, setLordNick } = setup(null);
    act(() => result.current.handleIntroEnter('Азамат', 'male'));
    expect(result.current.introShown).toBe(true);
    expect(localStorage.getItem('eradon_nick')).toBe('Азамат');
    expect(setLordNick).toHaveBeenCalledWith('Азамат');
    expect(apiMock).not.toHaveBeenCalled();
  });
});

describe('useIntroGate в Telegram', () => {
  beforeEach(() => { isTGMock.mockReturnValue(true); });

  it('до ответа /api/init интро не показывается (pending)', () => {
    const { result } = setup(null);
    expect(result.current.introShown).toBe(true);
  });

  it('плейсхолдер-ник с сервера — интро показывается', () => {
    const { result, rerender } = setup(null);
    rerender({ u: { id: 'tg1', firstName: 'Лорд AB12' } });
    expect(result.current.introShown).toBe(false);
  });

  it('настоящий ник с сервера — интро НЕ показывается даже при пустом localStorage', () => {
    const { result, rerender } = setup(null);
    rerender({ u: { id: 'tg1', firstName: 'Азамат' } });
    expect(result.current.introShown).toBe(true);
  });

  it('localStorage-ник в TG не считается источником истины', () => {
    localStorage.setItem('eradon_nick', 'Азамат');
    const { result, rerender } = setup(null);
    rerender({ u: { id: 'tg1', firstName: 'лорд' } });
    expect(result.current.introShown).toBe(false); // сервер говорит: имени нет
  });

  it('handleIntroEnter фиксирует ник на сервере (/api/profile/nick)', async () => {
    apiMock.mockResolvedValue({ user: { id: 'tg1', firstName: 'Азамат' }, firstName: 'Азамат' });
    const { result, rerender, setUser, setLordNick } = setup(null);
    rerender({ u: { id: 'tg1', firstName: 'Лорд AB12' } });
    expect(result.current.introShown).toBe(false);

    act(() => result.current.handleIntroEnter('Азамат', 'female'));
    expect(result.current.introShown).toBe(true);
    expect(apiMock).toHaveBeenCalledWith('/api/profile/nick', { userId: 'tg1', nick: 'Азамат' });

    await waitFor(() => expect(setUser).toHaveBeenCalled());
    expect(setLordNick).toHaveBeenLastCalledWith('Азамат');
    expect(localStorage.getItem('eradon_nick_uid')).toBe('tg1');
  });

  it('поздний поллинг со старым плейсхолдером интро не переоткрывает', async () => {
    apiMock.mockReturnValue(new Promise(() => {})); // сервер «думает»
    const { result, rerender } = setup(null);
    rerender({ u: { id: 'tg1', firstName: 'Лорд AB12' } });
    expect(result.current.introShown).toBe(false);

    act(() => result.current.handleIntroEnter('Азамат', 'male'));
    expect(result.current.introShown).toBe(true);

    // поллинг привёс профиль, где ник ещё не обновлён
    rerender({ u: { id: 'tg1', firstName: 'Лорд AB12' } });
    expect(result.current.introShown).toBe(true);
  });

  it('сбой /api/profile/nick не роняет вход — интро закрыто, ник локальный', async () => {
    apiMock.mockRejectedValue(new Error('network'));
    const { result, rerender } = setup(null);
    rerender({ u: { id: 'tg1', firstName: 'Лорд AB12' } });
    act(() => result.current.handleIntroEnter('Азамат', 'male'));
    await waitFor(() => expect(apiMock).toHaveBeenCalled());
    expect(result.current.introShown).toBe(true);
    expect(localStorage.getItem('eradon_nick')).toBe('Азамат');
  });
});
