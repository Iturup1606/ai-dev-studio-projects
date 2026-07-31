import React, { useState, useMemo } from 'react';
import ResourceIcon from './ResourceIcon';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import { fmt } from '../utils/gameFormat';

const ROLE_CLASS = {
  magister: 'alliance-role--magister',
  officer: 'alliance-role--officer',
  veteran: 'alliance-role--veteran',
  recruit: 'alliance-role--recruit',
};

// Иконки ролей в стиле RAID (Clan Leader/Deputy/Lieutenant/Soldier → наши роли).
const ROLE_ICONS = { magister: '👑', officer: '⭐', veteran: '⚔️', recruit: '🛡️' };
const ASSIGNABLE_ROLES = ['officer', 'veteran', 'recruit'];

// Подпись «в игре / был N назад» по lastSeenAt.
export function lastSeenLabel(ts, now, t) {
  if (!ts) return '';
  const diffMin = Math.floor((now - ts) / 60000);
  if (diffMin < 2) return t('alliance.members.online');
  if (diffMin < 60) return t('alliance.members.lastSeenM', { m: diffMin });
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return t('alliance.members.lastSeenH', { h: diffH });
  return t('alliance.members.lastSeenD', { d: Math.floor(diffH / 24) });
}

// Звёзды активности за сегодня: ★☆☆ … ★★★ (до 3).
export function starsLabel(stars) {
  const n = Math.max(0, Math.min(3, stars || 0));
  return '★'.repeat(n) + '☆'.repeat(3 - n);
}

// Модалка смены роли с подтверждением (как в RAID: выбор роли → Confirm).
export function AllianceRoleModal({ member, onConfirm, onClose, t }) {
  const [role, setRole] = useState(member.role === 'magister' ? 'officer' : member.role);
  return (
    <div className="sheet-overlay" onClick={onClose}>
      <div className="sheet alliance-role-sheet" onClick={(e) => e.stopPropagation()}>
        <h3 className="alliance-role-sheet__title">{t('alliance.members.roleTitle')}</h3>
        <p className="cds-hint">{member.firstName}</p>
        <div className="alliance-role-options">
          {ASSIGNABLE_ROLES.map((r) => (
            <button
              key={r}
              type="button"
              className={`alliance-role-option ${role === r ? 'alliance-role-option--active' : ''}`}
              onClick={() => setRole(r)}
            >
              <span className="alliance-role-option__icon">{ROLE_ICONS[r]}</span>
              {t(`alliance.roles.${r}`)}
            </button>
          ))}
        </div>
        <div className="confirm-sheet__actions">
          <button type="button" className="btn btn-ghost confirm-sheet__cancel" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn confirm-sheet__ok"
            disabled={role === member.role}
            onClick={() => onConfirm(role)}
          >
            {t('alliance.members.roleConfirm')}
          </button>
        </div>
      </div>
    </div>
  );
}

// Модалка подтверждения кика.
function KickConfirmModal({ member, onConfirm, onClose, t }) {
  return (
    <div className="sheet-overlay" onClick={onClose}>
      <div className="sheet confirm-sheet" onClick={(e) => e.stopPropagation()}>
        <h3 className="confirm-sheet__title">{t('alliance.members.kickConfirmTitle')}</h3>
        <p className="confirm-sheet__msg">{t('alliance.members.kickConfirmMsg', { name: member.firstName })}</p>
        <div className="confirm-sheet__actions">
          <button type="button" className="btn btn-ghost confirm-sheet__cancel" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn confirm-sheet__ok confirm-sheet__ok--danger" onClick={onConfirm} autoFocus>
            {t('alliance.members.kick')}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function AllianceMembersPanel({ userId, guild, isMagister, onUpdate, onLeave, onOpenSettings }) {
  const { t } = useI18n();
  const [roleTarget, setRoleTarget] = useState(null);
  const [kickTarget, setKickTarget] = useState(null);
  const [now] = useState(Date.now());

  // Поиск и три фильтра по макету alliance-ui-pack-v1 (1.9.23): состав в
  // тридцать человек листать вслепую невозможно — офицеру нужно быстро найти
  // конкретного игрока или посмотреть, кто сейчас в сети.
  const [query, setQuery] = useState('');
  const [inviteMsg, setInviteMsg] = useState('');
  // Меню участника («⋯» в макете): открыто максимум одно.
  const [menuFor, setMenuFor] = useState(null);
  const [filter, setFilter] = useState('all');

  // Активность членов: { userId, stars, lastSeenAt } — индексируем по userId.
  const activityByUser = useMemo(() => {
    const map = {};
    for (const row of guild.activity?.members || []) map[row.userId] = row;
    return map;
  }, [guild.activity]);

  // «В сети» — пять минут с последней активности: lastSeenAt обновляется на
  // каждом действии игрока (touchAllianceActivity в applyPassiveIncome).
  const ONLINE_MS = 5 * 60 * 1000;
  const isOnline = (m) => now - (activityByUser[m.id]?.lastSeenAt || 0) < ONLINE_MS;

  const members = guild.members || [];
  const counts = {
    all: members.length,
    online: members.filter(isOnline).length,
    officers: members.filter((m) => m.role === 'magister' || m.role === 'officer').length,
  };
  const visibleMembers = members.filter((m) => {
    if (filter === 'online' && !isOnline(m)) return false;
    if (filter === 'officers' && m.role !== 'magister' && m.role !== 'officer') return false;
    const q = query.trim().toLowerCase();
    return !q || String(m.firstName || '').toLowerCase().includes(q);
  });

  async function invite() {
    // Приглашение — текст с тегом альянса: игрок кидает его в чат или мессенджер.
    const text = t('alliance.members.inviteText', { tag: guild.tag, name: guild.name });
    try {
      await navigator.clipboard?.writeText(text);
      setInviteMsg(t('alliance.members.inviteCopied'));
    } catch {
      setInviteMsg(text);
    }
    setTimeout(() => setInviteMsg(''), 2500);
  }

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
      // Ответ /api/guild/kick — { ok, guild } (не alliance, как у остальных).
      const data = await api('/api/guild/kick', { userId, targetUserId });
      if (data.guild) onUpdate(data.guild);
    } catch { /* ignore */ }
  }

  async function resolveApp(applicantId, accept) {
    try {
      const data = await api('/api/alliance/application/resolve', { userId, applicantId, accept });
      onUpdate(data.alliance);
    } catch { /* ignore */ }
  }

  async function handleLeave() {
    if (!window.confirm(t('alliance.members.leaveConfirm'))) return;
    try {
      await api('/api/guild/leave', { userId });
      onLeave();
    } catch { /* ignore */ }
  }

  return (
    <div className="guild-members-list">
      {roleTarget && (
        <AllianceRoleModal
          member={roleTarget}
          t={t}
          onClose={() => setRoleTarget(null)}
          onConfirm={(role) => setRole(roleTarget.id, role)}
        />
      )}
      {kickTarget && (
        <KickConfirmModal
          member={kickTarget}
          t={t}
          onClose={() => setKickTarget(null)}
          onConfirm={() => kick(kickTarget.id)}
        />
      )}

      {guild.applications?.length > 0 && (
        <>
          <h4 className="section-title">{t('alliance.members.applications')}</h4>
          {guild.applications.map((a) => (
            <div key={a.userId} className="guild-member-row">
              <span className="guild-member-name">{t('alliance.members.applicant', { name: a.userName, n: a.lordLevel })}</span>
              <button type="button" className="btn-tiny" onClick={() => resolveApp(a.userId, true)}>✓</button>
              <button type="button" className="btn-tiny" onClick={() => resolveApp(a.userId, false)}>✗</button>
            </div>
          ))}
        </>
      )}

      <div className="al-mem__tools">
        <input
          className="al-mem__search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('alliance.members.searchPlaceholder')}
          aria-label={t('alliance.members.searchPlaceholder')}
        />
        <div className="al-mem__filters">
          {['all', 'online', 'officers'].map((id) => (
            <button
              key={id}
              type="button"
              className={`al-mem__filter${filter === id ? ' is-active' : ''}`}
              onClick={() => setFilter(id)}
            >
              {t(`alliance.members.filter_${id}`)} {counts[id]}
            </button>
          ))}
        </div>
      </div>

      {visibleMembers.length === 0 && (
        <p className="empty-text">{t('alliance.members.nothingFound')}</p>
      )}

      {visibleMembers.map((m) => {
        const act = activityByUser[m.id];
        // 1.8.0: activity.members несут starsToday (0..3 за день) и weekStars
        // (сумма за неделю). Фолбэк на act.stars — старый контракт (недельные).
        const starsToday = act?.starsToday ?? act?.stars ?? 0;
        const weekStars = act?.weekStars ?? act?.stars ?? 0;
        const seen = act?.lastSeenAt ? lastSeenLabel(act.lastSeenAt, now, t) : '';
        const manageable = isMagister && m.id !== guild.ownerId;
        const online = isOnline(m);
        return (
          <div key={m.id} className={`al-mem__row ${ROLE_CLASS[m.role] || ''}`}>
            <span className="al-mem__avatar">
              {m.firstName?.[0] || '?'}
              <i className={`al-mem__dot${online ? ' is-online' : ''}`} aria-hidden />
            </span>
            <span className="al-mem__role-badge" title={m.roleKey ? t(m.roleKey) : m.role} aria-hidden>
              {ROLE_ICONS[m.role] || '🛡️'}
            </span>
            <span className="al-mem__ident">
              <b className="guild-member-name">{m.firstName}</b>
              <em className="al-mem__role-name">{m.roleKey ? t(m.roleKey) : (m.roleLabel || m.role)}</em>
              <em className="al-mem__seen" title={t('alliance.members.starsToday', { n: starsToday })}>
                {starsLabel(starsToday)}{seen ? ` · ${seen}` : ''}
              </em>
            </span>
            <span className="al-mem__contrib">
              <em>{t('alliance.members.weekContribution')}</em>
              <b>{fmt(weekStars)}</b>
              <i><ResourceIcon type="power" size="xs" /> {fmt(m.power)}</i>
            </span>
            {manageable ? (
              <span className="al-mem__menu">
                <button type="button" className="al-mem__menu-btn" onClick={() => setMenuFor(menuFor === m.id ? null : m.id)} aria-label={t('alliance.members.menu')}>⋯</button>
                {menuFor === m.id && (
                  <span className="al-mem__menu-pop">
                    <button type="button" onClick={() => { setMenuFor(null); setRoleTarget(m); }}>{t('alliance.members.roleTitle')}</button>
                    <button type="button" className="al-mem__menu-kick" onClick={() => { setMenuFor(null); setKickTarget(m); }}>{t('alliance.members.kick')}</button>
                  </span>
                )}
              </span>
            ) : <span className="al-mem__menu" aria-hidden />}
          </div>
        );
      })}

      {inviteMsg && <p className="al-mem__invite-msg">{inviteMsg}</p>}
      <div className="al-mem__actions">
        <button type="button" className="al-mem__action" onClick={invite}>
          {t('alliance.members.invite')}
        </button>
        <button type="button" className="al-mem__action" onClick={() => onOpenSettings?.()}>
          {t('alliance.members.manage')}
        </button>
      </div>
      <button type="button" className="btn btn-ghost" style={{ marginTop: 12 }} onClick={handleLeave}>
        {t('alliance.leave')}
      </button>
    </div>
  );
}
