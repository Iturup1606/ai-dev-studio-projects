import React, { useState, useEffect, useCallback, useRef } from 'react';
import { api } from '../utils/api.js';
import { normalizeAppError } from '../utils/gameFormat';
import { useI18n } from '../i18n';

export default function AllianceChatPanel({ userId }) {
  const { t } = useI18n();
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const mountedRef = useRef(true);
  useEffect(() => () => { mountedRef.current = false; }, []);

  const load = useCallback(async () => {
    try {
      const data = await api(`/api/alliance/chat/${userId}`);
      if (mountedRef.current) setMessages(data.messages || []);
    } catch { /* ignore */ }
  }, [userId]);

  useEffect(() => {
    load();
    const id = setInterval(load, 15000);
    return () => clearInterval(id);
  }, [load]);

  async function send() {
    if (!text.trim()) return;
    setBusy(true);
    setError('');
    try {
      const data = await api('/api/alliance/chat/send', { userId, text: text.trim() });
      if (!mountedRef.current) return;
      setMessages(data.messages || []);
      setText('');
      api('/api/analytics/event', { event: 'alliance_chat_send' }).catch(() => {});
    } catch (e) {
      if (mountedRef.current) setError(normalizeAppError(e));
    }
    if (mountedRef.current) setBusy(false);
  }

  return (
    <div className="alliance-chat">
      <div className="alliance-chat__log">
        {messages.length === 0 ? (
          <p className="empty-text">{t('allianceChat.empty')}</p>
        ) : (
          messages.map((m) => (
            <div key={m.id} className={`alliance-chat__msg ${m.userId === userId ? 'alliance-chat__msg--mine' : ''}`}>
              <span className="alliance-chat__author">{m.userName}</span>
              <span>{m.text}</span>
            </div>
          ))
        )}
      </div>
      {error && <p className="sheet-error">{error}</p>}
      <div className="alliance-chat__input">
        <input
          className="intro-input"
          placeholder={t('allianceChat.placeholder')}
          maxLength={280}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && send()}
        />
        <button type="button" className="btn btn-gold btn-tiny" disabled={busy} onClick={send}>→</button>
      </div>
    </div>
  );
}
