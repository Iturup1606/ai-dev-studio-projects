import React, { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../../i18n';
import { api } from '../../utils/api.js';
import PlayerAvatar from '../PlayerAvatar';
import { fmt } from '../../app/gameUiShared';
import { UI_ICON } from './vestnikAssets';

const MAX_FRIENDS = 50;

/**
 * Друзья «Вестника»: поиск игроков переехал сюда из отдельной вкладки — искать
 * лорда и добавлять его в друзья логично в одном месте, а не на двух экранах.
 */
export default function VestnikFriends({ userId, onOpenDm }) {
  const { t } = useI18n();
  const [data, setData] = useState({ friends: [], reqIn: [], reqOut: [] });
  const [q, setQ] = useState('');
  const [found, setFound] = useState([]);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    try {
      const d = await api(`/api/friends/${userId}`, null, { method: 'GET' });
      setData({ friends: d.friends || [], reqIn: d.reqIn || [], reqOut: d.reqOut || [] });
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  // Поиск с задержкой: без неё каждая буква уходила отдельным запросом.
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setFound([]); setSearched(false); return undefined; }
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const d = await api(`/api/players/search?userId=${encodeURIComponent(userId)}&q=${encodeURIComponent(term)}`, null, { method: 'GET' });
        if (active) { setFound(d.players || []); setSearched(true); }
      } catch (e) { if (active) setError(e.message); }
    }, 350);
    return () => { active = false; clearTimeout(timer); };
  }, [q, userId]);

  async function act(path, targetId) {
    setBusyId(targetId); setError('');
    try {
      const d = await api(path, { userId, targetId });
      if (d.friends || d.reqIn || d.reqOut) {
        setData({ friends: d.friends || [], reqIn: d.reqIn || [], reqOut: d.reqOut || [] });
      } else {
        await load();
      }
      setFound((prev) => prev.map((p) => (p.id === targetId ? { ...p, rel: 'reqOut' } : p)));
    } catch (e) { setError(e.message); }
    finally { setBusyId(null); }
  }

  const row = (p, actions, extra = null) => (
    <div key={p.id} className="vs-friend">
      <PlayerAvatar templateId={p.lordAvatarTemplateId} />
      <span className="vs-friend__main">
        <span className="vs-friend__name">{p.firstName}</span>
        <span className="vs-friend__power">⚔ {fmt(p.power || 0)}</span>
      </span>
      {extra}
      <span className="vs-friend__actions">{actions}</span>
    </div>
  );

  return (
    <div className="vs-friends">
      <p className="vs-friends__count">
        {t('social.tabs.friends')} <b>{data.friends.length}/{MAX_FRIENDS}</b>
      </p>

      <div className="vs-search">
        <input
          className="vs-input"
          value={q}
          maxLength={40}
          placeholder={t('social.search.placeholder')}
          aria-label={t('social.search.placeholder')}
          onChange={(e) => setQ(e.target.value)}
        />
        <span className="vs-search__icon" aria-hidden><img src={UI_ICON.search} alt="" /></span>
      </div>

      {error && <p className="vs-error">{error}</p>}

      <div className="vs-scroll">
        {q.trim().length >= 2 && (
          <div className="vs-section">
            <p className="vs-section__title">{t('vestnik.friends.searchResults')}</p>
            {!found.length && searched && <p className="vs-empty">{t('social.search.none')}</p>}
            {found.map((p) => row(p, (
              p.rel === 'friend'
                ? <button type="button" className="vs-btn" onClick={() => onOpenDm?.(p)}>{t('social.friends.message')}</button>
                : p.rel === 'reqOut'
                  ? <span className="vs-muted-text">{t('social.search.requested')}</span>
                  : <button type="button" className="vs-btn vs-btn--gold" disabled={busyId === p.id} onClick={() => act('/api/friends/request', p.id)}>{t('social.search.add')}</button>
            )))}
          </div>
        )}

        {loading && <p className="vs-empty">{t('mail.loading')}</p>}

        {data.reqIn.length > 0 && (
          <div className="vs-section">
            <p className="vs-section__title vs-section__title--hot">
              {t('social.friends.incoming')} <b>{data.reqIn.length}</b>
            </p>
            {data.reqIn.map((p) => row(p, (
              <>
                <button type="button" className="vs-btn vs-btn--ok" disabled={busyId === p.id} onClick={() => act('/api/friends/accept', p.id)} aria-label={t('social.friends.accept')}>✓</button>
                <button type="button" className="vs-btn vs-btn--no" disabled={busyId === p.id} onClick={() => act('/api/friends/decline', p.id)} aria-label={t('social.friends.decline')}>✕</button>
              </>
            )))}
          </div>
        )}

        <div className="vs-section">
          <p className="vs-section__title">{t('social.friends.yours')}</p>
          {!data.friends.length && <p className="vs-empty">{t('social.friends.empty')}</p>}
          {data.friends.map((p) => row(p, (
            <>
              <button type="button" className="vs-btn" onClick={() => onOpenDm?.(p)} aria-label={t('social.friends.message')}>💬</button>
              <button type="button" className="vs-btn vs-btn--no" disabled={busyId === p.id} onClick={() => act('/api/friends/remove', p.id)} aria-label={t('social.friends.remove')}>✕</button>
            </>
          )))}
        </div>

        {data.reqOut.length > 0 && (
          <div className="vs-section">
            <p className="vs-section__title">{t('social.friends.sent')}</p>
            {data.reqOut.map((p) => row(p, (
              <button type="button" className="vs-btn" disabled={busyId === p.id} onClick={() => act('/api/friends/decline', p.id)}>{t('social.friends.cancel')}</button>
            )))}
          </div>
        )}
      </div>
    </div>
  );
}
