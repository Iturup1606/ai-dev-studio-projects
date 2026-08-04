import React from 'react';
import { useI18n } from '../i18n';
// Классы shop-row__pay* живут в стилях магазина. Компонент тянет их сам, чтобы
// пикер не остался без оформления на экранах, которые магазин не монтируют
// (лимит-оффер), и пережил возможный переход вкладок на lazy-загрузку.
import './RealShopPanel.css';

/** Короткая подпись валюты на кнопке: «SOL ≈0.5440» / «USDC 40». */
export function currencyChipLabel(currency, finalPriceUsd, solUsdPrice) {
  if (currency === 'SOL') {
    return solUsdPrice > 0 && finalPriceUsd > 0
      ? `SOL ≈${(finalPriceUsd / solUsdPrice).toFixed(4)}`
      : 'SOL';
  }
  return `USDC ${finalPriceUsd}`;
}

/**
 * Выбор валюты оплаты у цены товара.
 *
 * Вынесено из RealShopRow без изменения разметки и классов: тот же блок
 * используется теперь и в лимит-оффере, где валюта была захардкожена на USDC и
 * игрок с балансом в SOL не мог купить недельные легендарки.
 *
 * Кнопка валюты, которой не хватает, помечается (--short) и получает подсказку,
 * но НЕ блокируется: запрет живёт на сервере, а здесь игрок должен видеть, что
 * вариант существует, и почему он сейчас не подходит.
 *
 * Возвращает null, когда выбирать не из чего (одна валюта или обработчик не
 * передан) — экран тогда показывает цену как раньше.
 */
export default function CurrencyChoice({
  currency,
  currencies = [],
  onCurrencyChange,
  paymentOptions = null,
  finalPriceUsd,
  solUsdPrice,
}) {
  const { t } = useI18n();
  if (!(currencies.length > 1) || typeof onCurrencyChange !== 'function') return null;

  return (
    <div className="shop-row__pay">
      <span className="shop-row__pay-label">{t('shop.pay.label')}</span>
      <span className="shop-row__pay-opts">
        {currencies.map((c) => {
          const opt = c === 'SOL' ? paymentOptions?.sol : paymentOptions?.usdc;
          const known = !!paymentOptions?.known && opt && opt.reason !== 'unknown';
          const short = known && !opt.available;
          const title = !known
            ? undefined
            : (opt.reason === 'ok'
              ? t('shop.pay.tipOk')
              : (opt.reason === 'no_ata' ? t('shop.pay.tipNoAta') : t('shop.pay.tipLow')));
          return (
            <button
              key={c}
              type="button"
              className={`shop-row__pay-btn${currency === c ? ' shop-row__pay-btn--active' : ''}${short ? ' shop-row__pay-btn--short' : ''}`}
              onClick={() => onCurrencyChange(c)}
              title={title}
              aria-pressed={currency === c}
            >
              {currencyChipLabel(c, finalPriceUsd, solUsdPrice)}
            </button>
          );
        })}
      </span>
    </div>
  );
}
