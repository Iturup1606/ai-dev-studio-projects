import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { api } from '../../utils/api.js';
import { heroDisplayName } from '../../utils/heroName';
import PlayerAvatar from '../PlayerAvatar';
import { CHANNEL_ICON, UI_ICON } from './vestnikAssets';

const CHANNELS = ['world', 'alliance', 'dm'];
const NEAR_BOTTOM_PX = 80;

/** Опрос ленты: активный канал чаще, фоновый — реже. */
const POLL_MS = { world: 10000, alliance: 15000, dm: 8000 };

function hhmm(at) {
  if (!at) return '';
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * Чат «Вестника»: мир, альянс и личные в одной вкладке.
 *
 * Три вещи, ради которых он переписан, а не оставлен как был:
 *  1. НЕТ принудительной прокрутки вниз. Раньше каждый ответ сервера утаскивал
 *     ленту в конец, и прочитать старое сообщение было невозможно. Теперь
 *     прокручиваем только если игрок и так внизу, иначе показываем плашку.
 *  2. Меню сообщения: ответить, написать лично, в друзья, скрыть, пожаловаться.
 *  3. Скрытые игроки (личный чёрный список) не показываются в ленте.
 */

/** Публичный профиль игрока: кто это, насколько силён и кем воюет. */
function PlayerProfileSheet({ profile, onClose, t }) {
  if (!profile) return null;
  return (
    <div className="sheet-overlay" onClick={onClose}>
      <div className="sheet vs-profile" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="vs-profile__head">
          <PlayerAvatar templateId={profile.avatar} className="vs-profile__avatar" />
          <div>
            <p className="vs-profile__name">{profile.name}</p>
            <p className="vs-profile__sub">
              {t('vestnik.profile.lordLevel', { n: profile.lordLevel })} · ⚔{profile.power}
            </p>
          </div>
        </div>
        <p className="vs-profile__record">
          {t('vestnik.profile.record', { w: profile.wins, l: profile.losses, h: profile.heroesCount })}
        </p>
        <p className="vs-profile__squad-title">{t('vestnik.profile.squad')}</p>
        {profile.squad?.length ? (
          <div className="vs-profile__squad">
            {profile.squad.map((h, i) => (
              <div key={h.uid} className={`vs-profile__hero rarity-${h.rarity || 'common'}`}>
                <span className="vs-profile__slot">
                  {i === 0 ? t('heroes.line.front') : i === 1 ? t('heroes.line.commander') : t('heroes.line.back')}
                </span>
                <b>{heroDisplayName(t, h)}</b>
                <em>{t('common.lvlShort', { n: h.level })} · {'★'.repeat(h.stars)}</em>
              </div>
            ))}
          </div>
        ) : (
          <p className="vs-empty">{t('vestnik.profile.noSquad')}</p>
        )}
        <button type="button" className="btn btn-ghost vs-profile__close" onClick={onClose}>
          {t('common.close')}
        </button>
      </div>
    </div>
  );
}

export default function VestnikChat({ userId, allianceId, pinned, onOpenPinned, initialThread = null }) {
  const { t } = useI18n();
  // Переход «написать» из друзей и из меню сообщения сразу открывает диалог.
  const [channel, setChannel] = useState(initialThread ? 'dm' : 'world');
  const [messages, setMessages] = useState([]);
  const [threads, setThreads] = useState([]);
  const [openThread, setOpenThread] = useState(initialThread);
  const [muted, setMuted] = useState([]);
  const [menuFor, setMenuFor] = useState(null);
  const [replyTo, setReplyTo] = useState(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [hasNew, setHasNew] = useState(false);
  const [profile, setProfile] = useState(null);
  const [profileBusy, setProfileBusy] = useState(false);
  // «Скрыть игрока» — с подтверждением: mute необратим из UI (размута нет
  // нигде в приложении), случайный тап прятал человека навсегда.
  const [muteTarget, setMuteTarget] = useState(null);
  const streamRef = useRef(null);
  const stickRef = useRef(true); // игрок «прилип» к концу ленты

  const inDm = channel === 'dm' && !!openThread;

  useEffect(() => {
    let active = true;
    api(`/api/social/muted/${userId}`, null, { method: 'GET' })
      .then((d) => { if (active) setMuted(d.muted || []); })
      .catch(() => { /* список скрытых не критичен для чтения ленты */ });
    return () => { active = false; };
  }, [userId]);

  const load = useCallback(async () => {
    try {
      if (channel === 'world') {
        const d = await api('/api/world-chat', null, { method: 'GET' });
        setMessages(d.messages || []);
      } else if (channel === 'alliance') {
        if (!allianceId) { setMessages([]); return; }
        const d = await api(`/api/alliance/chat/${userId}`, null, { method: 'GET' });
        setMessages(d.messages || []);
      } else if (openThread) {
        const other = openThread.otherId || openThread.id;
        const d = await api(`/api/dm/thread/${userId}/${other}`, null, { method: 'GET' });
        setMessages(d.messages || []);
      } else {
        const d = await api(`/api/dm/${userId}`, null, { method: 'GET' });
        setThreads(d.threads || []);
      }
    } catch (e) { setError(e.message); }
  }, [channel, userId, allianceId, openThread]);

  useEffect(() => { setMessages([]); setError(''); load(); }, [load]);

  useEffect(() => {
    const id = setInterval(load, POLL_MS[channel] || 12000);
    return () => clearInterval(id);
  }, [load, channel]);

  // Прокрутка: только когда игрок и так внизу. Иначе — плашка «новые сообщения»,
  // и он сам решает, когда уехать в конец.
  useEffect(() => {
    const el = streamRef.current;
    if (!el || !messages.length) return;
    if (stickRef.current) el.scrollTop = el.scrollHeight;
    else setHasNew(true);
  }, [messages]);

  function onScroll() {
    const el = streamRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
    stickRef.current = atBottom;
    if (atBottom) setHasNew(false);
  }

  function toBottom() {
    const el = streamRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    stickRef.current = true;
    setHasNew(false);
  }

  const visible = useMemo(() => {
    const hidden = new Set(muted);
    return (messages || []).filter((m) => {
      const author = m.userId || m.from;
      return author === userId || !hidden.has(author);
    });
  }, [messages, muted, userId]);

  async function send() {
    const value = text.trim();
    if (!value || busy) return;
    setBusy(true); setError('');
    // Ответ уходит цитатой первой строкой — отдельного поля у сообщений нет,
    // а терять контекст ответа в живой ленте нельзя.
    const body = replyTo ? `↪ ${replyTo.userName || ''}: ${String(replyTo.text).slice(0, 60)}\n${value}` : value;
    try {
      if (channel === 'world') {
        const d = await api('/api/world-chat/send', { userId, text: body });
        setMessages(d.messages || []);
      } else if (channel === 'alliance') {
        const d = await api('/api/alliance/chat/send', { userId, text: body });
        setMessages(d.messages || []);
      } else if (openThread) {
        const d = await api('/api/dm/send', { userId, targetId: openThread.otherId || openThread.id, text: body });
        setMessages(d.messages || []);
      }
      setText('');
      setReplyTo(null);
      stickRef.current = true; // своё сообщение всегда показываем
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function act(kind, msg) {
    const targetId = msg.userId || msg.from;
    setMenuFor(null);
    setError('');
    try {
      if (kind === 'reply') { setReplyTo(msg); return; }
      // 1.9.40: из чата можно было только написать или пожаловаться —
      // посмотреть, кто перед тобой, было нельзя.
      if (kind === 'profile') {
        setProfileBusy(true);
        try {
          const data = await api(`/api/players/profile/${encodeURIComponent(targetId)}`, null, { method: 'GET' });
          setProfile(data);
        } catch (e) { setError(e.message); }
        setProfileBusy(false);
        return;
      }
      if (kind === 'dm') {
        setChannel('dm');
        setOpenThread({ otherId: targetId, name: msg.userName, avatar: msg.avatar });
        return;
      }
      if (kind === 'friend') {
        await api('/api/friends/request', { userId, targetId });
        setNote(t('social.search.requested'));
      } else if (kind === 'report') {
        await api('/api/social/report', { userId, targetId, messageId: msg.id, channel, reason: 'abuse', text: msg.text });
        setNote(t('vestnik.chat.reported'));
      }
      setTimeout(() => setNote(''), 2500);
    } catch (e) { setError(e.message); }
  }

  /** Скрытие игрока после подтверждения в листе. */
  async function confirmMute() {
    const m = muteTarget;
    setMuteTarget(null);
    if (!m) return;
    setError('');
    try {
      const d = await api('/api/social/mute', { userId, targetId: m.userId || m.from, muted: true });
      setMuted(d.muted || []);
      setNote(t('vestnik.chat.muted'));
      setTimeout(() => setNote(''), 2500);
    } catch (e) { setError(e.message); }
  }

  const composerPlaceholder = channel === 'dm'
    ? t('social.dm.placeholder')
    : channel === 'alliance' ? t('allianceChat.placeholder') : t('social.world.placeholder');

  return (
    <div className="vs-chat">
      <div className="vs-filters" role="tablist" aria-label={t('vestnik.chat.channels')}>
        {CHANNELS.map((c) => (
          <button
            key={c}
            type="button"
            role="tab"
            aria-selected={channel === c}
            className={`vs-filter ${channel === c ? 'is-active' : ''}`}
            onClick={() => { setChannel(c); setOpenThread(null); setReplyTo(null); stickRef.current = true; }}
          >
            <img src={CHANNEL_ICON[c]} alt="" aria-hidden />
            <span>{t(`vestnik.chat.channel.${c}`)}</span>
          </button>
        ))}
      </div>

      {channel === 'world' && pinned && (
        <button type="button" className="vs-pinned" onClick={onOpenPinned}>
          <img src={UI_ICON.pinned} alt="" aria-hidden />
          <span>{pinned}</span>
          <span className="vs-pinned__arrow" aria-hidden>›</span>
        </button>
      )}

      {inDm && (
        <div className="vs-thread-head">
          <button type="button" className="vs-back" onClick={() => { setOpenThread(null); setMessages([]); }}>
            ‹ {t('common.back')}
          </button>
          <span className="vs-thread-name">{openThread.name || openThread.firstName || t('hub.lordDefault')}</span>
        </div>
      )}

      {error && <p className="vs-error">{error}</p>}
      {profileBusy && <p className="vs-flash vs-flash--inline">…</p>}
      {profile && <PlayerProfileSheet profile={profile} onClose={() => setProfile(null)} t={t} />}
      {note && <p className="vs-flash vs-flash--inline">{note}</p>}

      {muteTarget && (
        <div className="sheet-overlay" onClick={() => setMuteTarget(null)}>
          <div className="sheet confirm-sheet" onClick={(e) => e.stopPropagation()}>
            <h3 className="confirm-sheet__title">{t('vestnik.chat.hideConfirmTitle')}</h3>
            <p className="confirm-sheet__msg">
              {t('vestnik.chat.hideConfirmMsg', { name: muteTarget.userName || t('hub.lordDefault') })}
            </p>
            <div className="confirm-sheet__actions">
              <button type="button" className="btn btn-ghost confirm-sheet__cancel" onClick={() => setMuteTarget(null)}>{t('common.cancel')}</button>
              <button type="button" className="btn confirm-sheet__ok" onClick={confirmMute}>{t('vestnik.chat.hide')}</button>
            </div>
          </div>
        </div>
      )}

      {channel === 'dm' && !openThread ? (
        <div className="vs-scroll">
          {!threads.length && <p className="vs-empty">{t('social.dm.empty')}</p>}
          {threads.map((th) => (
            <button key={th.otherId} type="button" className="vs-thread-row" onClick={() => { setOpenThread(th); stickRef.current = true; }}>
              <PlayerAvatar templateId={th.avatar} />
              <span className="vs-thread-row__main">
                <span className="vs-thread-row__name">{th.name || t('hub.lordDefault')}</span>
                <span className="vs-thread-row__last">
                  {th.lastFromSelf ? t('social.dm.youPrefix') : ''}{th.lastText || ''}
                </span>
              </span>
              {th.unread > 0 && <span className="vs-badge">{th.unread}</span>}
            </button>
          ))}
        </div>
      ) : (
        <>
          <div className="vs-stream" ref={streamRef} onScroll={onScroll}>
            {channel === 'alliance' && !allianceId && <p className="vs-empty">{t('vestnik.chat.noAlliance')}</p>}
            {!visible.length && (channel !== 'alliance' || allianceId) && (
              <p className="vs-empty">{t('social.world.empty')}</p>
            )}
            {visible.map((m) => {
              const author = m.userId || m.from;
              const mine = author === userId;
              // 1.9.39: объявление о редком дропе — системная строка, а не
              // реплика игрока: без аватара, без меню жалоб, красным текстом.
              // Фразу собираем на клиенте из структуры, чтобы она читалась на
              // языке игрока; m.text остаётся запасным вариантом.
              if (m.event === 'hero_drop') {
                // Имя героя — по templateId из словаря heroName (фолбэк — heroName
                // из сообщения), чтобы и фраза, и герой читались на языке игрока.
                const key = `vestnik.chat.drop.${m.rarity}`;
                const hero = heroDisplayName(t, { templateId: m.templateId, name: m.heroName });
                const phrase = t(key, { name: m.userName || t('hub.lordDefault'), hero });
                return (
                  <div key={m.id} className={`vs-msg vs-msg--drop vs-msg--drop-${m.rarity}`}>
                    <p className="vs-drop">
                      <span className="vs-drop__icon" aria-hidden>{m.rarity === 'mythic' ? '🔱' : '⭐'}</span>
                      <span className="vs-drop__text">{phrase === key ? m.text : phrase}</span>
                      <span className="vs-msg__time">{hhmm(m.at)}</span>
                    </p>
                  </div>
                );
              }
              return (
                <div key={m.id} className={`vs-msg ${mine ? 'is-mine' : ''}`}>
                  {!mine && <PlayerAvatar templateId={m.avatar} className="vs-msg__avatar" />}
                  <div className="vs-msg__body">
                    <span className="vs-msg__head">
                      {!mine && <b className="vs-msg__name">{m.userName || t('hub.lordDefault')}</b>}
                      <span className="vs-msg__time">{hhmm(m.at)}</span>
                    </span>
                    <button
                      type="button"
                      className="vs-msg__bubble"
                      onClick={() => (mine ? null : setMenuFor(menuFor === m.id ? null : m.id))}
                    >
                      {m.text}
                    </button>
                    {menuFor === m.id && (
                      <div className="vs-msg__menu" role="menu">
                        <button type="button" role="menuitem" onClick={() => act('reply', m)}>
                          <img src={UI_ICON.reply} alt="" aria-hidden />{t('vestnik.chat.reply')}
                        </button>
                        <button type="button" role="menuitem" onClick={() => act('profile', m)}>{t('vestnik.chat.viewProfile')}</button>
                        <button type="button" role="menuitem" onClick={() => act('dm', m)}>{t('vestnik.chat.writeDm')}</button>
                        <button type="button" role="menuitem" onClick={() => act('friend', m)}>{t('social.search.add')}</button>
                        <button type="button" role="menuitem" onClick={() => { setMenuFor(null); setMuteTarget(m); }}>{t('vestnik.chat.hide')}</button>
                        <button type="button" role="menuitem" className="vs-msg__menu-danger" onClick={() => act('report', m)}>
                          <img src={UI_ICON.report} alt="" aria-hidden />{t('vestnik.chat.report')}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {hasNew && (
            <button type="button" className="vs-new-pill" onClick={toBottom}>{t('vestnik.chat.newMessages')} ↓</button>
          )}

          {replyTo && (
            <div className="vs-reply-bar">
              <span>↪ {replyTo.userName}: {String(replyTo.text).slice(0, 40)}</span>
              <button type="button" onClick={() => setReplyTo(null)} aria-label={t('common.close')}>✕</button>
            </div>
          )}

          <div className="vs-composer">
            <input
              className="vs-input"
              value={text}
              maxLength={280}
              placeholder={composerPlaceholder}
              disabled={channel === 'alliance' && !allianceId}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } }}
              aria-label={composerPlaceholder}
            />
            <button
              type="button"
              className="vs-send"
              disabled={busy || !text.trim() || (channel === 'alliance' && !allianceId)}
              onClick={send}
              aria-label={t('vestnik.chat.send')}
            >
              ➤
            </button>
          </div>
        </>
      )}
    </div>
  );
}
