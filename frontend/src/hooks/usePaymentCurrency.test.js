import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { usePaymentCurrency } from './usePaymentCurrency';
import { CURRENCY_STORAGE_KEY } from '../utils/walletFunds';

/**
 * Логика выбора валюты вынесена из RealShopPanel, чтобы её мог переиспользовать
 * лимит-оффер (там валюта была захардкожена на USDC, и игрок с балансом в SOL
 * не мог купить недельные легендарки).
 *
 * Магазин уже работает и приносит деньги, поэтому здесь закреплено ровно то
 * поведение, которое было до выноса: умный дефолт по балансу, приоритет явного
 * выбора игрока, запоминание между сессиями, и то, что выключенная флагами
 * окружения валюта не может остаться выбранной.
 */
const opts = ({ known = true, usdc = true, sol = true, recommended = 'USDC' } = {}) => ({
  known,
  recommended,
  usdc: { available: usdc, reason: usdc ? 'ok' : 'low_balance' },
  sol: { available: sol, reason: sol ? 'ok' : 'low_balance' },
});

describe('usePaymentCurrency — умный дефолт по балансу', () => {
  beforeEach(() => { localStorage.clear(); });

  it('без запомненного выбора стартует с USDC', () => {
    const { result } = renderHook(() => usePaymentCurrency({ options: null }));
    expect(result.current.currency).toBe('USDC');
    expect(result.current.pinned).toBe(false);
  });

  it('хватает USDC — остаётся USDC', () => {
    const { result } = renderHook(() => usePaymentCurrency({ options: opts({ recommended: 'USDC' }) }));
    expect(result.current.currency).toBe('USDC');
  });

  it('USDC не хватает, SOL хватает — переключает на SOL сам', () => {
    const { result } = renderHook(() => usePaymentCurrency({
      options: opts({ usdc: false, sol: true, recommended: 'SOL' }),
    }));
    expect(result.current.currency).toBe('SOL');
  });

  it('балансы неизвестны (RPC недоступен) — ничего не навязывает', () => {
    const { result } = renderHook(() => usePaymentCurrency({
      options: opts({ known: false, usdc: false, recommended: 'SOL' }),
    }));
    expect(result.current.currency).toBe('USDC');
  });

  it('не хватает нигде — оставляет как есть, обе кнопки остаются игроку', () => {
    const { result } = renderHook(() => usePaymentCurrency({
      options: opts({ usdc: false, sol: false, recommended: null }),
    }));
    expect(result.current.currency).toBe('USDC');
  });
});

describe('usePaymentCurrency — явный выбор игрока сильнее подсказки', () => {
  beforeEach(() => { localStorage.clear(); });

  it('выбор игрока не перебивается умным дефолтом', () => {
    const { result, rerender } = renderHook(
      ({ o }) => usePaymentCurrency({ options: o }),
      { initialProps: { o: opts({ recommended: 'USDC' }) } },
    );
    act(() => { result.current.choose('SOL'); });
    expect(result.current.currency).toBe('SOL');
    expect(result.current.pinned).toBe(true);

    // Подсказка продолжает рекомендовать USDC — выбор игрока обязан устоять.
    rerender({ o: opts({ recommended: 'USDC' }) });
    expect(result.current.currency).toBe('SOL');
  });

  it('но выбор игрока, которым платить НЕЛЬЗЯ, уступает — иначе тупик', () => {
    const { result, rerender } = renderHook(
      ({ o }) => usePaymentCurrency({ options: o }),
      { initialProps: { o: opts() } },
    );
    act(() => { result.current.choose('SOL'); });
    expect(result.current.currency).toBe('SOL');

    rerender({ o: opts({ sol: false, usdc: true, recommended: 'USDC' }) });
    expect(result.current.currency).toBe('USDC');
  });

  it('выбор запоминается между сессиями', () => {
    const first = renderHook(() => usePaymentCurrency({ options: null }));
    act(() => { first.result.current.choose('SOL'); });
    expect(localStorage.getItem(CURRENCY_STORAGE_KEY)).toBe('SOL');

    const second = renderHook(() => usePaymentCurrency({ options: null }));
    expect(second.result.current.currency).toBe('SOL');
    expect(second.result.current.pinned).toBe(true);
  });
});

describe('usePaymentCurrency — валюта, выключенная флагами окружения', () => {
  beforeEach(() => { localStorage.clear(); });

  it('текущая валюта не в списке сервера — переключаемся на доступную', () => {
    const { result } = renderHook(() => usePaymentCurrency({ options: null }));
    expect(result.current.currency).toBe('USDC');
    act(() => { result.current.syncAvailable(['SOL']); });
    expect(result.current.currency).toBe('SOL');
  });

  it('запомненный SOL при выключенном SOL не остаётся выбранным', () => {
    localStorage.setItem(CURRENCY_STORAGE_KEY, 'SOL');
    const { result } = renderHook(() => usePaymentCurrency({ options: null }));
    expect(result.current.currency).toBe('SOL');
    act(() => { result.current.syncAvailable(['USDC']); });
    expect(result.current.currency).toBe('USDC');
  });

  it('пустой список от сервера ничего не ломает', () => {
    const { result } = renderHook(() => usePaymentCurrency({ options: null }));
    act(() => { result.current.syncAvailable([]); });
    act(() => { result.current.syncAvailable(undefined); });
    expect(result.current.currency).toBe('USDC');
  });

  it('умный дефолт не предлагает валюту вне списка', () => {
    const { result } = renderHook(() => usePaymentCurrency({
      options: opts({ usdc: false, sol: true, recommended: 'SOL' }),
      currencies: ['USDC'],
    }));
    expect(result.current.currency).toBe('USDC');
  });
});
