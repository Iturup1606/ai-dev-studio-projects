import React, { useState } from 'react';
import { useI18n } from '../i18n';
import { fmt } from '../app/gameUiShared';

/**
 * Кнопка акции «Бесплатный сброс навыков и экспертизы» (3 попытки на игрока).
 *
 * От платной HeroResetButton отличается: возврат ПОЛНЫЙ (100% 💎), сбрасывает
 * обе лестницы разом, лимит — на игрока и приезжает из user.promos. Сумму
 * возврата заранее не показываем: её считает сервер (реально вложенное), и
 * точное число известно только после операции — экран печатает ответ, а не
 * дублирует формулу (та же дисциплина, что у платного сброса).
 *
 * Подтверждение обязательно: для текущего распределения действие необратимо.
 */
export default function PromoFreeResetButton({ left, disabled = false, onReset }) {
  const { t } = useI18n();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [refunded, setRefunded] = useState(null);

  async function run() {
    setBusy(true);
    setError('');
    try {
      const data = await onReset();
      setRefunded(data?.refund?.crystals || 0);
      setConfirming(false);
    } catch (e) {
      setError(e?.message || t('heroReset.failed'));
    } finally {
      setBusy(false);
    }
  }

  if (refunded != null) {
    return (
      <p className="hero-reset-confirm__text hero-reset-promo__done" data-testid="promo-free-reset-done">
        {t('promoFreeReset.done', { n: fmt(refunded) })}
      </p>
    );
  }

  if (!confirming) {
    return (
      <button
        type="button"
        className="btn btn-small btn-gold hero-reset-btn hero-reset-promo"
        data-testid="promo-free-reset"
        disabled={disabled}
        title={disabled ? t('heroReset.nothing') : undefined}
        onClick={() => { setError(''); setConfirming(true); }}
      >
        {t('promoFreeReset.action', { n: left })}
      </button>
    );
  }

  return (
    <div className="hero-reset-confirm hero-reset-promo__confirm" data-testid="promo-free-reset-confirm">
      <p className="hero-reset-confirm__text">{t('promoFreeReset.confirm')}</p>
      {error && <p className="hero-reset-confirm__error">{error}</p>}
      <div className="hero-reset-confirm__actions">
        <button
          type="button"
          className="btn btn-small btn-gold"
          data-testid="promo-free-reset-yes"
          disabled={busy}
          onClick={run}
        >
          {busy ? '…' : t('heroReset.yes')}
        </button>
        <button
          type="button"
          className="btn btn-small"
          disabled={busy}
          onClick={() => setConfirming(false)}
        >
          {t('heroReset.no')}
        </button>
      </div>
    </div>
  );
}
