import React, { useState } from 'react';
import { useI18n } from '../i18n';
import { RES_ICON_PATHS, fmt } from '../app/gameUiShared';

/**
 * Кнопка сброса прокачки героя (1.9.87): уровни, навыки, улучшения.
 *
 * Зачем сброс вообще: на рынок пускают только чистого героя, без отката
 * прокачанный становился бы непродаваемым навсегда.
 *
 * Сумма возврата НЕ считается здесь. Сервер присылает её в `hero.reset` —
 * ровно по тем же формулам, по которым списывал, вместе со скидками замка и
 * исследований. Копия формулы на клиенте в этом проекте уже приводила к тому,
 * что экран обещал одно, а начислялось другое.
 *
 * Подтверждение обязательно: действие необратимое и стоит четверть вложенного.
 */
export default function HeroResetButton({ what, refund, disabled = false, onReset }) {
  const { t } = useI18n();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Что реально вернётся: ресурсы с нулём не показываем — они только шумят.
  const parts = Object.entries(refund || {}).filter(([, v]) => Number(v) > 0);
  const nothing = parts.length === 0;

  async function run() {
    setBusy(true);
    setError('');
    try {
      await onReset(what);
      setConfirming(false);
    } catch (e) {
      setError(e?.message || t('heroReset.failed'));
    } finally {
      setBusy(false);
    }
  }

  if (!confirming) {
    return (
      <button
        type="button"
        className="btn btn-small hero-reset-btn"
        data-testid={`hero-reset-${what}`}
        disabled={disabled || nothing}
        title={nothing ? t('heroReset.nothing') : undefined}
        onClick={() => { setError(''); setConfirming(true); }}
      >
        {t(`heroReset.action.${what}`)}
      </button>
    );
  }

  return (
    <div className="hero-reset-confirm" data-testid={`hero-reset-confirm-${what}`}>
      <p className="hero-reset-confirm__text">
        {t('heroReset.confirm')}
        {' '}
        <span className="hero-reset-confirm__gain">
          {parts.map(([res, amount]) => (
            <span key={res} className="hero-reset-confirm__res">
              <img src={RES_ICON_PATHS[res]} alt="" className="hero-cost-icon" />
              {fmt(amount)}
            </span>
          ))}
        </span>
      </p>
      {error && <p className="hero-reset-confirm__error">{error}</p>}
      <div className="hero-reset-confirm__actions">
        <button
          type="button"
          className="btn btn-small btn-gold"
          data-testid={`hero-reset-yes-${what}`}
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
