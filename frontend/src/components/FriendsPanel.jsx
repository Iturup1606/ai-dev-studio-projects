import React, { useState, useEffect, useCallback } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import PlayerAvatar from './PlayerAvatar';
import { fmt } from '../app/gameUiShared';

// ── Friends: incoming requests, friend list, sent requests ──
export default function FriendsPanel({ userId, onOpenDm }) {
  const { t } = useI18n();
  const [data, setData] = useState({ friends: [], reqIn: [], reqOut: [] });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    try {
      const d = await api(`/api/friends/${userId}`);
      setData({ friends: d.friends || [], reqIn: d.reqIn || [], reqOut: d.reqOut || [] });
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  async function act(path, targetId) {
    setBusyId(targetId); setError('');
    try {
      const d = await api(path, { userId, targetId });
      setData({ friends: d.friends || [], reqIn: d.reqIn || [], reqOut: d.reqOut || [] });
    } catch (e) { setError(e.message); }
    finally { setBusyId(null); }
  }

  const row = (p, actions) => (
    <div key={p.id} className="mm-friend-row">
      <PlayerAvatar templateId={p.lordAvatarTemplateId} />
      <span className="mm-friend-row__main">
        <span className="mm-friend-row__name">{p.firstName}</span>
        <span className="mm-friend-row__power">⚔️ {fmt(p.power || 0)}</span>
      </span>
      <span className="mm-friend-row__actions">{actions}</span>
    </div>
  );

  return (
    <div className="mm-list">
      {error && <p className="mail-error">{error}</p>}
      {loading && <p className="mm-empty">{t('mail.loading')}</p>}
      {!loading && !data.reqIn.length && !data.friends.length && !data.reqOut.length && (
        <p className="mm-empty">{t('social.friends.empty')}</p>
      )}

      {data.reqIn.length > 0 && (
        <div className="mm-section">
          <p className="mm-section__title">{t('social.friends.incoming')} · {data.reqIn.length}</p>
          {data.reqIn.map((p) => row(p, (
            <>
              <button type="button" className="mm-btn mm-btn--gold" disabled={busyId === p.id} onClick={() => act('/api/friends/accept', p.id)}>{t('social.friends.accept')}</button>
              <button type="button" className="mm-btn mm-btn--ghost" disabled={busyId === p.id} onClick={() => act('/api/friends/decline', p.id)}>{t('social.friends.decline')}</button>
            </>
          )))}
        </div>
      )}

      {data.friends.length > 0 && (
        <div className="mm-section">
          <p className="mm-section__title">{t('social.friends.yours')} · {data.friends.length}</p>
          {data.friends.map((p) => row(p, (
            <>
              <button type="button" className="mm-btn mm-btn--gold" onClick={() => onOpenDm({ id: p.id, firstName: p.firstName, lordAvatarTemplateId: p.lordAvatarTemplateId })}>{t('social.friends.message')}</button>
              <button type="button" className="mm-btn mm-btn--ghost" disabled={busyId === p.id} onClick={() => act('/api/friends/remove', p.id)}>{t('social.friends.remove')}</button>
            </>
          )))}
        </div>
      )}

      {data.reqOut.length > 0 && (
        <div className="mm-section">
          <p className="mm-section__title">{t('social.friends.sent')} · {data.reqOut.length}</p>
          {data.reqOut.map((p) => row(p, (
            <button type="button" className="mm-btn mm-btn--ghost" disabled={busyId === p.id} onClick={() => act('/api/friends/decline', p.id)}>{t('social.friends.cancel')}</button>
          )))}
        </div>
      )}
    </div>
  );
}
