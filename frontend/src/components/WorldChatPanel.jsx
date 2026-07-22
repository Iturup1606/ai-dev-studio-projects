import React, { useState, useEffect, useCallback } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import ChatStream from './ChatStream';
import ChatComposer from './ChatComposer';

// ── World chat — a shared room for every player ──
export default function WorldChatPanel({ userId }) {
  const { t } = useI18n();
  const [messages, setMessages] = useState([]);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const data = await api('/api/world-chat');
      setMessages(data.messages || []);
    } catch (e) { setError(e.message); }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 10000);
    return () => clearInterval(id);
  }, [load]);

  async function send(text) {
    setError('');
    try {
      const data = await api('/api/world-chat/send', { userId, text });
      setMessages(data.messages || []);
      return true;
    } catch (e) { setError(e.message); return false; }
  }

  return (
    <div className="mm-chat">
      {error && <p className="mail-error">{error}</p>}
      <ChatStream messages={messages} userId={userId} empty={t('social.world.empty')} />
      <ChatComposer onSend={send} placeholder={t('social.world.placeholder')} />
    </div>
  );
}
