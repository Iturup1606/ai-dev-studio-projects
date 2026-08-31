import React, { useMemo, useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import { fmt, normalizeAppError } from '../utils/gameFormat';
import { AllianceRoleModal, lastSeenLabel } from './AllianceMembersPanel';
import { allianceIcon } from '../utils/allianceAssetsV3';
import './alliance-theme.css';
import './AllianceMembersStage.css';

/**
 * «Участники» — рестайл по эталону mockups/members.html.
 *
 * Потоковая вёрстка вместо нарисованного фона-сетки: поиск с тремя
 * фильтрами-значками, строки состава (аватар-градиент с буквой и точкой
 * онлайн, имя + значок ранга, ранг капсом, статы), блок «Вклад недели»
 * и две кнопки внизу (ПРИГЛАСИТЬ — outline, ПОКИНУТЬ/УПРАВЛЕНИЕ — danger).
 *
 * Логика прежняя: те же фильтры, меню действий Магистра, модалки роли,
 * исключения и выхода — поменялась только подача.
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

export default function AllianceMembersStage({ userId, guild, isMagister, canManage = false, onUpdate, onLeave, onOpenSettings }) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [menuFor, setMenuFor] = useState(null);
  const [roleTarget, setRoleTarget] = useState(null);
  const [kickTarget, setKickTarget] = useState(null);
  // Выход из альянса необратим (роль и вклад теряются), поэтому спрашиваем.
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [inviteMsg, setInviteMsg] = useState('');
  // Ошибка действий (заявки/роль/кик/выход) — рядом со списком, а не молчаливый
  // catch: иначе магистр «исключил» человека, которого не исключил.
  const [actionError, setActionError] = useState('');
  const [busyAction, setBusyAction] = useState(false);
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
    setBusyAction(true);
    setActionError('');
    try {
      const data = await api('/api/alliance/role/set', { userId, targetUserId, role });
      onUpdate(data.alliance);
    } catch (e) {
      // Молчаливый catch оставлял ложное ощущение выполненного действия:
      // магистр «менял роль», а сервер отказал — и никто не узнавал.
      setActionError(normalizeAppError(e, t));
    } finally {
      setBusyAction(false);
    }
  }

  async function kick(targetUserId) {
    setKickTarget(null);
    setBusyAction(true);
    setActionError('');
    try {
      const data = await api('/api/guild/kick', { userId, targetUserId });
      if (data.guild) onUpdate(data.guild);
    } catch (e) {
      setActionError(normalizeAppError(e, t));
    } finally {
      setBusyAction(false);
    }
  }

  // Приём/отклонение заявки (офицеры и Магистр — проверяет и сервер). До
  // рестайла блок жил только в немонтируемой AllianceMembersPanel, поэтому
  // альянс «по заявке» физически не мог набрать игроков.
  async function resolveApp(applicantId, accept) {
    setBusyAction(true);
    setActionError('');
    try {
      const data = await api('/api/alliance/application/resolve', { userId, applicantId, accept });
      onUpdate(data.alliance);
    } catch (e) {
      setActionError(normalizeAppError(e, t));
    } finally {
      setBusyAction(false);
    }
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
    setBusyAction(true);
    setActionError('');
    try {
      await api('/api/guild/leave', { userId });
      onLeave();
    } catch (e) {
      setActionError(normalizeAppError(e, t));
      setBusyAction(false);
    }
  }

  return (
    <div className="al-mems">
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

      {/* Поиск + три фильтра-значка (весь состав / в сети / офицеры). */}
      <div className="al-mems__searchrow">
        <label className="al-mems__search">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#d9b45b" strokeWidth="2" aria-hidden>
            <circle cx="11" cy="11" r="7" />
            <path d="M21 21l-4.3-4.3" />
          </svg>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('alliance.members.searchPlaceholder')}
            aria-label={t('alliance.members.searchPlaceholder')}
          />
        </label>
        {['all', 'online', 'officers'].map((id) => (
          <button
            key={id}
            type="button"
            className={`al-mems__filter${filter === id ? ' is-active' : ''}`}
            onClick={() => setFilter(id)}
            title={t(`alliance.members.filter_${id}`)}
            aria-label={`${t(`alliance.members.filter_${id}`)} ${counts[id]}`}
          >
            <img src={allianceIcon(FILTER_ICONS[id])} alt="" aria-hidden />
            <b>{counts[id]}</b>
            {/* Подпись под значком: три голые иконки с цифрами читались как
                бейджи непрочитанного (а «в сети» была колокольчиком). */}
            <span className="al-mems__filter-label">{t(`alliance.members.filter_${id}`)}</span>
          </button>
        ))}
      </div>

      <div className="alt-diamond" aria-hidden />

      {actionError && <p className="al-mems__error sheet-error">{actionError}</p>}

      {/* Заявки на вступление — только управляющим (рядовому они не нужны, а
          сервер всё равно откажет). Строка поверх списка: офицер должен
          увидеть заявку раньше состава. */}
      {canManage && guild.applications?.length > 0 && (
        <div className="al-mems__apps">
          <p className="al-mems__apps-title">
            {t('alliance.members.applications')} · {guild.applications.length}
          </p>
          {guild.applications.map((a) => (
            <div key={a.userId} className="al-mems__row al-mems__row--app">
              <div className="al-mems__who">
                <div className="al-mems__nm"><b className="guild-member-name">{a.userName}</b></div>
                <div className="al-mems__stats">{t('alliance.lvlShort', { n: a.lordLevel })}</div>
              </div>
              <span className="al-mems__app-actions">
                <button
                  type="button"
                  className="btn-tiny"
                  disabled={busyAction}
                  aria-label={t('alliance.members.appAccept')}
                  onClick={() => resolveApp(a.userId, true)}
                >✓</button>
                <button
                  type="button"
                  className="btn-tiny"
                  disabled={busyAction}
                  aria-label={t('alliance.members.appDecline')}
                  onClick={() => resolveApp(a.userId, false)}
                >✗</button>
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Список состава. */}
      <div className="al-mems__list">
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
              <div className="al-mems__who">
                <div className="al-mems__nm">
                  <b className="guild-member-name">{m.firstName}</b>
                  <img src={allianceIcon(ROLE_ICONS[m.role] || 'role-member')} alt="" aria-hidden />
                </div>
                <div className="al-mems__role">{m.roleKey ? t(m.roleKey) : (m.roleLabel || m.role)}</div>
                {/* Слава участника (1.9.32) — из неё складывается рейтинг
                    альянса, поэтому она стоит рядом с мощью. */}
                <div className="al-mems__stats">
                  {t('alliance.members.gloryShort', { n: fmt(m.glory || 0) })}
                  {' · '}{t('alliance.members.powerShort', { n: fmt(m.power) })}
                  {seen ? ` · ${seen}` : ''}
                </div>
              </div>
              <div className="al-mems__contrib">
                <span className="al-mems__contrib-label">{t('alliance.members.weekContribution')}</span>
                <b>{fmt(weekStars)}</b>
              </div>
              {manageable && (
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
              )}
            </div>
          );
        })}
      </div>

      {inviteMsg && <p className="al-mems__invite-msg">{inviteMsg}</p>}

      <div className="alt-duo">
        {/* «Пригласить» — главное действие экрана (primary), красное оставлено
            только разрушительному «Покинуть»: раньше самой заметной кнопкой
            был выход из альянса, а у Магистра красным была нейтральная
            навигация в настройки. */}
        <button type="button" className="alt-btn alt-btn--gold" onClick={invite}>
          {t('alliance.members.invite')}
        </button>
        <button
          type="button"
          className={`alt-btn ${isMagister ? 'alt-btn--outline' : 'alt-btn--red'}`}
          onClick={() => (isMagister ? onOpenSettings?.() : setLeaveOpen(true))}
        >
          {isMagister ? t('alliance.members.manage') : t('alliance.leave')}
        </button>
      </div>
    </div>
  );
}
