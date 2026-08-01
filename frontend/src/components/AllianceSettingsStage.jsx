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
 * Пятая вкладка заменила чат: переписка альянса живёт в почте. Каждый блок
 * сидит в своей нарисованной рамке: квадрат герба и две строки информации,
 * три строки набора с маленькой рамкой контрола справа, три строки ролей с
 * пустым щитом под значок, строка уведомлений и две кнопки внизу. Своих
 * панелей не рисуем — окантовка уже есть на фоне.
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

      {/* ── Информация: герб в нарисованном квадрате, тег и язык в первой
          строке, выбор герба и акцента — во второй (для Магистра). ── */}
      <div className="al-stage__box al-set__emblem" data-edit-key={`${tab}.infoEmblem`} style={at('infoEmblem', SETTINGS.infoEmblem)}>
        <AllianceEmblem emblem={{ ...guild.emblem, art: form.art, tint: form.tint }} size={64} />
      </div>
      <div className="al-stage__box al-set__panel al-set__inforow" data-edit-key={`${tab}.infoRow1`} style={at('infoRow1', SETTINGS.infoRow1)}>
        <img src={allianceIcon('edit-alliance')} alt="" aria-hidden className="al-set__row-ico" />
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
      <div className="al-stage__box al-set__panel al-set__inforow al-set__inforow--arts" data-edit-key={`${tab}.infoRow2`} style={at('infoRow2', SETTINGS.infoRow2)}>
        {isMagister ? (
          <>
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
          </>
        ) : (
          <b className="al-set__name">[{form.tag || '—'}] {guild.name}</b>
        )}
      </div>

      {/* ── Набор: у каждой строки подпись слева и контрол в маленькой
          рамке справа — как нарисовано на фоне. ── */}
      <div className="al-stage__box al-set__panel al-set__row" data-edit-key={`${tab}.recruit0`} style={at('recruit0', { left: SETTINGS.recruit.left, top: SETTINGS.recruitRows[0].top, width: SETTINGS.recruit.width, height: SETTINGS.recruitRows[0].height })}>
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
              {t(m === 'open' ? 'alliance.settings.joinOpenShort' : 'alliance.settings.joinAppShort')}
            </button>
          ))}
        </span>
        <span className="al-set__frame">
          <img src={allianceIcon(form.joinMode === 'open' ? 'open-join' : 'join-application')} alt="" aria-hidden />
        </span>
      </div>
      <div className="al-stage__box al-set__panel al-set__row" data-edit-key={`${tab}.recruit1`} style={at('recruit1', { left: SETTINGS.recruit.left, top: SETTINGS.recruitRows[1].top, width: SETTINGS.recruit.width, height: SETTINGS.recruitRows[1].height })}>
        <span className="al-set__label">{t('alliance.browser.minLevel')}</span>
        <span className="al-set__frame">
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
      <div className="al-stage__box al-set__panel al-set__row" data-edit-key={`${tab}.recruit2`} style={at('recruit2', { left: SETTINGS.recruit.left, top: SETTINGS.recruitRows[2].top, width: SETTINGS.recruit.width, height: SETTINGS.recruitRows[2].height })}>
        <span className="al-set__label">{t('alliance.settings.freeSlots')}</span>
        <span className="al-set__frame al-set__value">{freeSlots} / {guild.maxMembers}</span>
      </div>

      {/* ── Права ролей: значок роли в нарисованном щите слева, название
          посередине, описание прав — в правой ячейке. ── */}
      {ROLE_ROWS.map((row, i) => (
        <div
          key={row.role}
          className="al-stage__box al-set__panel al-set__row al-set__row--role"
          data-edit-key={`${tab}.role${i}`}
          style={at(`role${i}`, { left: SETTINGS.roles.left, top: SETTINGS.rolesRows[i].top, width: SETTINGS.roles.width, height: SETTINGS.rolesRows[i].height })}
        >
          <img src={allianceIcon(row.icon)} alt="" aria-hidden className="al-set__role-ico" />
          <span className="al-set__label al-set__label--role">{t(`alliance.roles.${row.role}`)}</span>
          <span className="al-set__perm">{t(`alliance.settings.perm_${row.role}`)}</span>
        </div>
      ))}

      {/* ── Заявки и уведомления: текст в длинной ячейке, значок заявок —
          в маленькой рамке справа. ── */}
      <div className="al-stage__box al-set__notify" data-edit-key={`${tab}.notify`} style={at('notify', SETTINGS.notify)}>
        <span className="al-set__notify-text">
          {t('alliance.settings.pending', { n: pending })}
          {' · '}
          {t(form.joinMode === 'application' ? 'alliance.settings.notifyOn' : 'alliance.settings.notifyOff')}
        </span>
        <span className="al-set__frame">
          <img src={allianceIcon('applications')} alt="" aria-hidden />
        </span>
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
    </>
  );
}
