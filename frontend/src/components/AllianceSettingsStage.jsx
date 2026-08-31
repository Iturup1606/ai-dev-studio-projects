import React, { useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import { normalizeAppError } from '../utils/gameFormat';
import { AllianceEmblem } from './AllianceEmblem';
import { allianceIcon, allianceEmblemArt, ALLIANCE_EMBLEMS, EMBLEM_TINTS, emblemTint } from '../utils/allianceAssetsV3';
import './alliance-theme.css';
import './AllianceSettingsStage.css';

/**
 * «Настройки» альянса — рестайл по эталону mockups/settings.html.
 *
 * Панель идентификации (эмблема, ТЕГ/ЯЗЫК, название; для Магистра — выбор
 * герба и акцента), секция НАБОР (режим вступления сегментом с красной
 * рамкой у активного, минимальный уровень, свободные места), ПРАВА РОЛЕЙ
 * с описаниями и внизу ПОКИНУТЬ (outline) / РАСПУСТИТЬ (danger).
 * Подтверждения выхода и роспуска — прежние.
 *
 * Права проверяет сервер, а не только скрытые кнопки: Магистр видит всё,
 * офицер — только то, что ему разрешено, участник — выход из альянса.
 * Логика прежняя — поменялась только подача.
 */

const ROLE_ROWS = [
  { role: 'magister', icon: 'role-leader' },
  { role: 'officer', icon: 'role-officer' },
  { role: 'recruit', icon: 'role-member' },
];

export default function AllianceSettingsStage({ userId, guild, myRole, onUpdate, onLeave, onOpenMembers }) {
  const { t } = useI18n();
  const isMagister = myRole === 'magister';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [disbandOpen, setDisbandOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [confirmName, setConfirmName] = useState('');
  const [form, setForm] = useState({
    tag: guild.tag || '',
    language: guild.language || 'en',
    joinMode: guild.joinMode || 'open',
    minLordLevel: guild.minLordLevel || 1,
    art: guild.emblem?.art || ALLIANCE_EMBLEMS[0],
    tint: guild.emblem?.tint || 'steel',
  });

  const pending = guild.applications?.length || 0;
  const freeSlots = Math.max(0, (guild.maxMembers || 0) - (guild.memberCount || 0));

  async function save(patch) {
    if (!isMagister) return;
    setBusy(true);
    setError('');
    try {
      const next = { ...form, ...patch };
      setForm(next);
      const data = await api('/api/alliance/settings', {
        userId,
        tag: next.tag,
        language: next.language,
        joinMode: next.joinMode,
        minLordLevel: next.minLordLevel,
        emblem: { art: next.art, tint: next.tint },
      });
      onUpdate(data.alliance);
      setSaved(true);
      setTimeout(() => setSaved(false), 1600);
    } catch (e) {
      setError(normalizeAppError(e, t));
    }
    setBusy(false);
  }

  async function leave() {
    setBusy(true);
    try {
      await api('/api/guild/leave', { userId });
      onLeave?.();
    } catch (e) {
      setError(normalizeAppError(e, t));
    }
    setBusy(false);
  }

  async function disband() {
    setBusy(true);
    setError('');
    try {
      await api('/api/guild/disband', { userId, confirmName });
      onLeave?.();
    } catch (e) {
      setError(normalizeAppError(e, t));
    }
    setBusy(false);
  }

  return (
    <div className="al-set">
      {(error || saved) && (
        <p className={`al-set__msg${error ? ' al-set__msg--error' : ''}`}>{error || t('common.saved')}</p>
      )}

      {/* ── Идентификация: эмблема и поля ТЕГ / ЯЗЫК / название. Для Магистра
          ниже — выбор герба и акцента (правка тут же уходит на сервер). ── */}
      <section className="al-set__identity alt-panel">
        <div className="al-set__emblem">
          <AllianceEmblem emblem={{ ...guild.emblem, art: form.art, tint: form.tint }} size={84} />
        </div>
        <div className="al-set__panel al-set__fields">
          <label className="al-set__field">
            <span className="al-set__field-label">{t('alliance.hq.tagPh')}</span>
            <input
              value={form.tag}
              maxLength={4}
              disabled={!isMagister || busy}
              onChange={(e) => setForm({ ...form, tag: e.target.value.toUpperCase() })}
              onBlur={() => form.tag !== guild.tag && save({})}
            />
          </label>
          <label className="al-set__field">
            <span className="al-set__field-label">{t('alliance.browser.language')}</span>
            <select value={form.language} disabled={!isMagister || busy} onChange={(e) => save({ language: e.target.value })}>
              {['en', 'ru', 'zh'].map((l) => <option key={l} value={l}>{l.toUpperCase()}</option>)}
            </select>
          </label>
          <div className="al-set__field">
            <span className="al-set__field-value">[{form.tag || '—'}] {guild.name}</span>
          </div>
        </div>
      </section>

      {isMagister && (
        <div className="al-set__arts alt-panel">
          <div className="al-set__arts-row">
            {ALLIANCE_EMBLEMS.map((id) => (
              <button
                key={id}
                type="button"
                className={`al-set__art${form.art === id ? ' is-on' : ''}`}
                onClick={() => save({ art: id })}
                aria-label={id}
              >
                <img src={allianceEmblemArt(id)} alt="" aria-hidden style={{ filter: emblemTint(form.tint) }} />
              </button>
            ))}
          </div>
          <div className="al-set__arts-row">
            {Object.keys(EMBLEM_TINTS).map((id) => (
              <button
                key={id}
                type="button"
                className={`al-set__tint${form.tint === id ? ' is-on' : ''}`}
                onClick={() => save({ tint: id })}
              >
                {t(`alliance.browser.tint_${id}`)}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="alt-diamond" aria-hidden />

      {/* ── Набор ── */}
      <h2 className="alt-sectitle">{t('alliance.settings.recruitTitle')}</h2>
      <section className="alt-panel">
        <p className="al-set__label">{t('alliance.browser.joinMode')}</p>
        <div className="al-set__seg">
          {['open', 'application'].map((m) => (
            <button
              key={m}
              type="button"
              className={`al-set__pill${form.joinMode === m ? ' is-on' : ''}`}
              disabled={!isMagister || busy}
              onClick={() => save({ joinMode: m })}
            >
              {t(m === 'open' ? 'alliance.settings.joinOpenShort' : 'alliance.settings.joinAppShort')}
            </button>
          ))}
        </div>
        <div className="al-set__row">
          <span className="al-set__row-label">{t('alliance.browser.minLevel')}</span>
          <span className="al-set__row-value">
            <input
              type="number"
              min={1}
              max={50}
              value={form.minLordLevel}
              disabled={!isMagister || busy}
              onChange={(e) => setForm({ ...form, minLordLevel: parseInt(e.target.value, 10) || 1 })}
              onBlur={() => form.minLordLevel !== guild.minLordLevel && save({})}
            />
          </span>
        </div>
        <div className="al-set__row">
          <span className="al-set__row-label">{t('alliance.settings.freeSlots')}</span>
          <span className="al-set__row-value al-set__row-value--static">{freeSlots} / {guild.maxMembers}</span>
        </div>
      </section>

      <div className="alt-diamond" aria-hidden />

      {/* ── Права ролей ── */}
      <h2 className="alt-sectitle">{t('alliance.settings.rolesTitle')}</h2>
      <section className="alt-panel">
        {ROLE_ROWS.map((row) => (
          <div key={row.role} className="al-set__roleitem">
            <img src={allianceIcon(row.icon)} alt="" aria-hidden className="al-set__role-ico" />
            <div className="al-set__role-body">
              <h4>{t(`alliance.roles.${row.role}`)}</h4>
              <p>{t(`alliance.settings.perm_${row.role}`)}</p>
            </div>
          </div>
        ))}
        {/* Счётчик заявок — кнопка-переход в «Участники», там же их и
            принимают. Раньше это был некликабельный тупик: «Заявок: 3»
            видно, а принять негде. */}
        <button
          type="button"
          className="al-set__roleitem al-set__roleitem--link"
          onClick={() => onOpenMembers?.()}
        >
          <img src={allianceIcon('join-application')} alt="" aria-hidden className="al-set__role-ico" />
          <div className="al-set__role-body">
            <h4>{t('alliance.settings.applications')}</h4>
            <p>
              {t('alliance.settings.pending', { n: pending })}
              {' · '}
              {t(form.joinMode === 'application' ? 'alliance.settings.notifyOn' : 'alliance.settings.notifyOff')}
            </p>
          </div>
        </button>
      </section>

      {/* ── Выход и роспуск ── */}
      <div className="alt-duo">
        <button
          type="button"
          className="al-set__action alt-btn alt-btn--outline"
          disabled={busy}
          onClick={() => setLeaveOpen(true)}
        >
          {t('alliance.leave')}
        </button>
        <button
          type="button"
          className="al-set__action al-set__action--danger alt-btn alt-btn--red"
          disabled={!isMagister || busy}
          onClick={() => setDisbandOpen(true)}
        >
          {t('alliance.settings.disband')}
        </button>
      </div>

      {/* Выход тоже необратим: роль и вклад в альянсе теряются. */}
      {leaveOpen && (
        <div className="sheet-overlay" onClick={() => setLeaveOpen(false)}>
          <div className="sheet confirm-sheet" onClick={(e) => e.stopPropagation()}>
            <h3 className="confirm-sheet__title">{t('alliance.leave')}</h3>
            <p className="confirm-sheet__msg">{t('alliance.members.leaveConfirm')}</p>
            <div className="confirm-sheet__actions">
              <button type="button" className="btn btn-ghost confirm-sheet__cancel" onClick={() => setLeaveOpen(false)}>{t('common.cancel')}</button>
              <button type="button" className="btn confirm-sheet__ok" disabled={busy} onClick={leave}>{t('alliance.leave')}</button>
            </div>
          </div>
        </div>
      )}

      {/* Роспуск необратим, поэтому подтверждение — точным названием альянса. */}
      {disbandOpen && (
        <div className="sheet-overlay" onClick={() => setDisbandOpen(false)}>
          <div className="sheet al-set__disband" onClick={(e) => e.stopPropagation()}>
            <h3 className="confirm-sheet__title">{t('alliance.settings.disband')}</h3>
            <p className="confirm-sheet__msg">{t('alliance.settings.disbandWarn', { name: guild.name })}</p>
            <input
              className="intro-input"
              value={confirmName}
              placeholder={guild.name}
              onChange={(e) => setConfirmName(e.target.value)}
              aria-label={t('alliance.settings.disbandConfirmLabel')}
            />
            <div className="confirm-sheet__actions">
              <button type="button" className="btn btn-ghost" onClick={() => setDisbandOpen(false)}>{t('common.cancel')}</button>
              <button
                type="button"
                className="btn confirm-sheet__ok"
                disabled={busy || confirmName.trim() !== guild.name}
                onClick={disband}
              >
                {t('alliance.settings.disband')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
