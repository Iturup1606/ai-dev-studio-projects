import React, { useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import { fmt, normalizeAppError } from '../utils/gameFormat';
import ResourceIcon from './ResourceIcon';
import NavIcon from './NavIcon';
import { allianceAsset } from '../utils/allianceAssets';
import './AllianceOverviewPanel.css';

/**
 * «Обзор» альянса по макету alliance-ui-pack-v1 (1.9.22).
 *
 * Порядок блоков задан макетом: четыре показателя → «Сегодня» → недельная
 * шкала с тремя сундуками → казна → объявление → две кнопки действий.
 *
 * Чего здесь СОЗНАТЕЛЬНО нет (прямое требование пакета): рейтинга славы и
 * любых таблиц лидеров. Слава показана только как показатель альянса и нигде
 * не тратится — рейтинг живёт в общей вкладке рейтингов игры.
 *
 * Все числа приходят с сервера (/api/guild/mine): показатели — из публичной
 * модели альянса, «Сегодня» — из тех же дневных лимитов, что ограничивают
 * игрока (guild.today), сундуки — из недельной шкалы (guild.activity.chests).
 */

const STAT_CARDS = [
  { key: 'glory', icon: 'overview/overview-glory' },
  { key: 'power', icon: 'overview/overview-power' },
  { key: 'members', icon: 'overview/overview-members' },
  { key: 'level', icon: 'overview/overview-level' },
];

const TODAY_ROWS = [
  { key: 'arena', icon: 'activity/activity-arena' },
  { key: 'boss', icon: 'activity/activity-world-boss' },
  { key: 'help', icon: 'activity/activity-help' },
];

const TREASURY_RES = ['gold', 'wood', 'stone', 'iron'];

export default function AllianceOverviewPanel({
  userId,
  guild,
  canManage = false,
  onUpdate,
  onOpenDonate,
  onOpenQuests,
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [editAnnounce, setEditAnnounce] = useState(false);
  const [draft, setDraft] = useState(guild?.announcement?.text || '');

  const activity = guild?.activity || {};
  const chests = activity.chests || [];
  const stars = activity.totalStars || 0;
  const target = activity.target || 1;
  const pct = Math.max(0, Math.min(100, Math.round((stars / target) * 100)));
  const today = guild?.today || {};

  const statValue = {
    glory: fmt(guild?.gloryXp || 0),
    power: fmt(guild?.totalPower || 0),
    members: `${guild?.memberCount || 0} / ${guild?.maxMembers || 0}`,
    level: String(guild?.level || 1),
  };

  async function claimChest(tierId) {
    if (busy) return;
    setBusy(tierId);
    setError('');
    try {
      const data = await api('/api/alliance/activity/claim', { userId, tierId });
      if (data.alliance) onUpdate?.(data.alliance);
    } catch (e) {
      setError(normalizeAppError(e, t));
    } finally {
      setBusy('');
    }
  }

  async function saveAnnouncement() {
    setBusy('announce');
    setError('');
    try {
      const data = await api('/api/alliance/announcement', { userId, text: draft });
      if (data.alliance) onUpdate?.(data.alliance);
      setEditAnnounce(false);
    } catch (e) {
      setError(normalizeAppError(e, t));
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="al-ov">
      {error && <p className="al-ov__error">{error}</p>}

      <div className="al-ov__stats">
        {STAT_CARDS.map((card) => (
          <div key={card.key} className={`al-ov__stat al-ov__stat--${card.key}`}>
            <NavIcon src={allianceAsset(card.icon)} alt="" className="al-ov__stat-icon" />
            <span className="al-ov__stat-label">{t(`alliance.overview.${card.key}`)}</span>
            <b className="al-ov__stat-value">{statValue[card.key]}</b>
          </div>
        ))}
      </div>

      <section className="al-ov__block">
        <p className="al-ov__block-title">{t('alliance.overview.today')}</p>
        <div className="al-ov__today">
          {TODAY_ROWS.map((row) => {
            const cell = today[row.key] || { used: 0, max: 0 };
            return (
              <div key={row.key} className="al-ov__today-item">
                <NavIcon src={allianceAsset(row.icon)} alt="" className="al-ov__today-icon" />
                <span className="al-ov__today-label">{t(`alliance.overview.today_${row.key}`)}</span>
                <b className="al-ov__today-value">{cell.used} / {cell.max}</b>
              </div>
            );
          })}
        </div>
      </section>

      <section className="al-ov__block">
        <p className="al-ov__block-title">
          {t('alliance.overview.weekActivity')}
          <span className="al-ov__block-count">{stars} / {target}</span>
        </p>
        <div className="al-ov__bar" role="progressbar" aria-valuenow={stars} aria-valuemin={0} aria-valuemax={target}>
          <i style={{ width: `${pct}%` }} />
        </div>
        <div className="al-ov__chests">
          {chests.map((chest) => {
            // Забрать может только офицер или Магистр — сундук падает в общие
            // сундуки альянса, откуда его берёт каждый участник сам.
            const ready = chest.reached && !chest.claimed && canManage;
            return (
              <button
                key={chest.id}
                type="button"
                className={`al-ov__chest${chest.claimed ? ' is-claimed' : ''}${chest.reached ? ' is-ready' : ''}`}
                disabled={!ready || Boolean(busy)}
                onClick={() => claimChest(chest.id)}
              >
                <NavIcon src={allianceAsset(`chests/${chest.icon}`)} alt="" className="al-ov__chest-img" />
                <span className="al-ov__chest-need">{chest.need}</span>
                {chest.claimed && <span className="al-ov__chest-mark" aria-hidden>✓</span>}
              </button>
            );
          })}
        </div>
      </section>

      <section className="al-ov__block">
        <p className="al-ov__block-title">{t('alliance.overview.treasury')}</p>
        <div className="al-ov__treasury">
          {TREASURY_RES.map((res) => (
            <span key={res} className="al-ov__treasury-item">
              <ResourceIcon type={res} size="sm" />
              {fmt(guild?.treasury?.[res] || 0)}
            </span>
          ))}
        </div>
      </section>

      <section className="al-ov__announce">
        <p className="al-ov__block-title">{t('alliance.overview.announcement')}</p>
        {editAnnounce ? (
          <div className="al-ov__announce-edit">
            <textarea
              className="al-ov__announce-input"
              value={draft}
              maxLength={240}
              rows={3}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={t('alliance.overview.announcementPlaceholder')}
            />
            <div className="al-ov__announce-actions">
              <button type="button" className="al-ov__btn al-ov__btn--ghost" onClick={() => { setEditAnnounce(false); setDraft(guild?.announcement?.text || ''); }}>
                {t('common.cancel')}
              </button>
              <button type="button" className="al-ov__btn" disabled={busy === 'announce'} onClick={saveAnnouncement}>
                {t('common.save')}
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="al-ov__announce-text">
              {guild?.announcement?.text || t('alliance.overview.announcementEmpty')}
            </p>
            {canManage && (
              <button type="button" className="al-ov__announce-edit-btn" onClick={() => setEditAnnounce(true)}>
                {t('alliance.overview.announcementEdit')}
              </button>
            )}
          </>
        )}
      </section>

      <div className="al-ov__actions">
        <button type="button" className="al-ov__btn al-ov__btn--wide" onClick={onOpenDonate}>
          {t('alliance.overview.donate')}
        </button>
        <button type="button" className="al-ov__btn al-ov__btn--wide" onClick={onOpenQuests}>
          {t('alliance.overview.quests')}
        </button>
      </div>
    </div>
  );
}
