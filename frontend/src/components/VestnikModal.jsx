import React, { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import { useBodyScrollLock } from './GameButton';
import VestnikMail from './vestnik/VestnikMail';
import VestnikNews from './vestnik/VestnikNews';
import VestnikChat from './vestnik/VestnikChat';
import VestnikFriends from './vestnik/VestnikFriends';
import { TAB_ICON } from './vestnik/vestnikAssets';
import './VestnikModal.css';

const TABS = ['mail', 'news', 'chat', 'friends'];

/**
 * «Вестник» — почта, новости, чат и друзья одним разделом (1.9.3).
 *
 * Раньше это были пять вкладок (новости, мир, личные, друзья, поиск), из-за чего
 * поиск игрока жил отдельно от друзей, а мировой чат — отдельно от личных.
 * Теперь верхний уровень ровно четыре: почта, новости, чат (мир/альянс/личные)
 * и друзья (со встроенным поиском).
 */
export default function VestnikModal({ userId, onClose, onUserUpdate, mailSummary, socialSummary, allianceId, onNavigate }) {
  const { t } = useI18n();
  useBodyScrollLock(true);
  const [tab, setTab] = useState('mail');
  const [summary, setSummary] = useState(mailSummary || null);
  const [dmTarget, setDmTarget] = useState(null);
  const [pinned, setPinned] = useState('');

  // Закреплённое сообщение чата — живое состояние мирового босса, а не текст в
  // коде: иначе на экране висел бы анонс события, которого уже нет.
  useEffect(() => {
    let active = true;
    api(`/api/world-boss/state/${userId}`, null, { method: 'GET' })
      .then((d) => {
        if (!active || !d?.window) return;
        const minutes = Math.max(0, Math.round((d.window.active ? d.window.msLeft : d.window.msUntilNext) / 60000));
        setPinned(d.window.active
          ? t('vestnik.chat.pinnedLive', { n: minutes })
          : t('vestnik.chat.pinnedSoon', { n: minutes }));
      })
      .catch(() => { /* событие недоступно — плашки просто не будет */ });
    return () => { active = false; };
  }, [userId, t]);

  const badge = (key) => {
    if (key === 'mail') return (summary?.unreadCount || 0) + (summary?.claimableCount || 0);
    if (key === 'chat') return socialSummary?.unreadDm || 0;
    if (key === 'friends') return socialSummary?.requests || 0;
    return 0;
  };

  const openDm = useCallback((player) => {
    setDmTarget({ otherId: player.id, name: player.firstName, avatar: player.lordAvatarTemplateId });
    setTab('chat');
  }, []);

  const goWorldBoss = useCallback(() => {
    onClose?.();
    onNavigate?.('worldBoss');
  }, [onClose, onNavigate]);

  return (
    <div className="sheet-overlay sheet-overlay--full" onClick={onClose}>
      <div className="vs-modal" onClick={(e) => e.stopPropagation()}>
        <header className="vs-head">
          <h3 className="vs-head__title">{t('vestnik.title')}</h3>
          <button type="button" className="vs-head__close" onClick={onClose} aria-label={t('common.close')}>✕</button>
        </header>

        <div className="vs-body">
          {tab === 'mail' && <VestnikMail userId={userId} onUserUpdate={onUserUpdate} onSummary={setSummary} />}
          {tab === 'news' && <VestnikNews userId={userId} onOpenWorldBoss={goWorldBoss} />}
          {tab === 'chat' && (
            <VestnikChat
              userId={userId}
              allianceId={allianceId}
              pinned={pinned}
              onOpenPinned={goWorldBoss}
              initialThread={dmTarget}
            />
          )}
          {tab === 'friends' && <VestnikFriends userId={userId} onOpenDm={openDm} />}
        </div>

        <nav className="vs-tabs" role="tablist" aria-label={t('vestnik.title')}>
          {TABS.map((key) => {
            const n = badge(key);
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                className={`vs-tab ${tab === key ? 'is-active' : ''}`}
                onClick={() => {
                  setTab(key);
                  // DM-цель одноразовая: ушли с вкладки чата — забываем, иначе
                  // возврат в чат снова открывал старый диалог вместо «Мира».
                  if (key !== 'chat') setDmTarget(null);
                }}
              >
                <span className="vs-tab__icon">
                  <img src={TAB_ICON[key]} alt="" aria-hidden />
                  {n > 0 && <span className="vs-tab__badge">{n > 99 ? '99+' : n}</span>}
                </span>
                <span className="vs-tab__label">{t(`vestnik.tab.${key}`)}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
