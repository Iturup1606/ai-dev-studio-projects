import React, { useState, useEffect, useRef } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api';
import { fmt } from '../utils/gameFormat';
import { heroDisplayName } from '../utils/heroName';

export default function SeasonFinalePanel({ userId, finale, onUserUpdate }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const mountedRef = useRef(true);
  useEffect(() => () => { mountedRef.current = false; }, []);
  if (!finale?.available) return null;
  const hpPct = finale.maxHp > 0 ? Math.max(0, Math.round(finale.hp / finale.maxHp * 100)) : 0;

  async function attack() {
    if (busy || finale.defeated || finale.attacksLeft <= 0) return;
    setBusy(true); setError('');
    try {
      const data = await api('/api/season/finale/attack', { userId });
      if (!mountedRef.current) return;
      setResult(data);
      onUserUpdate?.(data.user);
    } catch (requestError) {
      if (mountedRef.current) setError(requestError.message);
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  }

  return (
    <section className={`season-finale ${finale.defeated ? 'season-finale--defeated' : ''}`} data-testid="season-finale">
      <div className="season-finale__art" aria-hidden>🐉</div>
      <div className="season-finale__body">
        <h3>{t('finale.title')}</h3>
        <p>{t('finale.subtitle')}</p>
        <div className="season-finale__hp-label"><span>{t('finale.hp')}</span><b>{fmt(finale.hp)} / {fmt(finale.maxHp)}</b></div>
        <div className="season-finale__hp"><span style={{ width: `${hpPct}%` }} /></div>
        <div className="season-finale__actions">
          <span>{t('finale.attacks', { left: finale.attacksLeft, max: finale.attacksMax })}</span>
          <button type="button" className="btn btn-gold btn-tiny" disabled={busy || finale.defeated || finale.attacksLeft <= 0} onClick={attack}>
            {busy ? '…' : t('finale.attack')}
          </button>
        </div>
        {finale.defeated && <strong className="season-finale__victory">✓ {t('finale.defeated')}</strong>}
        {result?.damage > 0 && <p className="season-finale__result">{t('finale.damage', { value: fmt(result.damage) })}</p>}
        {result?.starReward && <p className="season-finale__star">⭐ {t('finale.starReward', { hero: heroDisplayName(t, { templateId: result.starReward.templateId, name: result.starReward.heroName }) })}</p>}
        {error && <p className="season-finale__error">{error}</p>}
      </div>
    </section>
  );
}
