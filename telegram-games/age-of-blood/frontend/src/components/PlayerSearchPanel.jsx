import React, { useState, useEffect } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import PlayerAvatar from './PlayerAvatar';
import { fmt } from '../app/gameUiShared';

// ── Player search: find by name/id, add friend or message ──
export default function PlayerSearchPanel({ userId, onOpenDm }) {
  const { t } = useI18n();
  const [q, setQ] = useState('');
  const [players, setPlayers] = useState([]);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setPlayers([]); setSearched(false); return undefined; }
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const d = await api(`/api/players/search?userId=${encodeURIComponent(userId)}&q=${encodeURIComponent(term)}`);
        if (active) { setPlayers(d.players || []); setSearched(true); }
      } catch (e) { if (active) setError(e.message); }
    }, 350);
    return () => { active = false; clearTimeout(timer); };
  }, [q, userId]);

  async function addFriend(p) {
    setBusyId(p.id); setError('');
    try {
      await api('/api/friends/request', { userId, targetId: p.id });
      setPlayers((prev) => prev.map((x) => (x.id === p.id ? { ...x, rel: 'reqOut' } : x)));
    } catch (e) { setError(e.message); }
    finally { setBusyId(null); }
  }

  return (
    <div className="mm-list">
      <div className="mm-search-bar">
        <input
          className="mm-input"
          value={q}
          maxLength={40}
          placeholder={t('social.search.placeholder')}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      {error && <p className="mail-error">{error}</p>}
      {searched && !players.length && <p className="mm-empty">{t('social.search.none')}</p>}
      {q.trim().length < 2 && <p className="mm-empty">{t('social.search.hint')}</p>}
      {players.map((p) => (
        <div key={p.id} className="mm-friend-row">
          <PlayerAvatar templateId={p.lordAvatarTemplateId} />
          <span className="mm-friend-row__main">
            <span className="mm-friend-row__name">{p.firstName}</span>
            <span className="mm-friend-row__power">⚔️ {fmt(p.power || 0)}</span>
          </span>
          <span className="mm-friend-row__actions">
            {p.rel === 'friend' && (
              <button type="button" className="mm-btn mm-btn--gold" onClick={() => onOpenDm({ id: p.id, firstName: p.firstName, lordAvatarTemplateId: p.lordAvatarTemplateId })}>{t('social.friends.message')}</button>
            )}
            {p.rel === 'reqOut' && <span className="mm-tag">{t('social.search.requested')}</span>}
            {p.rel === 'reqIn' && (
              <button type="button" className="mm-btn mm-btn--gold" disabled={busyId === p.id} onClick={() => addFriend(p)}>{t('social.friends.accept')}</button>
            )}
            {p.rel === 'none' && (
              <button type="button" className="mm-btn mm-btn--gold" disabled={busyId === p.id} onClick={() => addFriend(p)}>{t('social.search.add')}</button>
            )}
          </span>
        </div>
      ))}
    </div>
  );
}
