import React, { useState } from 'react';

export default function ChatComposer({ onSend, disabled, placeholder }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit() {
    const value = text.trim();
    if (!value || busy) return;
    setBusy(true);
    const ok = await onSend(value);
    setBusy(false);
    if (ok) setText('');
  }
  return (
    <div className="mm-composer">
      <input
        className="mm-input"
        value={text}
        maxLength={280}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }}
      />
      <button type="button" className="mm-send" disabled={disabled || busy || !text.trim()} onClick={submit}>➤</button>
    </div>
  );
}
