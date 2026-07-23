import React, { useState, useEffect, useCallback } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import PlayerAvatar from './PlayerAvatar';
import ChatStream from './ChatStream';
import ChatComposer from './ChatComposer';

// ── Direct messages: conversation list ⇄ one open thread ──
export default function DmPanel({ userId, initialOther, onCloseThread }) {
  const { t } = useI18n();
  const [threads, setThreads] = useState([]);
  const [open, setOpen] = useState(initialOther || null);
  const [messages, setMessages] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const loadThreads = useCallback(async () => {
    try {
      const data = await api(`/api/dm/${userId}`);
      setThreads(data.threads || []);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }, [userId]);

  const loadThread = useCallback(async (otherId) => {
    try {
      const data = await api(`/api/dm/thread/${userId}/${otherId}`);
      setMessages(data.messages || []);
    } catch (e) { setError(e.message); }
  }, [userId]);

  useEffect(() => { if (!open) loadThreads(); }, [open, loadThreads]);

  useEffect(() => {
    if (!open) return undefined;
    loadThread(open.otherId || open.id);
    const id = setInterval(() => loadThread(open.otherId || open.id), 8000);
    return () => clearInterval(id);
  }, [open, loadThread]);

  async function send(text) {
    if (!open) return false;
    setError('');
    try {
      const data = await api('/api/dm/send', { userId, targetId: open.otherId || open.id, text });
      setMessages(data.messages || []);
      return true;
    } catch (e) { setError(e.message); return false; }
  }

  function back() {
    setOpen(null);
    onCloseThread?.();
    loadThreads();
  }

  if (open) {
    const name = open.name || open.firstName || t('hub.lordDefault');
    return (
      <div className="mm-chat">
        <div className="mm-thread-head">
          <button type="button" className="mm-back" onClick={back}>‹ {t('common.back')}</button>
          <PlayerAvatar templateId={open.avatar ?? open.lordAvatarTemplateId} className="mm-avatar--sm" />
          <span className="mm-thread-name">{name}</span>
        </div>
        {error && <p className="mail-error">{error}</p>}
        <ChatStream messages={messages} userId={userId} empty={t('social.dm.emptyThread')} />
        <ChatComposer onSend={send} placeholder={t('social.dm.placeholder')} />
      </div>
    );
  }

  return (
    <div className="mm-list">
      {error && <p className="mail-error">{error}</p>}
      {loading && <p className="mm-empty">{t('mail.loading')}</p>}
      {!loading && !threads.length && <p className="mm-empty">{t('social.dm.empty')}</p>}
      {threads.map((th) => (
        <button key={th.otherId} type="button" className="mm-thread-row" onClick={() => setOpen(th)}>
          <PlayerAvatar templateId={th.avatar} />
          <span className="mm-thread-row__main">
            <span className="mm-thread-row__name">{th.name}</span>
            <span className="mm-thread-row__last">{th.lastFromSelf ? t('social.dm.youPrefix') : ''}{th.lastText}</span>
          </span>
          {th.unread > 0 && <span className="mm-badge">{Math.min(99, th.unread)}</span>}
        </button>
      ))}
    </div>
  );
}
