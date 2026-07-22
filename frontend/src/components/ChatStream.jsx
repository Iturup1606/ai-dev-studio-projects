import React, { useEffect, useRef } from 'react';
import PlayerAvatar from './PlayerAvatar';

// ── Live message list shared by world chat + DMs ──
export default function ChatStream({ messages, userId, empty }) {
  const endRef = useRef(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages]);
  return (
    <div className="mm-stream">
      {!messages.length && <p className="mm-empty">{empty}</p>}
      {messages.map((m) => {
        const mine = (m.userId || m.from) === userId;
        return (
          <div key={m.id} className={`mm-msg ${mine ? 'mm-msg--mine' : ''}`}>
            {!mine && (m.avatar !== undefined) && <PlayerAvatar templateId={m.avatar} className="mm-avatar--sm" />}
            <div className="mm-msg__bubble">
              {!mine && m.userName && <span className="mm-msg__name">{m.userName}</span>}
              <span className="mm-msg__text">{m.text}</span>
            </div>
          </div>
        );
      })}
      <div ref={endRef} />
    </div>
  );
}
