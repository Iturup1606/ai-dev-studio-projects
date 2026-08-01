import React, { useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import { normalizeAppError } from '../utils/gameFormat';
import { AllianceEmblem } from './AllianceEmblem';
import { allianceIcon, allianceEmblemArt, ALLIANCE_EMBLEMS, EMBLEM_TINTS } from '../utils/allianceAssetsV3';
import { SETTINGS } from './allianceLayoutV3';
import { useStageBox } from './useStageEditor';
import './AllianceStage.css';
import './AllianceSettingsStage.css';

/**
 * «Настройки» альянса — раскладка по фону settings-fullscreen (V3, 1.9.31).
 *
 * Пятая вкладка заменила чат: переписка альянса живёт в почте. Блоки идут в
 * нарисованные рамки: информация → набор → права ролей → заявки и уведомления →
 * две кнопки внизу.
 *
 * Права проверяет сервер, а не только скрытые кнопки: Магистр видит всё,
 * офицер — только то, что ему разрешено, участник — выход из альянса.
 */

const ROLE_ROWS = [
  { role: 'magister', icon: 'role-leader' },
  { role: 'officer', icon: 'role-officer' },
  { role: 'recruit', icon: 'role-member' },
];

export default function AllianceSettingsStage({ userId, guild, myRole, onUpdate, onLeave }) {
  const { t } = useI18n();
  const { at, tab } = useStageBox();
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
    tint: guild.emblem?.tint || 'crimson',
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
    <>
      {(error || saved) && (
        <p className={`al-set__msg${error ? ' al-set__msg--error' : ''}`}>{error || t('common.saved')}</p>
      )}

      {/* ── Информация: герб, название, тег, язык ── */}
      <div className="al-stage__box al-set__panel" data-edit-key={`${tab}.info`} style={at('info', SETTINGS.info)}>
        <div className="al-set__emblem">
          <AllianceEmblem emblem={{ ...guild.emblem, art: form.art, tint: form.tint }} size={64} />
        </div>
        <div className="al-set__rows">
          <div className="al-set__row">
            <img src={allianceIcon('edit-alliance')} alt="" aria-hidden />
            <b className="al-set__name">[{form.tag || '—'}] {guild.name}</b>
          </div>
          <div className="al-set__row">
            <label className="al-set__field">
              <span>{t('alliance.hq.tagPh')}</span>
              <input
                value={form.tag}
                maxLength={4}
                disabled={!isMagister || busy}
                onChange={(e) => setForm({ ...form, tag: e.target.value.toUpperCase() })}
                onBlur={() => form.tag !== guild.tag && save({})}
              />
            </label>
            <label className="al-set__field">
              <span>{t('alliance.browser.language')}</span>
              <select value={form.language} disabled={!isMagister || busy} onChange={(e) => save({ language: e.target.value })}>
                {['en', 'ru', 'zh'].map((l) => <option key={l} value={l}>{l.toUpperCase()}</option>)}
              </select>
            </label>
          </div>
          {isMagister && (
            <div className="al-set__arts">
              {ALLIANCE_EMBLEMS.map((id) => (
                <button
                  key={id}
                  type="button"
                  className={`al-set__art${form.art === id ? ' is-on' : ''}`}
                  onClick={() => save({ art: id })}
                  aria-label={id}
                >
                  <img src={allianceEmblemArt(id)} alt="" aria-hidden style={{ filter: EMBLEM_TINTS[form.tint] }} />
                </button>
              ))}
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
          )}
        </div>
      </div>

      {/* ── Набор: вход, минимальный уровень, свободные места ── */}
      <div className="al-stage__box al-set__panel" data-edit-key={`${tab}.recruit`} style={at('recruit', SETTINGS.recruit)}>
        <div className="al-set__row">
          <img src={allianceIcon('recruitment-settings')} alt="" aria-hidden />
          <span className="al-set__label">{t('alliance.browser.joinMode')}</span>
          <span className="al-set__control">
            {['open', 'application'].map((m) => (
              <button
                key={m}
                type="button"
                className={`al-set__pill${form.joinMode === m ? ' is-on' : ''}`}
                disabled={!isMagister || busy}
                onClick={() => save({ joinMode: m })}
              >
                <img src={allianceIcon(m === 'open' ? 'open-join' : 'join-application')} alt="" aria-hidden />
                {t(m === 'open' ? 'alliance.browser.joinOpen' : 'alliance.browser.joinApp')}
              </button>
            ))}
          </span>
        </div>
        <div className="al-set__row">
          <img src={allianceIcon('alliance-level')} alt="" aria-hidden />
          <span className="al-set__label">{t('alliance.browser.minLevel')}</span>
          <span className="al-set__control">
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
          <img src={allianceIcon('members-count')} alt="" aria-hidden />
          <span className="al-set__label">{t('alliance.settings.freeSlots')}</span>
          <span className="al-set__control al-set__value">{freeSlots} / {guild.maxMembers}</span>
        </div>
      </div>

      {/* ── Права ролей: у каждой строки свой значок, одинаковых нет ── */}
      <div className="al-stage__box al-set__panel al-set__panel--roles" data-edit-key={`${tab}.roles`} style={at('roles', SETTINGS.roles)}>
        {ROLE_ROWS.map((row) => (
          <div key={row.role} className="al-set__row">
            {/* Значок роли и общий значок прав — разные картинки: пакет прямо
                запрещает одинаковые иконки в строках ролей. */}
            <img src={allianceIcon(row.icon)} alt="" aria-hidden />
            <span className="al-set__label">{t(`alliance.roles.${row.role}`)}</span>
            <span className="al-set__control al-set__perm">{t(`alliance.settings.perm_${row.role}`)}</span>
          </div>
        ))}
      </div>

      {/* ── Заявки и уведомления ── */}
      <div className="al-stage__box al-set__notify" data-edit-key={`${tab}.notify`} style={at('notify', SETTINGS.notify)}>
        <img src={allianceIcon('applications')} alt="" aria-hidden />
        <span>{t('alliance.settings.pending', { n: pending })}</span>
        <img src={allianceIcon('notification')} alt="" aria-hidden />
        <span>{t(form.joinMode === 'application' ? 'alliance.settings.notifyOn' : 'alliance.settings.notifyOff')}</span>
      </div>

      {/* ── Выход и роспуск ── */}
      <button
        type="button"
        className="al-stage__box al-stage__hit al-stage__cta al-set__action"
        data-edit-key={`${tab}.btnLeave`}
        style={at('btnLeave', { left: SETTINGS.buttons.cols[0][0], top: SETTINGS.buttons.top, width: SETTINGS.buttons.cols[0][1], height: SETTINGS.buttons.height })}
        disabled={busy}
        onClick={() => setLeaveOpen(true)}
      >
        <img src={allianceIcon('leave-alliance')} alt="" aria-hidden />
        {t('alliance.leave')}
      </button>
      <button
        type="button"
        className="al-stage__box al-stage__hit al-stage__cta al-set__action al-set__action--danger"
        data-edit-key={`${tab}.btnDisband`}
        style={at('btnDisband', { left: SETTINGS.buttons.cols[1][0], top: SETTINGS.buttons.top, width: SETTINGS.buttons.cols[1][1], height: SETTINGS.buttons.height })}
        disabled={!isMagister || busy}
        onClick={() => setDisbandOpen(true)}
      >
        <img src={allianceIcon('disband-alliance')} alt="" aria-hidden />
        {t('alliance.settings.disband')}
      </button>

      {/* Выход тоже необратим: роль и вклад в альянсе теряются. */}
      {leaveOpen && (
        <div className="sheet-overlay" onClick={() => setLeaveOpen(false)}>
          <div className="sheet confirm-sheet" onClick={(e) => e.stopPropagation()}>
            <h3 className="confirm-sheet__title">{t('alliance.leave')}</h3>
            <p className="confirm-sheet__msg">{t('alliance.members.leaveConfirm')}</p>
            <div className="confirm-sheet__actions">
              <button type="button" className="btn btn-ghost" onClick={() => setLeaveOpen(false)}>{t('common.cancel')}</button>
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
    </>
  );
}
