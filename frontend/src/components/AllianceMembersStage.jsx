import React, { useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import { fmt } from '../utils/gameFormat';
import { ALLIANCE_LAYOUT, box } from './allianceLayoutV3';
import { useStageBox } from './useStageEditor';
import { AllianceRoleModal, lastSeenLabel } from './AllianceMembersPanel';
import { allianceIcon } from '../utils/allianceAssetsV3';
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

// Значки ролей — картинки пакета (карта ассетов): корона у магистра,
// командирский шлем у офицера, простой меч у остальных. Эмодзи пакет
// запрещает как функциональные иконки.
const ROLE_ICONS = {
  magister: 'role-leader',
  officer: 'role-officer',
  veteran: 'role-member',
  recruit: 'role-member',
};
const ONLINE_MS = 5 * 60 * 1000;

// Значки трёх фильтров: весь состав, кто в сети, офицеры.
const FILTER_ICONS = { all: 'members-count', online: 'notification', officers: 'role-officer' };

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
  const { at, tab } = useStageBox();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [menuFor, setMenuFor] = useState(null);
  const [roleTarget, setRoleTarget] = useState(null);
  const [kickTarget, setKickTarget] = useState(null);
  // Выход из альянса необратим (роль и вклад теряются), поэтому спрашиваем.
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [inviteMsg, setInviteMsg] = useState('');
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
      {leaveOpen && (
        <div className="sheet-overlay" onClick={() => setLeaveOpen(false)}>
          <div className="sheet confirm-sheet" onClick={(e) => e.stopPropagation()}>
            <h3 className="confirm-sheet__title">{t('alliance.leave')}</h3>
            <p className="confirm-sheet__msg">{t('alliance.members.leaveConfirm')}</p>
            <div className="confirm-sheet__actions">
              <button type="button" className="btn btn-ghost confirm-sheet__cancel" onClick={() => setLeaveOpen(false)}>{t('common.cancel')}</button>
              <button type="button" className="btn confirm-sheet__ok" onClick={handleLeave}>{t('alliance.leave')}</button>
            </div>
          </div>
        </div>
      )}

      <img className="al-stage__box al-mems__search-icon" src={allianceIcon('search')} alt="" aria-hidden style={at('searchIcon', { left: L.search.left + 1.4, top: L.search.top + 0.9, width: 3.4, height: 2.2 })} />
      <input
        className="al-stage__box al-mems__search"
        data-edit-key={`${tab}.search`}
        style={at('search', L.search)}
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t('alliance.members.searchPlaceholder')}
        aria-label={t('alliance.members.searchPlaceholder')}
      />

      {/* Фильтры стоят в трёх маленьких нарисованных квадратах — слова туда не
          влезают, поэтому значок пакета сверху и число под ним. */}
      {['all', 'online', 'officers'].map((id, i) => (
        <button
          key={id}
          type="button"
          className={`al-stage__box al-stage__hit al-mems__filter${filter === id ? ' is-active' : ''}`}
          data-edit-key={`${tab}.filter${i}`}
          style={at(`filter${i}`, { left: L.filters.cols[i][0], top: L.filters.top, width: L.filters.cols[i][1], height: L.filters.height })}
          onClick={() => setFilter(id)}
          title={t(`alliance.members.filter_${id}`)}
          aria-label={`${t(`alliance.members.filter_${id}`)} ${counts[id]}`}
        >
          <img src={allianceIcon(FILTER_ICONS[id])} alt="" aria-hidden />
          <b>{counts[id]}</b>
        </button>
      ))}

      <div className="al-stage__box al-stage__scroll al-mems__list" data-edit-key={`${tab}.list`} style={at('list', L.list)}>
        {visible.length === 0 && <p className="al-mems__empty">{t('alliance.members.nothingFound')}</p>}
        {visible.map((m) => {
          const act = activityByUser[m.id];
          const weekStars = act?.weekStars ?? act?.stars ?? 0;
          const seen = act?.lastSeenAt ? lastSeenLabel(act.lastSeenAt, now, t) : '';
          const manageable = isMagister && m.id !== guild.ownerId;
          return (
            <div key={m.id} className="al-mems__row al-frame">
              <span className="al-mems__avatar" data-edit-key={`${tab}.memberAvatar`} data-edit-inline="" style={at('memberAvatar', undefined)}>
                {m.firstName?.[0] || '?'}
                <i className={`al-mems__dot${isOnline(m) ? ' is-online' : ''}`} aria-hidden />
              </span>
              <img
                className="al-mems__shield"
                src={allianceIcon(ROLE_ICONS[m.role] || 'role-member')}
                alt=""
                aria-hidden
                data-edit-key={`${tab}.memberShield`}
                data-edit-inline=""
                style={at('memberShield', undefined)}
              />
              <span className="al-mems__ident">
                <b className="guild-member-name" data-edit-key={`${tab}.memberName`} data-edit-text="" style={at('memberName', undefined)}>{m.firstName}</b>
                <em className="al-mems__role" data-edit-key={`${tab}.memberRole`} data-edit-text="" style={at('memberRole', undefined)}>{m.roleKey ? t(m.roleKey) : (m.roleLabel || m.role)}</em>
                {/* Слава участника (1.9.32) — из неё складывается рейтинг
                    альянса, поэтому она стоит рядом с мощью. */}
                <em className="al-mems__stats" data-edit-key={`${tab}.memberStats`} data-edit-text="" style={at('memberStats', undefined)}>
                  {t('alliance.members.gloryShort', { n: fmt(m.glory || 0) })}
                  {' · '}{t('alliance.members.powerShort', { n: fmt(m.power) })}
                  {seen ? ` · ${seen}` : ''}
                </em>
              </span>
              <span className="al-mems__contrib" data-edit-key={`${tab}.memberContrib`} data-edit-inline="" style={at('memberContrib', undefined)}>
                <em>
                  <img src={allianceIcon('weekly-contribution')} alt="" aria-hidden className="al-mems__contrib-icon" />
                  {t('alliance.members.weekContribution')}
                </em>
                <b>{fmt(weekStars)}</b>
              </span>
              {manageable ? (
                <span className="al-mems__menu">
                  <button type="button" className="al-mems__menu-btn" aria-label={t('alliance.members.menu')} onClick={() => setMenuFor(menuFor === m.id ? null : m.id)}>
                    <img src={allianceIcon('more-options')} alt="" aria-hidden />
                  </button>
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
        className="al-stage__box al-stage__hit al-frame al-mems__action"
        data-edit-key={`${tab}.btnInvite`}
        style={at('btnInvite', { left: L.buttons.cols[0][0], top: L.buttons.top, width: L.buttons.cols[0][1], height: L.buttons.height })}
        onClick={invite}
      >
        <img src={allianceIcon('invite-member')} alt="" aria-hidden className="al-mems__action-icon" />
        {t('alliance.members.invite')}
      </button>
      <button
        type="button"
        className="al-stage__box al-stage__hit al-frame al-mems__action"
        data-edit-key={`${tab}.btnManage`}
        style={at('btnManage', { left: L.buttons.cols[1][0], top: L.buttons.top, width: L.buttons.cols[1][1], height: L.buttons.height })}
        onClick={() => (isMagister ? onOpenSettings?.() : setLeaveOpen(true))}
      >
        <img src={allianceIcon(isMagister ? 'management' : 'leave-alliance')} alt="" aria-hidden className="al-mems__action-icon" />
        {isMagister ? t('alliance.members.manage') : t('alliance.leave')}
      </button>
    </>
  );
}
