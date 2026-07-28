import React, { useState } from 'react';
import { AllianceEmblem } from './AllianceEmblem';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import { fmt, normalizeAppError } from '../utils/gameFormat';

// Модалка «Benefits»: таблица бонусов по уровням альянса.
// Контракт backend: publicAlliance.benefits = [{level, maxMembers, combatPct, incomePct, current}].
// Fallback: одна строка из текущих полей гильдии, если массива ещё нет.
export function AllianceBenefitsModal({ guild, onClose }) {
  const { t } = useI18n();
  const rows = Array.isArray(guild.benefits) && guild.benefits.length
    ? guild.benefits
    : [{
        level: guild.level,
        maxMembers: guild.maxMembers,
        combatPct: guild.combatBonusPct || 0,
        incomePct: guild.incomeBonusPct || 0,
        current: true,
      }];
  return (
    <div className="sheet-overlay" onClick={onClose}>
      <div className="sheet alliance-benefits-sheet" onClick={(e) => e.stopPropagation()}>
        <h3 className="alliance-benefits-title">{t('alliance.benefits.title')}</h3>
        <div className="alliance-benefits-table" data-testid="benefits-table">
          <div className="alliance-benefits-row alliance-benefits-row--head">
            <span>{t('alliance.benefits.level')}</span>
            <span>{t('alliance.benefits.members')}</span>
            <span>{t('alliance.benefits.combat')}</span>
            <span>{t('alliance.benefits.income')}</span>
          </div>
          {rows.map((row) => (
            <div
              key={row.level}
              className={`alliance-benefits-row ${row.current ? 'alliance-benefits-row--current' : ''}`}
            >
              <span>
                {t('alliance.lvlShort', { n: row.level })}
                {row.current && <em className="alliance-benefits-current"> · {t('alliance.benefits.current')}</em>}
              </span>
              <span>{row.maxMembers ?? '—'}</span>
              <span>{t('alliance.benefits.combatPct', { pct: row.combatPct ?? 0 })}</span>
              <span>{t('alliance.benefits.incomePct', { pct: row.incomePct ?? 0 })}</span>
            </div>
          ))}
        </div>
        <button type="button" className="btn btn-ghost" onClick={onClose}>{t('common.cancel')}</button>
      </div>
    </div>
  );
}

// Прогресс «Звёзды альянса X/90» + клейм сундука Магистром.
// Контракт backend: publicAlliance.activity = { myStars, myToday, totalStars, target, members }.
export function AllianceActivityBar({ userId, guild, isMagister, onUpdate, onUserUpdate }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const activity = guild.activity;
  if (!activity) return null; // backend ещё не отдал активность — блок скрыт
  const target = activity.target || 90;
  const total = activity.totalStars || 0;
  const pct = Math.max(0, Math.min(100, Math.round((total / target) * 100)));
  const canClaim = isMagister && total >= target;

  async function claim() {
    setBusy(true);
    setError('');
    try {
      const data = await api('/api/alliance/activity/claim', { userId });
      if (data.alliance) onUpdate(data.alliance);
      if (data.user) onUserUpdate?.(data.user);
    } catch (e) {
      setError(normalizeAppError(e));
    }
    setBusy(false);
  }

  return (
    <div className="alliance-activity" data-testid="alliance-activity">
      <div className="alliance-activity-head">
        <span>⭐ {t('alliance.activity.progress', { x: total, target })}</span>
        <span className="cds-hint">{t('alliance.activity.myStars', { n: activity.myToday ?? activity.myStars ?? 0 })}</span>
      </div>
      <div className="alliance-activity-track">
        <div className="alliance-activity-fill" style={{ width: `${pct}%` }} />
      </div>
      {canClaim && (
        <button type="button" className="btn btn-gold btn-tiny" disabled={busy} onClick={claim}>
          🎁 {t('alliance.activity.claim')}
        </button>
      )}
      {error && <p className="sheet-error">{error}</p>}
    </div>
  );
}

// Инфо-вид альянса (главная): эмблема-щит, название, XP-бар, строки сводки,
// кнопка Benefits и настройки для Магистра.
export default function AllianceOverview({ userId, guild, isMagister, onOpenSettings, onUpdate, onUserUpdate }) {
  const { t } = useI18n();
  const [benefitsOpen, setBenefitsOpen] = useState(false);

  const xpPct = guild.gloryXpNext
    ? Math.min(100, Math.round((guild.gloryXp / guild.gloryXpNext) * 100))
    : 100;
  const leader = (guild.members || []).find((m) => m.isOwner || m.id === guild.ownerId);

  const rows = [
    { label: t('alliance.info.leader'), value: leader?.firstName || t('alliance.info.unknown') },
    { label: t('alliance.info.language'), value: guild.language || t('alliance.info.unknown') },
    { label: t('alliance.info.membersRow'), value: `${guild.memberCount}/${guild.maxMembers}` },
    { label: t('alliance.info.power'), value: fmt(guild.totalPower) },
    { label: t('alliance.info.rating'), value: guild.ratingPoints != null ? fmt(guild.ratingPoints) : t('alliance.info.unknown') },
    { label: t('alliance.info.activity7d'), value: guild.activity ? `${guild.activity.totalStars || 0}★` : t('alliance.info.unknown') },
    { label: t('alliance.info.minPower'), value: guild.minPower != null ? fmt(guild.minPower) : t('alliance.lvlShort', { n: guild.minLordLevel || 1 }) },
  ];

  return (
    <div className="alliance-overview">
      {benefitsOpen && <AllianceBenefitsModal guild={guild} onClose={() => setBenefitsOpen(false)} />}

      <div className="alliance-overview-head">
        <AllianceEmblem emblem={guild.emblem} size={72} />
        <div className="alliance-overview-title">
          <h2 className="guild-header-name">
            [{guild.tag}] {guild.name}
            <span className="alliance-lvl-badge"> {t('alliance.lvlShort', { n: guild.level })}</span>
          </h2>
          <div className="alliance-xp-bar">
            <div className="alliance-xp-fill" style={{ width: `${xpPct}%` }} />
            <span>{t('alliance.info.xpLine', { level: guild.level, xp: fmt(guild.gloryXp), next: fmt(guild.gloryXpNext) })}</span>
          </div>
        </div>
        <div className="alliance-overview-actions">
          <button type="button" className="btn btn-gold btn-tiny" onClick={() => setBenefitsOpen(true)}>
            {t('alliance.info.benefits')}
          </button>
          {isMagister && (
            <button type="button" className="btn btn-ghost btn-tiny" onClick={onOpenSettings}>
              {t('alliance.info.settings')}
            </button>
          )}
        </div>
      </div>

      <div className="alliance-overview-rows">
        {rows.map((row) => (
          <div key={row.label} className="alliance-overview-row">
            <span>{row.label}</span>
            <strong>{row.value}</strong>
          </div>
        ))}
      </div>

      <AllianceActivityBar
        userId={userId}
        guild={guild}
        isMagister={isMagister}
        onUpdate={onUpdate}
        onUserUpdate={onUserUpdate}
      />
    </div>
  );
}
