import React, { useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import { fmt, normalizeAppError } from '../utils/gameFormat';
import ResourceIcon from './ResourceIcon';
import { allianceIcon } from '../utils/allianceAssetsV3';
import './AllianceDonateSheet.css';

/**
 * Пополнение казны альянса (1.9.34).
 *
 * Раньше кнопка «Внести ресурсы» молча отправляла ВСЁ, что есть у игрока, —
 * премиум-валюту так трогать нельзя, да и мягкие ресурсы игрок обычно хочет
 * отдать не под ноль. Теперь открывается лист: по строке на ресурс, ползунок
 * доли, свой остаток и вместимость казны.
 *
 * Сервер всё равно режет лишнее по вместимости и по балансу — здесь мы только
 * показываем, сколько реально уйдёт, чтобы клик не был вслепую.
 */

const SOFT = ['gold', 'wood', 'stone', 'iron'];
const STEPS = [0.25, 0.5, 1];

export default function AllianceDonateSheet({ userId, guild, resources, onUpdate, onUserUpdate, onClose }) {
  const { t } = useI18n();
  // 1.9.35 (просьба владельца: «самому записывать, сколько закидывать»):
  // доли остались быстрым способом, но сумму можно набрать руками. amount —
  // источник истины, кнопки долей просто подставляют в него число.
  const [amount, setAmount] = useState(() => Object.fromEntries(SOFT.map((k) => [k, 0])));
  const [crystals, setCrystals] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Снимок внесённого — для экрана успеха (показываем, что и сколько ушло).
  const [done, setDone] = useState(null);

  // Вместимость казны считает сервер (от уровня Сокровищницы) — здесь берём то,
  // что он уже прислал в состоянии альянса, и показываем свободное место.
  const cap = guild?.treasuryCap || null;

  const roomFor = (key) => (cap ? Math.max(0, cap - (guild?.treasury?.[key] || 0)) : Infinity);

  const plan = useMemo(() => {
    const out = {};
    for (const key of SOFT) {
      const have = Math.floor(resources?.[key] || 0);
      out[key] = Math.max(0, Math.min(Math.floor(amount[key] || 0), have, roomFor(key)));
    }
    if (crystals > 0) out.crystals = Math.min(crystals, Math.floor(resources?.crystals || 0));
    return out;
  }, [amount, crystals, resources, guild, cap]);

  const total = Object.entries(plan).reduce((s, [k, v]) => s + (k === 'crystals' ? 0 : v), 0);

  async function submit() {
    if (busy || done) return;
    if (!total && !plan.crystals) {
      setError(t('alliance.donate.nothing'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const data = await api('/api/alliance/treasury/donate', { userId, ...plan });
      if (data.alliance) onUpdate?.(data.alliance);
      if (data.user) onUserUpdate?.(data.user);
      // Успех — экраном в самом листе (1.4с), а не мгновенным закрытием:
      // игрок видит, что внёс и что получил (опыт альянса + звезда активности).
      setDone({ ...plan });
      window.setTimeout(() => onClose?.(), 1400);
    } catch (e) {
      setError(normalizeAppError(e, t));
    }
    setBusy(false);
  }

  return (
    <div className="sheet-overlay" onClick={onClose}>
      <div className="sheet al-don al-don--stage" onClick={(e) => e.stopPropagation()}>
        <h3 className="al-don__title">
          <img src={allianceIcon('treasury')} alt="" aria-hidden />
          {t('alliance.donate.title')}
        </h3>

        {done ? (
          <div className="al-don__success">
            <b className="al-don__success-title">{t('alliance.donate.successTitle')}</b>
            <p className="al-don__success-list">
              {Object.entries(done).filter(([, v]) => v > 0).map(([k, v]) => (
                <span key={k}><ResourceIcon type={k} size="xs" /> {fmt(v)}</span>
              ))}
            </p>
            <em className="al-don__success-note">{t('alliance.donate.successNote')}</em>
          </div>
        ) : (
          <>

        {SOFT.map((key) => {
          const have = Math.floor(resources?.[key] || 0);
          const room = roomFor(key);
          return (
            <div key={key} className="al-don__row al-frame">
              <span className="al-don__res">
                <ResourceIcon type={key} size="sm" />
                <em>{fmt(have)}</em>
              </span>
              {/* Сумму можно набрать руками, а доли — быстрый способ. */}
              <input
                className="al-don__input"
                type="number"
                min={0}
                inputMode="numeric"
                value={amount[key] || 0}
                onChange={(e) => setAmount({ ...amount, [key]: Math.max(0, parseInt(e.target.value, 10) || 0) })}
                aria-label={t(`resources.${key}`)}
              />
              <span className="al-don__steps">
                {STEPS.map((v) => (
                  <button
                    key={v}
                    type="button"
                    className="al-don__step"
                    onClick={() => setAmount({ ...amount, [key]: Math.min(Math.floor(have * v), room) })}
                  >
                    {v === 1 ? t('alliance.donate.all') : `${v * 100}%`}
                  </button>
                ))}
              </span>
              <b className="al-don__amount">{fmt(plan[key] || 0)}</b>
            </div>
          );
        })}

        {/* Алмазы — отдельной строкой и всегда явным числом: премиум не уходит
            «долей от всего», это осознанный вклад. */}
        <div className="al-don__row al-don__row--premium al-frame">
          <span className="al-don__res">
            <ResourceIcon type="crystals" size="sm" />
            <em>{fmt(Math.floor(resources?.crystals || 0))}</em>
          </span>
          <input
            className="al-don__input"
            type="number"
            min={0}
            inputMode="numeric"
            value={crystals}
            onChange={(e) => setCrystals(Math.max(0, parseInt(e.target.value, 10) || 0))}
            aria-label={t('resources.crystals')}
          />
          <span className="al-don__steps">
            {[100, 500].map((v) => (
              <button key={v} type="button" className="al-don__step" onClick={() => setCrystals(v)}>{v}</button>
            ))}
          </span>
          <b className="al-don__amount">{fmt(plan.crystals || 0)}</b>
        </div>

        {error && <p className="al-don__error">{error}</p>}

        <div className="confirm-sheet__actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>{t('common.cancel')}</button>
          <button type="button" className="btn btn-gold" disabled={busy} onClick={submit}>
            {t('alliance.donate.submit')}
          </button>
        </div>
          </>
        )}
      </div>
    </div>
  );
}
