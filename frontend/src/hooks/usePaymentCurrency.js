import { useCallback, useEffect, useState } from 'react';
import {
  pickSmartCurrency,
  loadRememberedCurrency,
  saveRememberedCurrency,
} from '../utils/walletFunds';

/**
 * Состояние выбора валюты оплаты (USDC / SOL) — общее для всех экранов покупки.
 *
 * Логика вынесена один-в-один из RealShopPanel (коммит 22bcf2d, «SOL
 * равноправная оплата с умным дефолтом»), чтобы второй экран не получил свою
 * копию правил. Копии серверных и клиентских формул уже трижды расходились с
 * оригиналом (бонусы замка, время стройки, цена улучшения) — здесь тот же риск.
 *
 * Три правила, которые обязаны сохраниться:
 *  1. запомненный выбор игрока — стартовое значение;
 *  2. умный дефолт по балансам подсказывает валюту, но НЕ перебивает явный
 *     выбор игрока (currencyPinned), пока этой валютой реально можно платить;
 *  3. валюта, выключенная флагами окружения, не может остаться выбранной.
 *
 * @returns {{
 *   currency: string, pinned: boolean,
 *   choose: (c: string) => void,
 *   syncAvailable: (list: string[]) => void,
 * }}
 */
export function usePaymentCurrency({ options = null, currencies = ['USDC', 'SOL'] } = {}) {
  const [currency, setCurrency] = useState(() => loadRememberedCurrency() || 'USDC');
  const [pinned, setPinned] = useState(() => !!loadRememberedCurrency());

  /** Явный выбор игрока: запоминаем и больше не перебиваем подсказкой. */
  const choose = useCallback((c) => {
    setCurrency(c);
    setPinned(true);
    saveRememberedCurrency(c);
  }, []);

  /** Список доступных валют пришёл с сервера — текущая обязана быть в нём. */
  const syncAvailable = useCallback((list) => {
    if (!list?.length) return;
    setCurrency((cur) => (list.includes(cur) ? cur : list[0]));
  }, []);

  // Умный дефолт: хватает USDC → USDC; иначе хватает SOL → SOL; не хватает
  // нигде → оставляем как есть (обе кнопки активны, текст объясняет нехватку).
  // Запомненный выбор побеждает подсказку, но только если этой валютой реально
  // можно заплатить — иначе игрок остался бы в тупике на своём же выборе.
  useEffect(() => {
    if (!options?.known) return;
    const next = pickSmartCurrency({
      options,
      remembered: pinned ? currency : null,
      currencies,
    });
    if (next && next !== currency) setCurrency(next);
  }, [pinned, options, currencies, currency]);

  return { currency, pinned, choose, syncAvailable };
}

export default usePaymentCurrency;
