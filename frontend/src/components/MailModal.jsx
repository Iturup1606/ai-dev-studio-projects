import React, { useState, useCallback } from 'react';
import { useI18n } from '../i18n';
import { useBodyScrollLock } from './GameButton';
import MailNewsPanel from './MailNewsPanel';
import WorldChatPanel from './WorldChatPanel';
import DmPanel from './DmPanel';
import FriendsPanel from './FriendsPanel';
import PlayerSearchPanel from './PlayerSearchPanel';

const MAIL_TABS = [
  { key: 'news', icon: '📰' },
  { key: 'world', icon: '🌍' },
  { key: 'dm', icon: '✉️' },
  { key: 'friends', icon: '🤝' },
  { key: 'search', icon: '🔍' },
];

export default function MailModal({ userId, onClose, onUserUpdate, mailSummary, socialSummary }) {
  const { t } = useI18n();
  useBodyScrollLock(true);
  const [tab, setTab] = useState('news');
  const [dmTarget, setDmTarget] = useState(null);

  // 1.5.8: бейдж-счётчик на каждой вкладке — сразу видно, где именно сообщение.
  const tabBadge = (key) => {
    if (key === 'news') return (mailSummary?.unreadCount || 0) + (mailSummary?.claimableCount || 0);
    if (key === 'dm') return socialSummary?.unreadDm || 0;
    if (key === 'friends') return socialSummary?.requests || 0;
    return 0;
  };

  const openDm = useCallback((player) => {
    setDmTarget(player);
    setTab('dm');
  }, []);

  return (
    <div className="sheet-overlay sheet-overlay--full" onClick={onClose}>
      <div className="sheet sheet--mail sheet--social" onClick={(e) => e.stopPropagation()}>
        <div className="mm-head">
          <h3 className="mm-title">📬 {t('hub.mail')}</h3>
          <button type="button" className="mm-close" onClick={onClose} aria-label={t('common.close')}>✕</button>
        </div>
        <div className="mm-body">
          {tab === 'news' && <MailNewsPanel userId={userId} onUserUpdate={onUserUpdate} />}
          {tab === 'world' && <WorldChatPanel userId={userId} />}
          {tab === 'dm' && <DmPanel userId={userId} initialOther={dmTarget} onCloseThread={() => setDmTarget(null)} />}
          {tab === 'friends' && <FriendsPanel userId={userId} onOpenDm={openDm} />}
          {tab === 'search' && <PlayerSearchPanel userId={userId} onOpenDm={openDm} />}
        </div>
        <div className="mm-tabs mm-tabs--bottom">
          {MAIL_TABS.map((tb) => {
            const badge = tabBadge(tb.key);
            return (
              <button
                key={tb.key}
                type="button"
                className={`mm-tab ${tab === tb.key ? 'mm-tab--active' : ''}`}
                onClick={() => setTab(tb.key)}
              >
                <span className="mm-tab__icon">
                  {tb.icon}
                  {badge > 0 && <span className="mm-tab__badge">{badge > 99 ? '99+' : badge}</span>}
                </span>
                <span className="mm-tab__label">{t(`social.tabs.${tb.key}`)}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
