import React, { useState, useEffect, useCallback } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import ResourceIcon from './ResourceIcon';
import { fmt } from '../app/gameUiShared';

// ── News (the original in-game mailbox: system/gift/compensation letters) ──
export default function MailNewsPanel({ userId, onUserUpdate }) {
  const { t } = useI18n();
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [claimingId, setClaimingId] = useState(null);

  const syncMailData = useCallback((data) => {
    setMessages(data.messages || []);
    if (data.user) onUserUpdate?.(data.user);
    else if (data.summary) onUserUpdate?.((prev) => prev ? { ...prev, mail: data.summary } : prev);
  }, [onUserUpdate]);

  useEffect(() => {
    let active = true;
    api(`/api/mail/${userId}`)
      .then((data) => { if (active) syncMailData(data); })
      .catch((e) => { if (active) setError(e.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [userId, syncMailData]);

  async function markRead(mail) {
    if (mail.readAt) return;
    try {
      const data = await api('/api/mail/read', { userId, mailId: mail.id });
      syncMailData(data);
    } catch (e) { setError(e.message); }
  }

  async function claim(mail) {
    if (claimingId) return;
    setClaimingId(mail.id); setError('');
    try {
      const data = await api('/api/mail/claim', { userId, mailId: mail.id });
      syncMailData(data);
    } catch (e) { setError(e.message); }
    finally { setClaimingId(null); }
  }

  return (
    <>
      {error && <p className="mail-error">{error}</p>}
      <div className="mail-list">
        {loading && <p className="mail-empty">{t('mail.loading')}</p>}
        {!loading && !messages.length && <p className="mail-empty">{t('mail.empty')}</p>}
        {messages.map((m) => (
          <div key={m.id} className={`mail-item mail-item--${m.type || 'system'} ${m.readAt ? '' : 'mail-item--unread'}`}>
            <div className="mail-item-head">
              <p className="mail-item-title">{m.title}</p>
              {!m.readAt && <span className="mail-unread-dot" title={t('mail.unread')} />}
            </div>
            <p className="mail-item-text">{m.body}</p>
            {m.hasReward && (
              <div className="mail-rewards">
                {Object.entries(m.rewards || {}).map(([key, amount]) => (
                  <span key={key}><ResourceIcon type={key} size="xs" /> {t(`resources.${key}`)}: +{fmt(amount)}</span>
                ))}
              </div>
            )}
            <div className="mail-item-footer">
              <span className="mail-item-time">
                {new Date(m.createdAt).toLocaleDateString('ru-RU')} · {t('mail.until')} {new Date(m.expiresAt).toLocaleDateString('ru-RU')}
              </span>
              <div className="mail-item-actions">
                {!m.readAt && <button type="button" className="mail-read-btn" onClick={() => markRead(m)}>{t('mail.markRead')}</button>}
                {m.hasReward && (
                  <button type="button" className="mail-claim-btn" disabled={!!m.claimedAt || claimingId === m.id} onClick={() => claim(m)}>
                    {m.claimedAt ? t('common.claimed') : claimingId === m.id ? t('mail.claiming') : t('common.claim')}
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
