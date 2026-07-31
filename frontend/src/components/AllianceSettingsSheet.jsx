import React, { useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import { normalizeAppError } from '../utils/gameFormat';
import { EmblemBuilder } from './AllianceEmblem';

/**
 * Настройки альянса (1.9.26) — отдельный лист, а не блок на «Развитии».
 *
 * Владелец: «убери с развития настройки». Раздел развития — про здания и
 * технологии; управление альянсом открывается из «Участников» кнопкой
 * «Управление» и доступно только Магистру.
 */
/**
 * @param {boolean} props.fullscreen — раздел на весь экран (пятая вкладка,
 *   1.9.27) вместо всплывающего листа: владелец просил открывать настройки
 *   полноэкранно, как остальные разделы.
 */
export default function AllianceSettingsSheet({ userId, guild, onUpdate, onClose, fullscreen = false }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    tag: guild.tag || '',
    joinMode: guild.joinMode || 'open',
    minLordLevel: guild.minLordLevel || 1,
    emblem: guild.emblem,
  });

  async function save() {
    setBusy(true);
    setError('');
    try {
      const data = await api('/api/alliance/settings', {
        userId,
        tag: form.tag,
        joinMode: form.joinMode,
        minLordLevel: form.minLordLevel,
        emblem: form.emblem,
      });
      onUpdate(data.alliance);
      onClose();
    } catch (e) {
      setError(normalizeAppError(e, t));
    }
    setBusy(false);
  }

  const body = (
    <>
        <h3 className="confirm-sheet__title">{t('alliance.hq.settings')}</h3>
        <EmblemBuilder emblem={form.emblem} onChange={(e) => setForm({ ...form, emblem: e })} />
        <input
          className="intro-input"
          style={{ marginTop: 8 }}
          placeholder={t('alliance.hq.tagPh')}
          maxLength={4}
          value={form.tag}
          onChange={(ev) => setForm({ ...form, tag: ev.target.value.toUpperCase() })}
        />
        <select
          className="intro-input"
          style={{ marginTop: 8 }}
          value={form.joinMode}
          onChange={(ev) => setForm({ ...form, joinMode: ev.target.value })}
        >
          <option value="open">{t('alliance.browser.joinOpen')}</option>
          <option value="application">{t('alliance.browser.joinApp')}</option>
        </select>
        <input
          className="intro-input"
          style={{ marginTop: 8 }}
          type="number"
          min={1}
          max={50}
          placeholder={t('alliance.hq.minLordPh')}
          value={form.minLordLevel}
          onChange={(ev) => setForm({ ...form, minLordLevel: parseInt(ev.target.value, 10) || 1 })}
        />
        {error && <p className="sheet-error">{error}</p>}
      <div className="confirm-sheet__actions">
        <button type="button" className="btn btn-ghost confirm-sheet__cancel" onClick={onClose}>{t('common.cancel')}</button>
        <button type="button" className="btn confirm-sheet__ok" disabled={busy} onClick={save}>{t('common.save')}</button>
      </div>
    </>
  );

  if (fullscreen) return <div className="alliance-settings-full">{body}</div>;
  return (
    <div className="sheet-overlay" onClick={onClose}>
      <div className="sheet alliance-settings-sheet" onClick={(e) => e.stopPropagation()}>{body}</div>
    </div>
  );
}
