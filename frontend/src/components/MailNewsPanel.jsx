import React, { useState, useEffect, useCallback } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import { fmt, resourceIconPath, RES_META } from '../app/gameUiShared';

// Иконка награды: обычный <img> из res-webp (без canvas-обработки NavIcon, из-за
// которой на xs-размере получались «пустые кружки»). Фолбэк — emoji ресурса.
function RewardChip({ resKey, amount, t }) {
  const src = resourceIconPath(resKey);
  return (
    <span className="mail-reward-chip">
      {src
        ? <img className="mail-reward-ic" src={src} alt="" aria-hidden loading="lazy" />
        : <span className="mail-reward-emoji">{RES_META[resKey]?.emoji || '🎁'}</span>}
      <b>+{fmt(amount)}</b>
      <span className="mail-reward-name">{t(`resources.${resKey}`)}</span>
    </span>
  );
}

// ── News (the original in-game mailbox: system/gift/compensation letters) ──
export default function MailNewsPanel({ userId, onUserUpdate }) {
  const { t } = useI18n();
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [claimingId, setClaimingId] = useState(null);
  const [openId, setOpenId] = useState(null); // 1.5.8: открытая новость (полный текст + награда)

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

  function openMail(mail) {
    setOpenId(mail.id);
    if (!mail.readAt) markRead(mail);
  }

  const rewardEntries = (m) => Object.entries(m.rewards || {}).filter(([, v]) => Number(v) > 0);
  const opened = messages.find((m) => m.id === openId) || null;

  return (
    <>
      {error && <p className="mail-error">{error}</p>}
      <div className="mail-list">
        {loading && <p className="mail-empty">{t('mail.loading')}</p>}
        {!loading && !messages.length && <p className="mail-empty">{t('mail.empty')}</p>}
        {messages.map((m) => (
          <button
            type="button"
            key={m.id}
            className={`mail-item mail-item--${m.type || 'system'} ${m.readAt ? '' : 'mail-item--unread'}`}
            onClick={() => openMail(m)}
          >
            <div className="mail-item-head">
              <p className="mail-item-title">{m.title}</p>
              {!m.readAt && <span className="mail-unread-dot" title={t('mail.unread')} />}
            </div>
            <p className="mail-item-preview">{m.body}</p>
            {m.hasReward && (
              <div className="mail-rewards mail-rewards--preview">
                {rewardEntries(m).map(([key, amount]) => (
                  <RewardChip key={key} resKey={key} amount={amount} t={t} />
                ))}
                {m.claimedAt && <span className="mail-claimed-tag">✓ {t('common.claimed')}</span>}
              </div>
            )}
            <span className="mail-item-open-hint">{t('mail.tapToOpen')} ›</span>
          </button>
        ))}
      </div>

      {/* Полная новость: весь текст + награда + кнопка «Забрать» */}
      {opened && (
        <div className="mail-detail-overlay" onClick={() => setOpenId(null)}>
          <div className={`mail-detail mail-item--${opened.type || 'system'}`} onClick={(e) => e.stopPropagation()}>
            <button type="button" className="mail-detail__close" onClick={() => setOpenId(null)} aria-label={t('common.close')}>✕</button>
            <h3 className="mail-detail__title">{opened.title}</h3>
            <span className="mail-detail__time">
              {new Date(opened.createdAt).toLocaleDateString('ru-RU')} · {t('mail.until')} {new Date(opened.expiresAt).toLocaleDateString('ru-RU')}
            </span>
            <p className="mail-detail__body">{opened.body}</p>
            {opened.hasReward && (
              <div className="mail-detail__rewards">
                <p className="mail-detail__rewards-title">{t('common.reward')}</p>
                <div className="mail-rewards">
                  {rewardEntries(opened).map(([key, amount]) => (
                    <RewardChip key={key} resKey={key} amount={amount} t={t} />
                  ))}
                </div>
                <button
                  type="button"
                  className="mail-claim-btn mail-detail__claim"
                  disabled={!!opened.claimedAt || claimingId === opened.id}
                  onClick={() => claim(opened)}
                >
                  {opened.claimedAt ? t('common.claimed') : claimingId === opened.id ? t('mail.claiming') : t('common.claim')}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
