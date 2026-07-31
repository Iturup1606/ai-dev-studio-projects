import React, { useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import { fmt } from '../utils/gameFormat';
import { ALLIANCE_LAYOUT, box } from './allianceLayout';
import { AllianceRoleModal, lastSeenLabel } from './AllianceMembersPanel';
import AllianceSettingsSheet from './AllianceSettingsSheet';
import './AllianceStage.css';
import './AllianceMembersStage.css';

/**
 * «Участники» — точная раскладка по фону alliance-members-bg (1.9.25).
 *
 * Каждая строка состава ложится в свою рамку на фоне: круглая оправа под
 * аватар, щит роли, широкая плашка имени и вклада, круглая кнопка действий.
 * Своих рамок панель не рисует — они уже нарисованы.
 *
 * Состав бывает больше макетных четырёх строк, поэтому список прокручивается
 * ВНУТРИ своей области: сцена от этого не растягивается и остаётся макетом.
 */

const ROLE_ICONS = { magister: '👑', officer: '⭐', veteran: '⚔️', recruit: '🛡️' };
const ONLINE_MS = 5 * 60 * 1000;

/** Подтверждение исключения — отдельным листом поверх сцены. */
function KickSheet({ member, onConfirm, onClose, t }) {
  return (
    <div className="sheet-overlay" onClick={onClose}>
      <div className="sheet confirm-sheet" onClick={(e) => e.stopPropagation()}>
        <h3 className="confirm-sheet__title">{t('alliance.members.kickConfirmTitle')}</h3>
        <p className="confirm-sheet__msg">{t('alliance.members.kickConfirmMsg', { name: member.firstName })}</p>
        <div className="confirm-sheet__actions">
          <button type="button" className="btn btn-ghost confirm-sheet__cancel" onClick={onClose}>{t('common.cancel')}</button>
          <button type="button" className="btn confirm-sheet__ok" onClick={onConfirm}>{t('alliance.members.kick')}</button>
        </div>
      </div>
    </div>
  );
}

export default function AllianceMembersStage({ userId, guild, isMagister, onUpdate, onLeave, onOpenSettings }) {
  const { t } = useI18n();
  const L = ALLIANCE_LAYOUT.MEMBERS;
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [menuFor, setMenuFor] = useState(null);
  const [roleTarget, setRoleTarget] = useState(null);
  const [kickTarget, setKickTarget] = useState(null);
  const [inviteMsg, setInviteMsg] = useState('');
  // Настройки альянса открываются отсюда (1.9.26): на «Развитии» их больше нет.
  const [showSettings, setShowSettings] = useState(false);
  const now = Date.now();

  const activityByUser = useMemo(() => {
    const map = {};
    for (const row of guild.activity?.members || []) map[row.userId] = row;
    return map;
  }, [guild.activity]);

  const isOnline = (m) => now - (activityByUser[m.id]?.lastSeenAt || 0) < ONLINE_MS;
  const members = guild.members || [];
  const counts = {
    all: members.length,
    online: members.filter(isOnline).length,
    officers: members.filter((m) => m.role === 'magister' || m.role === 'officer').length,
  };
  const visible = members.filter((m) => {
    if (filter === 'online' && !isOnline(m)) return false;
    if (filter === 'officers' && m.role !== 'magister' && m.role !== 'officer') return false;
    const q = query.trim().toLowerCase();
    return !q || String(m.firstName || '').toLowerCase().includes(q);
  });

  async function setRole(targetUserId, role) {
    setRoleTarget(null);
    try {
      const data = await api('/api/alliance/role/set', { userId, targetUserId, role });
      onUpdate(data.alliance);
    } catch { /* ignore */ }
  }

  async function kick(targetUserId) {
    setKickTarget(null);
    try {
      const data = await api('/api/guild/kick', { userId, targetUserId });
      if (data.guild) onUpdate(data.guild);
    } catch { /* ignore */ }
  }

  async function invite() {
    const text = t('alliance.members.inviteText', { tag: guild.tag, name: guild.name });
    try {
      await navigator.clipboard?.writeText(text);
      setInviteMsg(t('alliance.members.inviteCopied'));
    } catch {
      setInviteMsg(text);
    }
    setTimeout(() => setInviteMsg(''), 2500);
  }

  async function handleLeave() {
    try {
      await api('/api/guild/leave', { userId });
      onLeave();
    } catch { /* ignore */ }
  }

  return (
    <>
      {roleTarget && (
        <AllianceRoleModal member={roleTarget} t={t} onClose={() => setRoleTarget(null)} onConfirm={(role) => setRole(roleTarget.id, role)} />
      )}
      {kickTarget && (
        <KickSheet member={kickTarget} t={t} onClose={() => setKickTarget(null)} onConfirm={() => kick(kickTarget.id)} />
      )}
      {showSettings && (
        <AllianceSettingsSheet userId={userId} guild={guild} onUpdate={onUpdate} onClose={() => setShowSettings(false)} />
      )}

      <input
        className="al-stage__box al-mems__search"
        style={box(L.search)}
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t('alliance.members.searchPlaceholder')}
        aria-label={t('alliance.members.searchPlaceholder')}
      />

      {['all', 'online', 'officers'].map((id, i) => (
        <button
          key={id}
          type="button"
          className={`al-stage__box al-stage__hit al-mems__filter${filter === id ? ' is-active' : ''}`}
          style={box({ left: L.filters.cols[i][0], top: L.filters.top, width: L.filters.cols[i][1], height: L.filters.height })}
          onClick={() => setFilter(id)}
        >
          {t(`alliance.members.filter_${id}`)} {counts[id]}
        </button>
      ))}

      <div className="al-stage__box al-stage__scroll al-mems__list" style={box(L.list)}>
        {visible.length === 0 && <p className="al-mems__empty">{t('alliance.members.nothingFound')}</p>}
        {visible.map((m) => {
          const act = activityByUser[m.id];
          const weekStars = act?.weekStars ?? act?.stars ?? 0;
          const seen = act?.lastSeenAt ? lastSeenLabel(act.lastSeenAt, now, t) : '';
          const manageable = isMagister && m.id !== guild.ownerId;
          return (
            <div key={m.id} className="al-mems__row">
              <span className="al-mems__avatar">
                {m.firstName?.[0] || '?'}
                <i className={`al-mems__dot${isOnline(m) ? ' is-online' : ''}`} aria-hidden />
              </span>
              <span className="al-mems__shield" aria-hidden>{ROLE_ICONS[m.role] || '🛡️'}</span>
              <span className="al-mems__ident">
                <b className="guild-member-name">{m.firstName}</b>
                <em className="al-mems__role">{m.roleKey ? t(m.roleKey) : (m.roleLabel || m.role)}</em>
              </span>
              <span className="al-mems__contrib">
                <em>{t('alliance.members.weekContribution')}</em>
                <b>{fmt(weekStars)}</b>
                <i>{t('alliance.members.powerShort', { n: fmt(m.power) })}{seen ? ` · ${seen}` : ''}</i>
              </span>
              {manageable ? (
                <span className="al-mems__menu">
                  <button type="button" className="al-mems__menu-btn" aria-label={t('alliance.members.menu')} onClick={() => setMenuFor(menuFor === m.id ? null : m.id)}>⋯</button>
                  {menuFor === m.id && (
                    <span className="al-mems__menu-pop">
                      <button type="button" onClick={() => { setMenuFor(null); setRoleTarget(m); }}>{t('alliance.members.roleTitle')}</button>
                      <button type="button" className="al-mems__menu-kick" onClick={() => { setMenuFor(null); setKickTarget(m); }}>{t('alliance.members.kick')}</button>
                    </span>
                  )}
                </span>
              ) : <span className="al-mems__menu" aria-hidden />}
            </div>
          );
        })}
      </div>

      {inviteMsg && <p className="al-mems__invite-msg">{inviteMsg}</p>}

      <button
        type="button"
        className="al-stage__box al-stage__hit al-stage__cta al-mems__action"
        style={box({ left: L.buttons.cols[0][0], top: L.buttons.top, width: L.buttons.cols[0][1], height: L.buttons.height })}
        onClick={invite}
      >
        {t('alliance.members.invite')}
      </button>
      <button
        type="button"
        className="al-stage__box al-stage__hit al-stage__cta al-mems__action"
        style={box({ left: L.buttons.cols[1][0], top: L.buttons.top, width: L.buttons.cols[1][1], height: L.buttons.height })}
        onClick={() => (isMagister ? setShowSettings(true) : handleLeave())}
      >
        {isMagister ? t('alliance.members.manage') : t('alliance.leave')}
      </button>
    </>
  );
}
