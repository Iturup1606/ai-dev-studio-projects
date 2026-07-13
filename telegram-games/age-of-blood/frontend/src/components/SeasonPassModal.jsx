import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../utils/api';
import { useBodyScrollLock } from './GameButton';
import ResourceIcon from './ResourceIcon';
import { fmt } from '../app/gameUiShared';
import { seasonPassAsset } from '../utils/imageAssets';
import './SeasonPassModal.css';

/** Season-pass reward image with emoji fallback. */
function SpImg({ src, emoji, cls }) {
  if (!src) return <span className={cls} aria-hidden>{emoji}</span>;
  return (
    <img
      className={`${cls} ${cls}--img`}
      src={src}
      alt=""
      aria-hidden
      onError={(e) => { e.currentTarget.replaceWith(document.createTextNode(emoji)); }}
    />
  );
}

const TRACKS = [
  { key: 'free', label: 'FREE', mult: '×1' },
  { key: 'gold', label: 'GOLD PASS', mult: '×2' },
  { key: 'diamond', label: 'DIAMOND PASS', mult: '×3' },
];

const RARITY = {
  rare: { color: '#5aa7e0', label: 'Редкий' },
  epic: { color: '#b27cff', label: 'Эпический' },
  legendary: { color: '#f6cd5f', label: 'Легенд.' },
  mythic: { color: '#ff6b9d', label: 'Мифик' },
};

function countdown(ms) {
  const totalMin = Math.max(0, Math.ceil(ms / 60000));
  const d = Math.floor(totalMin / (60 * 24));
  const h = Math.floor((totalMin % (60 * 24)) / 60);
  if (d > 0) return `${d}д ${h}ч`;
  if (h > 0) return `${h}ч`;
  return `${totalMin}м`;
}

/** Компактный визуал одной награды (ресурс / герой / шмот). */
function RewardBits({ reward }) {
  if (!reward) return <span className="sp-reward-bit sp-reward-bit--empty">—</span>;
  const bits = [];
  if (reward.hero) {
    const r = RARITY[reward.hero] || RARITY.rare;
    bits.push(
      <span key="hero" className="sp-reward-bit sp-reward-bit--unit" style={{ '--r': r.color }}>
        <SpImg src={seasonPassAsset('rewardHero')} emoji="🦸" cls="sp-reward-card" />
        <b>Герой</b>
      </span>,
    );
  }
  if (reward.gear) {
    const r = RARITY[reward.gear] || RARITY.rare;
    bits.push(
      <span key="gear" className="sp-reward-bit sp-reward-bit--unit" style={{ '--r': r.color }}>
        <SpImg src={seasonPassAsset('rewardGear')} emoji="⚔️" cls="sp-reward-card" />
        <b>Шмот</b>
      </span>,
    );
  }
  const resRows = [
    ['gold', 'gold'], ['crystals', 'crystals'], ['wood', 'wood'], ['stone', 'stone'],
  ];
  for (const [key, iconType] of resRows) {
    if (reward[key]) {
      bits.push(
        <span key={key} className="sp-reward-bit">
          <ResourceIcon type={iconType} size="xs" className="sp-reward-icon" />
          <b>{fmt(reward[key])}</b>
        </span>,
      );
    }
  }
  if (reward.summonCards) {
    bits.push(<span key="sc" className="sp-reward-bit"><SpImg src={seasonPassAsset('rewardSummonCards')} emoji="🎴" cls="sp-reward-emoji" /><b>{reward.summonCards}</b></span>);
  }
  if (reward.heroDust) {
    bits.push(<span key="hd" className="sp-reward-bit"><SpImg src={seasonPassAsset('rewardHeroDust')} emoji="✨" cls="sp-reward-emoji" /><b>{reward.heroDust}</b></span>);
  }
  return <>{bits}</>;
}

export default function SeasonPassModal({ userId, onClose, onUserUpdate }) {
  useBodyScrollLock(true);
  const [sp, setSp] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [flash, setFlash] = useState(null); // {day, track}
  const gridRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const d = await api(`/api/season-pass/${userId}`);
      setSp(d.seasonPass);
      if (d.user) onUserUpdate?.(d.user);
    } catch (e) { setMsg(e.message || 'Ошибка загрузки'); }
  }, [userId, onUserUpdate]);

  useEffect(() => { load(); }, [load]);

  // Проскроллить к текущему дню при открытии.
  useEffect(() => {
    if (sp && gridRef.current) {
      const el = gridRef.current.querySelector('.sp-row--current');
      if (el) el.scrollIntoView({ block: 'center' });
    }
  }, [sp?.currentDay]); // eslint-disable-line react-hooks/exhaustive-deps

  function toast(t) { setMsg(t); setTimeout(() => setMsg(''), 2200); }

  async function claim(day, track) {
    if (busy) return;
    setBusy(true);
    try {
      const d = await api('/api/season-pass/claim', { userId, day, track });
      setSp(d.seasonPass);
      if (d.user) onUserUpdate?.(d.user);
      setFlash({ day, track });
      setTimeout(() => setFlash(null), 700);
    } catch (e) { toast(e.message || 'Не удалось получить'); }
    setBusy(false);
  }

  async function buyPass(tier) {
    if (busy) return;
    setBusy(true);
    try {
      const d = await api('/api/season-pass/buy', { userId, tier });
      setSp(d.seasonPass);
      if (d.user) onUserUpdate?.(d.user);
      toast(tier === 'diamond' ? 'Diamond Pass активирован!' : 'Gold Pass активирован!');
    } catch (e) { toast(e.message || 'Покупка не удалась'); }
    setBusy(false);
  }

  async function claimAll() {
    if (busy) return;
    setBusy(true);
    try {
      const d = await api('/api/season-pass/claim-all', { userId });
      setSp(d.seasonPass);
      if (d.user) onUserUpdate?.(d.user);
      toast(`Получено наград: ${d.claimedCount}`);
    } catch (e) { toast(e.message || 'Не удалось'); }
    setBusy(false);
  }

  const body = (
    <div className="sp-overlay" onClick={onClose}>
      <div className="sp-modal" onClick={(e) => e.stopPropagation()}>
        <header className="sp-head">
          <div className="sp-head__title">🎟️ Season Pass</div>
          <button type="button" className="sp-head__close" onClick={onClose} aria-label="Закрыть">✕</button>
        </header>
        {seasonPassAsset('banner') && (
          <img
            className="sp-banner"
            src={seasonPassAsset('banner')}
            alt=""
            onError={(e) => { e.currentTarget.style.display = 'none'; }}
          />
        )}

        {!sp ? (
          <p className="sp-loading">{msg || 'Загрузка пропуска…'}</p>
        ) : (
          <>
            <div className="sp-subhead">
              <span className="sp-subhead__timer">⏳ {countdown(sp.msRemaining)}</span>
              <span className="sp-subhead__day">День {sp.currentDay} / {sp.totalDays}</span>
            </div>

            {/* Заголовки дорожек + покупка */}
            <div className="sp-tracks">
              <div className="sp-track-col sp-track-col--daylabel" />
              {TRACKS.map((tr) => {
                const owned = tr.key === 'free' ? true : (tr.key === 'gold' ? sp.goldOwned : sp.diamondOwned);
                const price = tr.key === 'gold' ? sp.goldPrice : sp.diamondPrice;
                return (
                  <div key={tr.key} className={`sp-track-col sp-track-col--${tr.key} ${owned ? 'sp-track-col--owned' : ''}`}>
                    <div className="sp-track-name">
                      <SpImg
                        src={seasonPassAsset(`track${tr.key.charAt(0).toUpperCase()}${tr.key.slice(1)}`)}
                        emoji=""
                        cls="sp-track-icon"
                      />
                      {tr.label}<span className="sp-track-mult">{tr.mult}</span>
                    </div>
                    {tr.key !== 'free' && (
                      owned ? (
                        <div className="sp-track-owned">✓ Активен</div>
                      ) : (
                        <button type="button" className={`sp-buy-btn sp-buy-btn--${tr.key}`} disabled={busy} onClick={() => buyPass(tr.key)}>
                          <ResourceIcon type="crystals" size="xs" /> {fmt(price)}
                        </button>
                      )
                    )}
                  </div>
                );
              })}
            </div>

            {/* Дни */}
            <div className="sp-grid" ref={gridRef}>
              {sp.days.map((row) => (
                <div key={row.day} className={`sp-row ${row.unlocked ? '' : 'sp-row--locked'} ${row.day === sp.currentDay ? 'sp-row--current' : ''}`}>
                  <div className="sp-daylabel">
                    <span className="sp-daylabel__d">DAY</span>
                    <span className="sp-daylabel__n">{row.day}</span>
                  </div>
                  {TRACKS.map((tr) => {
                    const cell = row[tr.key];
                    const cls = [
                      'sp-cell',
                      `sp-cell--${tr.key}`,
                      cell.claimed ? 'sp-cell--claimed' : '',
                      cell.claimable ? 'sp-cell--claimable' : '',
                      (flash && flash.day === row.day && flash.track === tr.key) ? 'sp-cell--flash' : '',
                    ].filter(Boolean).join(' ');
                    return (
                      <button
                        key={tr.key}
                        type="button"
                        className={cls}
                        disabled={!cell.claimable || busy}
                        onClick={() => cell.claimable && claim(row.day, tr.key)}
                      >
                        <span className="sp-cell__reward"><RewardBits reward={cell.reward} /></span>
                        {cell.claimed && <span className="sp-cell__check" aria-hidden>✓</span>}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>

            <div className="sp-foot">
              {msg && <p className="sp-toast">{msg}</p>}
              <button
                type="button"
                className="sp-claimall"
                disabled={busy || sp.unclaimedCount === 0}
                onClick={claimAll}
              >
                🎁 Забрать всё доступное{sp.unclaimedCount > 0 ? ` (${sp.unclaimedCount})` : ''}
                <span className="sp-claimall__cost"><ResourceIcon type="crystals" size="xs" /> {fmt(sp.claimAllCost)}</span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );

  return createPortal(body, document.body);
}
