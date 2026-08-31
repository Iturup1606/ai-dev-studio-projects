import React, { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../i18n';
import { LOCALE_OPTIONS } from '../i18n/localeOptions';
import { api } from '../utils/api.js';
import { assetUrl } from '../utils/imageAssets';
import { TAB_ICONS } from '../constants/tabIcons';
import ResourceIcon from '../components/ResourceIcon';
import CombatStatsPanel from '../components/CombatStatsPanel';
import { AllianceEmblem } from '../components/AllianceEmblem';
import { InfoTip, useInfo } from '../components/InfoTooltip';
import DisabledCtaHint from '../components/DisabledCtaHint';
import { MATERIAL_CRAFT_RECIPES } from '../utils/backpackItems';
import { talentName } from '../utils/equipText';
import {
  heroCodexPortraitSrc, heroCardInsertSrc, resolveLordAvatar, resolveLordAvatarTemplateId,
} from '../data/heroesCatalog';
import TabTitleRow from '../components/TabTitleRow';
import AccountUpgrade from '../components/AccountUpgrade';
import PurchaseHistorySection from '../components/PurchaseHistorySection';
import { estimateHeroPower } from '../components/HeroCard';
import { fmt } from '../app/gameUiShared';

const LazyWeb3TokenPanel = lazy(() => import('../components/Web3TokenPanel'));

// Сгенерированные иконки (1.5.8) вместо emoji: достижения и Power chests.
const ACH_ICON_NAME = {
  battles_won: 'sword', heroes_collected: 'hero', lord_level: 'crown',
  floors_cleared: 'map', tower_floor: 'tower', friends_invited: 'friends',
};
const CHEST_TIER_ICON_NAME = {
  t1: 'chest-bronze', t2: 'chest-silver', t3: 'chest-gold', t4: 'chest-hero', t5: 'chest-legend',
};
const miscIcon = (name, cls) => (
  <img className={cls} src={assetUrl(`/images/ui/misc/icon-${name}.webp`)} alt="" aria-hidden loading="lazy" />
);

const BattleScene = lazy(() => import('../components/BattleScene'));

// Full player id for display. Numeric guest ids (`guest_10000001`) are shown as
// `#10000001`; anything else is shown verbatim (never truncated).
export function formatPlayerId(id) {
  if (!id) return '';
  const s = String(id);
  const guestNum = s.match(/^guest_(\d+)$/);
  if (guestNum) return `#${guestNum[1]}`;
  return s;
}

// Isolates an async/lazy child (e.g. the Web3 token panel) so a render-time
// throw there degrades to a small inline notice instead of unmounting the whole
// profile to the global ErrorBoundary. Does not alter children in the happy path.
class ProfileSubtreeBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error, info) {
    // eslint-disable-next-line no-console
    console.error('[ProfileSubtreeBoundary]', error, info?.componentStack);
  }
  render() {
    if (this.state.failed) return this.props.fallback ?? null;
    return this.props.children;
  }
}

export function RankChestsSection({ userId, power, onClaimed }) {
  const { t } = useI18n();
  const [tiers, setTiers] = useState(null);
  const [msg, setMsg]     = useState('');

  const load = useCallback(async () => {
    try {
      const data = await api(`/api/rank/tiers/${userId}`);
      setTiers(data.tiers);
    } catch {}
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  async function handleClaim(tierId) {
    try {
      const data = await api('/api/rank/claim', { userId, tierId });
      setMsg(t('profileExtra.chestGot', { name: data.tier?.id && t(`profileExtra.powerChest.${data.tier.id}`) !== `profileExtra.powerChest.${data.tier.id}` ? t(`profileExtra.powerChest.${data.tier.id}`) : data.tier?.name }));
      setTimeout(() => setMsg(''), 2000);
      onClaimed(data);
      load();
    } catch (e) { setMsg(e.message); setTimeout(() => setMsg(''), 2000); }
  }

  if (!tiers) return null;

  return (
    <div className="rank-chests">
      <h3 className="section-title">{t('profileExtra.chestsTitle')}</h3>
      {msg && <p className="forge-msg">{msg}</p>}
      <div className="rank-chest-list">
        {tiers.map(tier => (
          <div key={tier.id} className={`rank-chest-card ${!tier.unlocked ? 'rank-chest-locked' : ''} ${tier.claimed ? 'rank-chest-claimed' : ''}`}>
            {CHEST_TIER_ICON_NAME[tier.id]
              ? miscIcon(CHEST_TIER_ICON_NAME[tier.id], 'rank-chest-iconimg')
              : <span className="rank-chest-icon">{tier.icon}</span>}
            <div className="rank-chest-info">
              <p className="rank-chest-name">{t(`profileExtra.powerChest.${tier.id}`) !== `profileExtra.powerChest.${tier.id}` ? t(`profileExtra.powerChest.${tier.id}`) : tier.name}</p>
              <p className="rank-chest-req">{t('profileExtra.chestReq', { power: fmt(tier.minPower) })}</p>
              <p className="rank-chest-reward">
                <ResourceIcon type="gold" size="sm" /> {fmt(tier.gold)} · <ResourceIcon type="crystals" size="sm" /> {fmt(tier.crystals)}
              </p>
            </div>
            {tier.claimed ? (
              <span className="rank-chest-done">✓</span>
            ) : tier.unlocked ? (
              <button className="btn-tiny" onClick={() => handleClaim(tier.id)}>{t('profileExtra.chestClaim')}</button>
            ) : (
              miscIcon('locked', 'rank-chest-lockimg')
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export function InviteFriendSection({ referralCount, referralJoined = 0, userId }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  // Список приглашённых с именами и прогрессом до награды. Тянем с сервера:
  // имена/уровни всегда актуальные, и игрок видит, кого именно он привёл.
  const [friends, setFriends] = useState(null);
  const [req, setReq] = useState({ lordLevel: 15, wins: 5 });
  // 1.9.44: награда за друга бралась не с сервера, а была ВПИСАНА в разметку
  // (+3000 золота и +50 алмазов). После подъёма награды 50 → 150 профиль
  // продолжал обещать 50 — та же болезнь с копиями значений, что была у
  // бонусов замка и времени стройки. Теперь число одно и приходит с сервера.
  const [refReward, setRefReward] = useState(null);
  useEffect(() => {
    if (!userId) return undefined;
    let alive = true;
    api(`/api/referral/friends/${encodeURIComponent(userId)}`)
      .then((d) => {
        if (!alive) return;
        setFriends(Array.isArray(d?.friends) ? d.friends : []);
        if (d?.requirement) setReq(d.requirement);
        if (d?.reward) setRefReward(d.reward);
      })
      .catch(() => { if (alive) setFriends([]); });
    return () => { alive = false; };
  }, [userId]);
  const joinedTotal = friends ? friends.length : referralJoined;
  const qualifiedTotal = friends ? friends.filter((f) => f.qualified).length : referralCount;
  // Персональная реф-ссылка: <origin><path>?ref=<userId>. Работает в браузере —
  // getReferralFromStartParam() на входе прочитает ?ref= и передаст на /api/init.
  const inviteLink = (() => {
    try {
      const base = window.location.origin + window.location.pathname;
      return `${base}?ref=${encodeURIComponent(userId || '')}`;
    } catch { return ''; }
  })();

  async function handleInvite(e) {
    e.preventDefault();
    if (!inviteLink) return;
    // Пробуем системный «поделиться», иначе копируем в буфер, иначе — ручной ввод.
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Age of Blood', url: inviteLink });
        return;
      }
    } catch { /* пользователь отменил share — падаем в копирование */ }
    try {
      await navigator.clipboard.writeText(inviteLink);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt(t('profileExtra.inviteManual', { link: inviteLink }), inviteLink);
    }
  }

  return (
    <div className="invite-card">
      <div className="invite-card-left">
        <span className="invite-icon">👥</span>
        <div>
          <p className="invite-title">{t('profileExtra.inviteTitle')}</p>
          <p className="invite-sub">
            +{fmt(refReward?.gold ?? 0)} <ResourceIcon type="gold" size="sm" className="invite-sub__icon" /> {t('profileExtra.inviteAnd')} +{refReward?.crystals ?? 0} <ResourceIcon type="crystals" size="sm" className="invite-sub__icon" /> {t('profileExtra.invitePer', { count: referralCount })}
          </p>
          {/* Присоединившиеся видны сразу; «засчитано» — после квалификации друга. */}
          <p className="invite-stats" style={{ margin: '4px 0 0', fontSize: 11, fontWeight: 700, color: 'var(--gold-bright, #f6cd5f)' }}>
            {t('profileExtra.inviteStats', { joined: joinedTotal, qualified: qualifiedTotal })}
          </p>
          {/* Условие награды — иначе «друг зашёл, а награды нет» выглядит багом. */}
          <p className="invite-req" style={{ margin: '3px 0 0', fontSize: 11, color: 'var(--text-muted, #9aa6bf)' }}>
            ℹ️ {t('profileExtra.inviteReq', { level: req.lordLevel, wins: req.wins })}
          </p>
          {/* Имена приглашённых + их прогресс до награды. */}
          {friends && friends.length > 0 && (
            <ul className="invite-friends" style={{ margin: '6px 0 0', padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 3 }}>
              {friends.slice(0, 10).map((f) => (
                <li key={f.id} style={{ fontSize: 11, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 700, color: 'var(--text-main, #e8e2d4)' }}>{f.name}</span>
                  {f.qualified ? (
                    <span style={{ color: '#58c25c', fontWeight: 700 }}>✓ {t('profileExtra.inviteCredited')}</span>
                  ) : (
                    <span style={{ color: 'var(--text-muted, #9aa6bf)' }}>
                      {t('profileExtra.inviteProgress', { level: f.lordLevel, needLevel: req.lordLevel, wins: f.wins, needWins: req.wins })}
                    </span>
                  )}
                </li>
              ))}
              {friends.length > 10 && (
                <li style={{ fontSize: 11, color: 'var(--text-muted, #9aa6bf)' }}>+{friends.length - 10}…</li>
              )}
            </ul>
          )}
          <p className="invite-link-preview" style={{ margin: '6px 0 0', fontSize: 11, color: 'var(--text-muted, #9aa6bf)', wordBreak: 'break-all' }}>{inviteLink}</p>
        </div>
      </div>
      <button
        type="button"
        className="btn-tiny invite-card__invite-btn"
        onClick={handleInvite}
      >
        {copied ? '✓' : t('profileExtra.inviteBtn')}
      </button>
    </div>
  );
}

// Карточка альянса в профиле: эмблема + название + роль игрока, тап уводит
// в альянс. Без гильдии — CTA «Найти альянс». guildId приходит с publicState,
// сама карточка гильдии (эмблема/роль) тянется отдельным лёгким запросом —
// тем же /api/guild/mine, что использует вкладка альянса.
export function AllianceCard({ userId, guildId, onNavigateGuild }) {
  const { t } = useI18n();
  const [guild, setGuild] = useState(null);

  useEffect(() => {
    if (!guildId) { setGuild(null); return undefined; }
    let alive = true;
    api(`/api/guild/mine/${encodeURIComponent(userId)}`)
      .then((d) => { if (alive) setGuild(d?.guild || null); })
      .catch(() => { if (alive) setGuild(null); });
    return () => { alive = false; };
  }, [userId, guildId]);

  if (!guildId) {
    return (
      <button type="button" className="profile-alliance-card profile-alliance-card--empty" onClick={onNavigateGuild}>
        <span className="profile-alliance-card__icon">🛡️</span>
        <span className="profile-alliance-card__find">{t('profile.allianceFind')}</span>
        <span className="profile-alliance-card__arrow">›</span>
      </button>
    );
  }
  // Гильдия ещё грузится или пропала (висячий guildId) — молчим, не мигаем пустой карточкой.
  if (!guild) return null;

  const myRole = (guild.members || []).find((m) => m.id === userId);

  return (
    <button type="button" className="profile-alliance-card" onClick={onNavigateGuild} aria-label={t('profile.allianceOpen')}>
      <AllianceEmblem emblem={guild.emblem} size={44} />
      <span className="profile-alliance-card__body">
        <span className="profile-alliance-card__name">[{guild.tag}] {guild.name}</span>
        <span className="profile-alliance-card__role">{myRole?.roleKey ? t(myRole.roleKey) : t(`alliance.roles.${myRole?.role || 'recruit'}`)}</span>
      </span>
      <span className="profile-alliance-card__arrow">›</span>
    </button>
  );
}

export function formatVipPerks(tier, t = null) {
  // Only live perks. The gold→diamond "shopDiscount" was removed as a dead
  // privilege — the mechanic it discounted does not exist.
  const perks = [];
  if (tier.bonusIncome > 0) perks.push(t ? t('profileExtra.vipIncome', { pct: Math.round(tier.bonusIncome * 100) }) : `+${Math.round(tier.bonusIncome * 100)}% к доходу зданий`);
  if (tier.bonusCombat > 0) perks.push(t ? t('profileExtra.vipCombat', { pct: Math.round(tier.bonusCombat * 100) }) : `+${Math.round(tier.bonusCombat * 100)}% к урону в PvE`);
  return perks;
}

export function VipPrivilegesBody({ levels, vip }) {
  const { t } = useI18n();
  const tiers = (levels || []).filter((lvl) => lvl.level > 0);
  return (
    <div className="vip-privileges">
      <p className="vip-privileges__intro">
        {t('profileExtra.vipIntro')}
      </p>
      {tiers.map((tier) => {
        const active = (vip?.level || 0) >= tier.level;
        return (
          <div key={tier.level} className={`vip-privileges__row ${active ? 'vip-privileges__row--active' : ''}`}>
            <div className="vip-privileges__head">
              <b>VIP {tier.level}</b>
              <span className="vip-privileges__need">{t('profileExtra.vipSpent', { n: fmt(tier.need) })}</span>
            </div>
            <ul className="vip-privileges__list">
              {formatVipPerks(tier, t).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

// Resize an image file client-side to a small square-ish thumbnail data URL.
// Prefers image/webp, falls back to image/jpeg when webp isn't supported.
function resizeImageFileToDataUrl(file, maxSize = 128, quality = 0.85) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('That file is not a valid image'));
      img.onload = () => {
        try {
          let width = img.naturalWidth || img.width;
          let height = img.naturalHeight || img.height;
          if (!width || !height) { reject(new Error('That file is not a valid image')); return; }
          const scale = Math.min(1, maxSize / Math.max(width, height));
          width = Math.max(1, Math.round(width * scale));
          height = Math.max(1, Math.round(height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) { reject(new Error('Could not process the image')); return; }
          ctx.drawImage(img, 0, 0, width, height);
          let dataUrl = '';
          try { dataUrl = canvas.toDataURL('image/webp', quality); } catch { dataUrl = ''; }
          if (!dataUrl || dataUrl.indexOf('data:image/webp') !== 0) {
            dataUrl = canvas.toDataURL('image/jpeg', quality);
          }
          resolve(dataUrl);
        } catch {
          reject(new Error('Could not process the image'));
        }
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function dataUrlByteSize(dataUrl) {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return dataUrl.length;
  const b64 = dataUrl.slice(comma + 1);
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - padding;
}

const AVATAR_MAX_BYTES = 45 * 1024;

const PROFILE_SETTINGS_CSS = `
.profile-settings {
  margin: 0;
  padding: 0;
}
.profile-settings .section-title { margin-top: 0; }
.profile-settings__row {
  padding: 12px 0;
  border-top: 1px solid rgba(200, 212, 232, 0.1);
}
.profile-settings__row:first-of-type { border-top: none; }
.profile-settings__label {
  margin: 0 0 6px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: var(--gold, #e8b94d);
}
.profile-settings__hint {
  margin: 0 0 8px;
  font-size: 12px;
  color: var(--text-dim, #9aa8c4);
}
.profile-settings__input {
  width: 100%;
  padding: 11px 12px;
  font-size: 14px;
  color: var(--text-main, #eef2ff);
  background: rgba(6, 10, 20, 0.7);
  border: 1px solid var(--border-silver, rgba(200, 212, 232, 0.25));
  border-radius: 12px;
  outline: none;
}
.profile-settings__input:focus { border-color: var(--gold-bright, #f6cd5f); }
.profile-settings__inline {
  display: flex;
  gap: 8px;
  align-items: stretch;
}
.profile-settings__inline .profile-settings__input { flex: 1 1 auto; min-width: 0; }
.profile-settings__inline .btn-tiny { flex: 0 0 auto; white-space: nowrap; }
.profile-settings__msg {
  margin: 8px 0 0;
  font-size: 12.5px;
  color: var(--silver-bright, #e8f0ff);
}
.profile-settings__row--avatar {
  display: flex;
  gap: 14px;
  align-items: flex-start;
}
.profile-settings__avatar-preview {
  flex: 0 0 auto;
  width: 64px;
  height: 64px;
  border-radius: 14px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(6, 10, 20, 0.7);
  border: 1px solid var(--border-gold, rgba(232, 185, 77, 0.45));
}
.profile-settings__avatar-preview img { width: 100%; height: 100%; object-fit: cover; }
.profile-settings__avatar-fallback { font-size: 30px; }
.profile-settings__avatar-body { flex: 1 1 auto; min-width: 0; }
.profile-settings__row--toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.profile-settings__switch {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px 6px 8px;
  border-radius: 999px;
  border: 1px solid var(--border-silver, rgba(200, 212, 232, 0.25));
  background: rgba(6, 10, 20, 0.7);
  cursor: pointer;
  color: var(--text-dim, #9aa8c4);
  transition: border-color 0.18s ease, color 0.18s ease;
}
.profile-settings__switch-knob {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--text-dim, #9aa8c4);
  transition: background 0.18s ease, transform 0.18s ease;
}
.profile-settings__switch-label {
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.5px;
  text-transform: uppercase;
}
.profile-settings__switch--on {
  border-color: var(--gold-bright, #f6cd5f);
  color: var(--gold-bright, #f6cd5f);
}
.profile-settings__switch--on .profile-settings__switch-knob {
  background: var(--gold-bright, #f6cd5f);
  transform: translateX(2px);
  box-shadow: 0 0 10px rgba(246, 205, 95, 0.6);
}
`;

const PROFILE_CONSUMABLES_CSS = `
.profile-craftbuffs {
  margin: 4px 0 12px;
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid rgba(120, 220, 150, 0.35);
  background: rgba(24, 48, 32, 0.5);
}
.profile-craftbuffs__title {
  margin: 0 0 6px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.5px;
  text-transform: uppercase;
  color: #7fe0a0;
}
.profile-craftbuffs__item {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  margin: 3px 0;
  font-size: 13px;
  color: var(--text-primary, #e8edf7);
}
.profile-craftbuffs__left { color: #9adcb2; font-weight: 600; white-space: nowrap; }
.profile-consumables { display: flex; flex-direction: column; gap: 8px; margin: 4px 0 12px; }
.profile-consumable {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid var(--border-gold, rgba(232, 185, 77, 0.28));
  background: var(--bg-panel-glass, rgba(12, 18, 36, 0.85));
}
.profile-consumable--rare { border-color: rgba(90, 160, 255, 0.5); }
.profile-consumable--epic { border-color: rgba(190, 120, 255, 0.5); }
.profile-consumable__icon { font-size: 26px; line-height: 1; flex-shrink: 0; }
.profile-consumable__info { flex: 1; min-width: 0; }
.profile-consumable__name { margin: 0; font-size: 14px; font-weight: 600; color: var(--text-primary, #e8edf7); }
.profile-consumable__count { color: var(--gold, #e8b94d); font-weight: 700; }
.profile-consumable__desc { margin: 2px 0 0; font-size: 12px; color: var(--text-muted, #9aa6bf); }
.profile-consumable__use { flex-shrink: 0; }
.profile-consumables__empty {
  margin: 4px 0 12px;
  font-size: 13px;
  color: var(--text-muted, #9aa6bf);
}
.profile-consumables__link {
  background: none;
  border: none;
  padding: 0;
  color: var(--gold, #e8b94d);
  font-weight: 600;
  text-decoration: underline;
  cursor: pointer;
}
`;

const PROFILE_REDESIGN_CSS = `
/* Сворачиваемые секции — компактный профиль */
.profile-collapse {
  margin: 10px 0;
  border-radius: 14px;
  border: 1px solid var(--border-gold, rgba(232,185,77,0.28));
  background: var(--bg-panel-glass, rgba(12,18,36,0.82));
  overflow: hidden;
}
.profile-collapse__head {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 13px 14px;
  background: none;
  border: none;
  color: var(--text-primary, #e8edf7);
  font-size: 15px;
  font-weight: 700;
  cursor: pointer;
  text-align: left;
}
.profile-collapse__title { flex: 1; display: flex; align-items: center; gap: 8px; }
.profile-collapse__icon { font-size: 17px; display: inline-flex; align-items: center; }
.profile-collapse__iconimg { width: 22px; height: 22px; object-fit: contain; display: block; }
.profile-collapse__badge {
  font-size: 12px;
  font-weight: 700;
  color: var(--gold, #e8b94d);
  background: rgba(232,185,77,0.14);
  padding: 2px 9px;
  border-radius: 999px;
}
.profile-collapse__chevron { color: var(--gold, #e8b94d); font-size: 13px; }
.profile-collapse__body { padding: 0 14px 14px; }

/* Смена имени */
.profile-rok-name-edit {
  margin-left: 8px;
  background: none;
  border: none;
  color: var(--gold, #e8b94d);
  font-size: 16px;
  cursor: pointer;
  opacity: 0.85;
  vertical-align: middle;
}
.profile-rok-name-edit:hover { opacity: 1; }
.profile-rename-sheet {
  max-width: 340px;
  width: 90%;
  padding: 20px;
  border-radius: 18px;
  border: 1px solid var(--border-gold, rgba(232,185,77,0.4));
  background: var(--bg-panel, rgba(14,20,38,0.98));
  text-align: center;
}
.profile-rename-sheet__title { margin: 0 0 4px; font-size: 18px; color: var(--gold, #e8b94d); }
.profile-rename-sheet__cost { margin: 0 0 12px; font-size: 13px; color: var(--text-muted, #9aa6bf); }
.profile-rename-sheet__input {
  width: 100%;
  padding: 11px 14px;
  border-radius: 10px;
  border: 1px solid rgba(200,212,232,0.25);
  background: rgba(8,12,24,0.7);
  color: #fff;
  font-size: 15px;
  text-align: center;
  box-sizing: border-box;
}
.profile-rename-sheet__error { margin: 8px 0 0; color: #ff8a8a; font-size: 13px; }
.profile-rename-sheet__actions { display: flex; gap: 10px; margin-top: 16px; }
.profile-rename-sheet__actions .btn { flex: 1; }

/* Косметика: выбор рамки/короны */
.profile-cosmetics__hint { margin: 0 0 10px; font-size: 12px; color: var(--text-muted, #9aa6bf); }
.profile-cosmetics__group-label {
  margin: 12px 0 8px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.5px;
  text-transform: uppercase;
  color: var(--gold, #e8b94d);
}
.profile-cosmetics__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(76px, 1fr));
  gap: 10px;
}
.profile-cosmetic-opt {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 10px 6px;
  border-radius: 12px;
  border: 1px solid rgba(200,212,232,0.16);
  background: rgba(10,16,30,0.6);
  cursor: pointer;
  min-height: 84px;
}
.profile-cosmetic-opt--active { border-color: var(--gold, #e8b94d); box-shadow: 0 0 12px rgba(232,185,77,0.4); }
.profile-cosmetic-opt--locked { opacity: 0.55; cursor: not-allowed; }
.profile-cosmetic-opt__frame {
  width: 42px; height: 42px; border-radius: 50%;
  background: radial-gradient(circle at 50% 35%, #2a3550, #131a2e);
  display: block;
}
.profile-cosmetic-opt__crown { height: 30px; display: flex; align-items: center; justify-content: center; font-size: 22px; }
.profile-cosmetic-opt__crown img { width: 30px; height: 30px; object-fit: contain; }
.profile-crown-glyph { font-size: 24px; line-height: 1; }
.profile-cosmetic-opt__label { font-size: 11px; color: var(--text-primary, #e8edf7); text-align: center; }
.profile-cosmetic-opt__lock { font-size: 9px; color: var(--text-muted, #9aa6bf); text-align: center; }

/* Рамки аватара (варианты) */
.profile-rok-avatar-frame--frame_bronze { box-shadow: 0 0 0 3px #c77b3a, 0 0 14px rgba(199,123,58,0.6); }
.profile-rok-avatar-frame--frame_silver { box-shadow: 0 0 0 3px #cfd6de, 0 0 14px rgba(207,214,222,0.6); }
.profile-rok-avatar-frame--frame_gold { box-shadow: 0 0 0 3px #e8b94d, 0 0 16px rgba(232,185,77,0.7); }
.profile-rok-avatar-frame--frame_mythic { box-shadow: 0 0 0 3px #7ce0ff, 0 0 20px rgba(124,224,255,0.85); animation: profileMythicPulse 2.4s ease-in-out infinite; }
.profile-rok-avatar-frame--season_elite_frame { box-shadow: 0 0 0 3px #b06cff, 0 0 16px rgba(176,108,255,0.7); }
.profile-rok-avatar-frame--founder_frame { box-shadow: 0 0 0 3px #e8b94d, 0 0 14px rgba(232,185,77,0.65); }
.profile-rok-avatar-frame--beta_winner_frame { box-shadow: 0 0 0 3px #d4323e, 0 0 22px rgba(218,54,63,0.82); }
@keyframes profileMythicPulse {
  0%,100% { box-shadow: 0 0 0 3px #7ce0ff, 0 0 14px rgba(124,224,255,0.55); }
  50% { box-shadow: 0 0 0 3px #a8ecff, 0 0 26px rgba(124,224,255,0.95); }
}
/* Короны (CSS-глиф) поверх аватара */
.profile-rok-avatar-frame .profile-cosmetic-crown--css {
  position: absolute; top: -16px; left: 50%; transform: translateX(-50%);
  font-size: 22px; z-index: 4;
}
.profile-crown--crown_bronze { color: #e0954f; text-shadow: 0 0 6px rgba(224,149,79,0.85); }
.profile-crown--crown_silver { color: #dfe6ee; text-shadow: 0 0 6px rgba(223,230,238,0.85); }
.profile-crown--crown_gold { color: #f6cd5f; text-shadow: 0 0 8px rgba(246,205,95,0.9); }
.profile-cosmetic-crown--beta { top: -38px; left: 13px; width: 84px; height: 58px; }

/* Достижения / медали */
.profile-achievements { display: flex; flex-direction: column; gap: 8px; }
.profile-ach {
  display: flex; align-items: center; gap: 10px;
  padding: 10px 12px; border-radius: 12px;
  border: 1px solid rgba(200,212,232,0.14);
  background: rgba(12,18,34,0.6);
}
.profile-ach--maxed { border-color: rgba(232,185,77,0.4); background: rgba(40,32,14,0.45); }
.profile-ach__icon { font-size: 22px; flex-shrink: 0; }
.profile-ach__iconimg { width: 30px; height: 30px; object-fit: contain; flex-shrink: 0; }
.profile-ach__body { flex: 1; min-width: 0; }
.profile-ach__name { margin: 0 0 4px; font-size: 13px; font-weight: 600; color: var(--text-primary, #e8edf7); }
.profile-ach__tier { font-weight: 400; color: var(--text-muted, #9aa6bf); font-size: 11px; }
.profile-ach__track { height: 6px; border-radius: 4px; background: rgba(8,12,24,0.7); overflow: hidden; }
.profile-ach__fill { height: 100%; border-radius: 4px; background: linear-gradient(90deg, #c98a2a, #f6cd5f); }
.profile-ach__val { margin: 4px 0 0; font-size: 11px; color: var(--text-muted, #9aa6bf); }
.profile-ach__claim {
  flex-shrink: 0; background: linear-gradient(135deg, #f6cd5f, #e8a63a); color: #1a1226; font-weight: 700;
}
.profile-ach__check { flex-shrink: 0; color: #6fcf97; font-size: 18px; font-weight: 700; }
.profile-ach__reward { flex-shrink: 0; font-size: 12px; color: var(--text-muted, #9aa6bf); display: inline-flex; align-items: center; gap: 3px; }

/* Титул под ником + пикер титулов */
.profile-rok-title {
  margin: 2px 0 0; text-align: center; font-size: 12px; font-weight: 600;
  color: var(--gold, #e8b94d); letter-spacing: 0.5px; text-transform: uppercase;
  text-shadow: 0 0 8px rgba(232,185,77,0.35);
}
.profile-titles { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
.profile-title-opt {
  padding: 6px 12px; border-radius: 999px; font-size: 12px;
  border: 1px solid rgba(200,212,232,0.18); background: rgba(10,16,30,0.6);
  color: var(--text-primary, #e8edf7); cursor: pointer;
}
.profile-title-opt--active { border-color: var(--gold, #e8b94d); background: rgba(232,185,77,0.16); color: #f6cd5f; }
.profile-title-opt--locked { opacity: 0.5; cursor: not-allowed; }

/* Swatch previews — a framed mini-avatar so no option is an empty circle */
.profile-cosmetic-opt__frame { position: relative; overflow: visible; }
.profile-cosmetic-opt__frame-inner {
  position: absolute; inset: 3px; border-radius: 50%; overflow: hidden;
  display: flex; align-items: center; justify-content: center;
  background: radial-gradient(circle at 50% 32%, #33405f, #10152400);
}
.profile-cosmetic-opt__frame-inner img { width: 100%; height: 100%; object-fit: cover; }
.profile-cosmetic-opt__frame-ph { font-size: 20px; opacity: 0.7; }
.profile-cosmetic-opt__frame-art {
  position: absolute; inset: -4px; width: calc(100% + 8px); height: calc(100% + 8px);
  object-fit: contain; pointer-events: none; z-index: 3;
}
.profile-cosmetic-opt__crown--none { color: var(--text-muted, #8a94ab); opacity: 0.7; }
.profile-cosmetic-opt__worn {
  font-size: 9px; color: var(--gold, #e8b94d); font-weight: 700; text-align: center;
}

/* Draft preview + apply/cancel */
.profile-cosmetics__preview {
  display: flex; align-items: center; gap: 18px;
  padding: 14px; margin-bottom: 14px;
  border: 1px solid rgba(160,130,220,0.22); border-radius: 14px;
  background: rgba(20,15,30,0.5);
}
.profile-cosmetics__preview-avatar { position: relative; width: 96px; height: 96px; flex: 0 0 auto; }
.profile-cosmetics__preview-actions { display: flex; flex-direction: column; gap: 8px; }
.profile-cosmetics__apply {
  padding: 10px 20px; border: 0; border-radius: 9px; cursor: pointer;
  background: var(--gold, #e8b94d); color: #201400; font-weight: 700; font-size: 0.9rem;
}
.profile-cosmetics__apply:disabled { opacity: 0.4; cursor: default; }
.profile-cosmetics__cancel {
  padding: 8px 20px; border: 1px solid rgba(200,180,240,0.25); border-radius: 9px;
  background: transparent; color: #c9bce6; font-size: 0.85rem; cursor: pointer;
}

/* Живой фон профиля — туман, огонь, пепел, свет по краям */
.profile-tab { position: relative; }
.profile-tab > *:not(.profile-ambient) { position: relative; z-index: 1; }
.profile-ambient {
  position: absolute;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  overflow: hidden;
  border-radius: inherit;
}
.profile-ambient__fog {
  position: absolute;
  inset: -25%;
  background:
    radial-gradient(closest-side at 28% 22%, rgba(120,140,185,0.09), transparent 62%),
    radial-gradient(closest-side at 74% 58%, rgba(90,110,165,0.08), transparent 62%),
    radial-gradient(closest-side at 55% 85%, rgba(70,90,140,0.06), transparent 60%);
  animation: profileFog 26s ease-in-out infinite alternate;
}
@keyframes profileFog {
  from { transform: translate3d(-3%, 1%, 0) scale(1.02); }
  to { transform: translate3d(3%, -2%, 0) scale(1.06); }
}
.profile-ambient__fire {
  position: absolute;
  left: 50%;
  bottom: -12%;
  width: 78%;
  height: 42%;
  transform: translateX(-50%);
  background: radial-gradient(ellipse at center bottom, rgba(232,120,42,0.17), rgba(200,60,30,0.06) 46%, transparent 72%);
  filter: blur(7px);
  animation: profileFire 4.6s ease-in-out infinite;
}
@keyframes profileFire {
  0%, 100% { opacity: 0.5; transform: translateX(-50%) scaleY(1); }
  45% { opacity: 0.85; transform: translateX(-50%) scaleY(1.09); }
  70% { opacity: 0.62; transform: translateX(-51%) scaleY(1.02); }
}
.profile-ambient__edge {
  position: absolute;
  inset: 0;
  box-shadow: inset 0 0 70px 10px rgba(232,185,77,0.05);
  background: linear-gradient(120deg, transparent 42%, rgba(232,185,77,0.055) 50%, transparent 58%);
  background-size: 320% 320%;
  animation: profileEdge 13s linear infinite;
}
@keyframes profileEdge {
  from { background-position: 0% 0%; }
  to { background-position: 320% 320%; }
}
.profile-ambient__ash {
  position: absolute;
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: rgba(255,190,120,0.55);
  box-shadow: 0 0 5px rgba(255,170,90,0.6);
  opacity: 0;
  animation: profileAsh linear infinite;
}
@keyframes profileAsh {
  0% { opacity: 0; transform: translateY(0) translateX(0); }
  12% { opacity: 0.75; }
  88% { opacity: 0.45; }
  100% { opacity: 0; transform: translateY(-140px) translateX(16px); }
}
.profile-ambient__ash--1 { left: 12%; bottom: 8%; animation-duration: 9s; animation-delay: 0s; }
.profile-ambient__ash--2 { left: 33%; bottom: 5%; animation-duration: 11s; animation-delay: 2s; }
.profile-ambient__ash--3 { left: 57%; bottom: 12%; animation-duration: 10s; animation-delay: 4s; }
.profile-ambient__ash--4 { left: 78%; bottom: 7%; animation-duration: 12s; animation-delay: 1.5s; }
.profile-ambient__ash--5 { left: 45%; bottom: 16%; animation-duration: 8.5s; animation-delay: 3s; }
.profile-ambient__ash--6 { left: 88%; bottom: 11%; animation-duration: 13s; animation-delay: 5s; }
@media (prefers-reduced-motion: reduce) {
  .profile-ambient__fog, .profile-ambient__fire, .profile-ambient__edge, .profile-ambient__ash { animation: none; }
  .profile-ambient__ash { opacity: 0.3; }
}

/* Премиум-карточка силы и XP */
.profile-tab .profile-rok-power-row {
  position: relative;
  overflow: hidden;
  border: 1px solid rgba(246,205,95,0.28);
  background: linear-gradient(135deg, rgba(40,32,14,0.55), rgba(18,14,8,0.5));
  box-shadow: 0 0 18px rgba(246,205,95,0.1), inset 0 0 20px rgba(246,205,95,0.05);
}
.profile-tab .profile-rok-power-row::after {
  content: '';
  position: absolute; inset: 0;
  background: linear-gradient(115deg, transparent 42%, rgba(255,220,130,0.14) 50%, transparent 58%);
  background-size: 250% 100%;
  animation: profileShine 6s linear infinite;
  pointer-events: none;
}
@keyframes profileShine { from { background-position: 130% 0; } to { background-position: -130% 0; } }
.profile-tab .profile-rok-power-icon {
  animation: profilePowerPulse 2.6s ease-in-out infinite;
}
@keyframes profilePowerPulse {
  0%, 100% { filter: drop-shadow(0 0 5px rgba(246,205,95,0.7)); transform: scale(1); }
  50% { filter: drop-shadow(0 0 13px rgba(255,205,95,1)); transform: scale(1.08); }
}
.profile-tab .profile-rok-xp-bar { overflow: visible; }
.profile-tab .profile-rok-xp-bar .profile-xp-fill {
  background: linear-gradient(90deg, #b8781f, #f6cd5f 68%, #fff2c0);
  box-shadow: 0 0 9px rgba(246,205,95,0.85);
  border-radius: 6px;
  position: relative;
}
.profile-tab .profile-rok-xp-bar .profile-xp-fill::after {
  content: '';
  position: absolute;
  right: -2px; top: 50%;
  width: 8px; height: 8px;
  transform: translateY(-50%);
  border-radius: 50%;
  background: #fff6d8;
  box-shadow: 0 0 8px 2px rgba(255,225,140,0.95);
}
`;

/**
 * Профиль 1.9.67 — «витрина, а не форма настроек».
 *
 * Прежний экран был одним вертикальным списком: визитка, привязка почты,
 * четыре плитки, выбор языка, меню, девять плиток характеристик. Личность
 * игрока, боевые цифры и настройки лежали вперемешку, взгляду не за что было
 * зацепиться. Разбор похожих игр (Rise of Kingdoms, Hero Wars, Genshin) даёт
 * один общий приём: профиль — витрина, настройки живут отдельно.
 *
 * Что поменялось: визитка стала горизонтальной композицией, мощь — главным
 * числом со счётом боёв, добавлены витрина отряда и стена достижений,
 * характеристики свёрнуты, настройки и язык уехали под шестерёнку.
 */
const PROFILE_V2_CSS = `
/* ── Визитка: аватар слева, имя и титул справа ── */
.profile-tab .profile-rok-hero--v2 { text-align: left; padding-bottom: 14px; }
.profile-tab .profile-rok-hero--v2 .profile-rok-banner { height: 128px; }
.profile-tab .profile-nc-row {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: flex-start;
  gap: 14px;
  padding: 0 16px;
  margin-top: -58px;
}
.profile-tab .profile-rok-hero--v2 .profile-rok-avatar-wrap {
  margin-top: 0;
  justify-content: flex-start;
  flex: 0 0 auto;
}
.profile-tab .profile-rok-hero--v2 .profile-rok-avatar-frame { width: 104px; height: 104px; }
.profile-tab .profile-nc-body {
  flex: 1 1 auto;
  min-width: 0;
  padding-top: 60px;
  text-align: left;
}
.profile-tab .profile-rok-hero--v2 .profile-rok-name {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: nowrap;
  justify-content: flex-start;
  font-size: 20px;
  margin: 0;
  text-align: left;
}
.profile-tab .profile-rok-hero--v2 .profile-rok-name > .profile-rok-name-edit { flex: 0 0 auto; }
.profile-tab .profile-nc-title {
  display: inline-flex;
  align-items: center;
  margin: 6px 0 0;
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(232, 185, 77, 0.16);
  border: 1px solid rgba(232, 185, 77, 0.5);
  color: var(--gold-bright);
  font-size: 9px;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.profile-tab .profile-rok-hero--v2 .profile-rok-kingdom { margin: 8px 0 0; text-align: left; font-size: 11px; }
.profile-tab .profile-rok-hero--v2 .profile-rok-xp { margin: 14px 16px 0; }

/* ── Мощь и счёт боёв ── */
.profile-tab .profile-pw {
  margin-bottom: 12px;
  padding: 12px 14px;
  border-radius: var(--radius-panel);
  background: var(--bg-panel);
  border: 1px solid rgba(232, 185, 77, 0.28);
}
.profile-tab .profile-pw__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.profile-tab .profile-pw__val {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}
.profile-tab .profile-pw__num {
  font-family: 'Cinzel', serif;
  font-size: 28px;
  font-weight: 700;
  color: var(--gold-bright);
  line-height: 1;
}
.profile-tab .profile-pw__cap {
  font-size: 9px;
  font-weight: 800;
  letter-spacing: 0.1em;
  color: var(--text-dim);
  text-transform: uppercase;
}
.profile-tab .profile-pw__more {
  flex: 0 0 auto;
  padding: 6px 12px;
  border-radius: 999px;
  background: rgba(232, 185, 77, 0.12);
  border: 1px solid rgba(232, 185, 77, 0.4);
  color: var(--gold-bright);
  font-size: 11px;
  font-weight: 700;
}
.profile-tab .profile-pw__pills { display: flex; gap: 8px; margin-top: 12px; }
.profile-tab .profile-pw__pill {
  flex: 1 1 0;
  min-width: 0;
  padding: 8px 4px;
  border-radius: 12px;
  text-align: center;
  background: var(--bg-panel-2);
  border: 1px solid rgba(232, 185, 77, 0.18);
}
.profile-tab .profile-pw__pill b {
  display: block;
  font-family: 'Cinzel', serif;
  font-size: 16px;
  line-height: 1.15;
}
.profile-tab .profile-pw__pill small {
  display: block;
  margin-top: 2px;
  font-size: 8px;
  font-weight: 800;
  letter-spacing: 0.07em;
  color: var(--text-dim);
  text-transform: uppercase;
}
.profile-tab .profile-pw__pill--win b { color: var(--hp-green); }
.profile-tab .profile-pw__pill--loss b { color: var(--hp-red); }
.profile-tab .profile-pw__pill--rate b { color: var(--gold-bright); }

/* ── Общая шапка секции-витрины ── */
.profile-tab .profile-show {
  margin-bottom: 12px;
  padding: 12px 14px;
  border-radius: var(--radius-panel);
  background: var(--bg-panel);
  border: 1px solid rgba(232, 185, 77, 0.28);
}
.profile-tab .profile-show__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
}
.profile-tab .profile-show__title {
  margin: 0;
  font-family: 'Cinzel', serif;
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: var(--gold-bright);
  text-transform: uppercase;
}
.profile-tab .profile-show__aside {
  font-size: 11px;
  color: var(--text-dim);
  background: none;
  border: 0;
  padding: 0;
}

/* ── Витрина отряда ── */
.profile-tab .profile-squad { display: flex; gap: 8px; }
.profile-tab .profile-squad__card {
  flex: 1 1 0;
  min-width: 0;
  padding: 5px 4px 7px;
  border-radius: 12px;
  background: var(--bg-panel-2);
  border: 1.5px solid rgba(232, 185, 77, 0.55);
  text-align: center;
}
.profile-tab .profile-squad__card--mythic { border-color: rgba(217, 89, 64, 0.8); }
.profile-tab .profile-squad__card--legendary { border-color: rgba(232, 185, 77, 0.75); }
.profile-tab .profile-squad__card--epic { border-color: rgba(178, 122, 220, 0.7); }
.profile-tab .profile-squad__card--rare { border-color: rgba(90, 167, 224, 0.7); }
/* Герой показывается В ПОЛНЫЙ РОСТ (решение владельца): object-fit: cover с
   кадрированием по груди резал портрет пополам. contain вписывает фигуру
   целиком, поэтому окно портрета сделано выше и уже, а сама карточка — мельче,
   чтобы три штуки по-прежнему помещались в ряд. */
.profile-tab .profile-squad__port {
  /* Портретная пропорция под сам арт: при ландшафтном окне фигура в полный рост
     сжималась в узкую полоску с пустыми полями по бокам. */
  aspect-ratio: 3 / 4;
  height: auto;
  border-radius: 8px;
  overflow: hidden;
  background: linear-gradient(180deg, rgba(232,185,77,0.18), rgba(6,10,20,1));
  display: flex;
  align-items: flex-end;
  justify-content: center;
}
.profile-tab .profile-squad__port img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  object-position: center bottom;
}
.profile-tab .profile-squad__rar {
  display: block;
  margin-top: 4px;
  font-size: 7px;
  font-weight: 800;
  letter-spacing: 0.07em;
  text-transform: uppercase;
  color: var(--gold);
}
.profile-tab .profile-squad__name {
  margin: 2px 0 0;
  font-size: 10px;
  font-weight: 700;
  color: var(--text-main);
  line-height: 1.2;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.profile-tab .profile-squad__pw { margin: 3px 0 0; font-size: 10px; font-weight: 800; color: var(--gold-bright); }
.profile-tab .profile-squad__empty {
  flex: 1 1 0;
  padding: 22px 6px;
  border-radius: 12px;
  border: 1px dashed rgba(232, 185, 77, 0.25);
  color: var(--text-dim);
  font-size: 10px;
  text-align: center;
}

/* ── Стена достижений ── */
.profile-tab .profile-wall { display: flex; gap: 8px; }
.profile-tab .profile-wall__slot {
  flex: 1 1 0;
  min-width: 0;
  padding: 8px 4px 6px;
  border-radius: 10px;
  background: var(--bg-panel-2);
  border: 1px solid rgba(232, 185, 77, 0.55);
  text-align: center;
}
.profile-tab .profile-wall__slot--empty {
  background: rgba(20, 30, 54, 0.5);
  border-style: dashed;
  border-color: rgba(232, 185, 77, 0.2);
}
.profile-tab .profile-wall__icon { display: block; font-size: 20px; line-height: 1.1; }
.profile-tab .profile-wall__icon img { width: 22px; height: 22px; object-fit: contain; }
.profile-tab .profile-wall__label {
  display: block;
  margin-top: 4px;
  font-size: 7px;
  font-weight: 800;
  letter-spacing: 0.04em;
  color: var(--text-dim);
  text-transform: uppercase;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

/* ── Шторка выбора значков для стены ── */
.profile-wallpick { padding: 18px 16px 16px; }
.profile-wallpick__title {
  margin: 0;
  font-family: 'Cinzel', serif;
  font-size: 16px;
  color: var(--gold-bright);
  text-align: center;
}
.profile-wallpick__hint { margin: 6px 0 12px; font-size: 11px; color: var(--text-dim); text-align: center; }
.profile-wallpick__list { max-height: 46vh; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; }
.profile-wallpick__row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px 10px;
  border-radius: 12px;
  background: var(--bg-panel-2);
  border: 1px solid rgba(232, 185, 77, 0.18);
  text-align: left;
}
.profile-wallpick__row--on {
  border-color: rgba(232, 185, 77, 0.7);
  background: rgba(232, 185, 77, 0.12);
}
.profile-wallpick__icon { font-size: 18px; flex: 0 0 auto; }
.profile-wallpick__icon img { width: 22px; height: 22px; object-fit: contain; }
.profile-wallpick__body { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.profile-wallpick__name { font-size: 12px; font-weight: 700; color: var(--text-main); }
.profile-wallpick__val { font-size: 10px; color: var(--text-dim); }
.profile-wallpick__mark { flex: 0 0 auto; color: var(--gold-bright); font-weight: 800; }
.profile-wallpick__error { margin: 8px 0 0; font-size: 11px; color: var(--hp-red); text-align: center; }
.profile-wallpick__actions { display: flex; gap: 8px; margin-top: 12px; }
.profile-wallpick__actions .btn { flex: 1 1 0; }

/* ── Шестерёнка настроек в шапке вкладки ── */
.profile-tab .profile-gear {
  position: absolute;
  right: 0;
  top: 0;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: var(--bg-panel);
  border: 1px solid rgba(232, 185, 77, 0.35);
  color: var(--text-dim);
  font-size: 16px;
  line-height: 1;
}
.profile-tab .profile-headwrap { position: relative; }

/* ── ID: скрыт по умолчанию, тап показывает и копирует ── */
.profile-tab .profile-rok-kingdom {
  display: flex;
  align-items: center;
  gap: 6px;
}
.profile-tab .profile-id-toggle {
  padding: 1px 8px;
  border-radius: 999px;
  border: 1px solid rgba(200, 212, 232, 0.2);
  background: rgba(10, 16, 30, 0.5);
  color: var(--text-dim);
  font-size: 10px;
  line-height: 1.6;
  white-space: nowrap;
}

/* ── VIP: полноценная прогресс-полоска вместо строки текста ── */
.profile-tab .profile-vip-bar {
  display: block;
  width: calc(100% - 32px);
  margin: 0 16px 12px;
  padding: 8px 12px;
  border-radius: 12px;
  border: 1px solid rgba(160, 130, 220, 0.35);
  background: linear-gradient(135deg, rgba(40, 25, 60, 0.4), rgba(15, 12, 24, 0.4));
  text-align: left;
  color: inherit;
  font: inherit;
}
.profile-tab .profile-vip-bar--active {
  border-color: rgba(246, 205, 95, 0.5);
  background: linear-gradient(135deg, rgba(40, 32, 14, 0.5), rgba(18, 14, 8, 0.45));
  box-shadow: 0 0 14px rgba(246, 205, 95, 0.12);
}
.profile-tab .profile-vip-bar__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}
.profile-tab .profile-vip-bar__badge {
  flex: 0 0 auto;
  padding: 2px 10px;
  border-radius: 999px;
  background: linear-gradient(135deg, #5a3a08, #2a1a06);
  border: 1px solid #f6cd5f;
  color: #f6cd5f;
  font-family: 'Cinzel', serif;
  font-size: 11px;
  font-weight: 700;
}
.profile-tab .profile-vip-bar__goal {
  flex: 1 1 auto;
  min-width: 0;
  text-align: right;
  font-size: 10px;
  color: var(--text-dim);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.profile-tab .profile-vip-bar__track {
  height: 7px;
  border-radius: 5px;
  background: rgba(8, 12, 24, 0.7);
  overflow: hidden;
}
.profile-tab .profile-vip-bar__fill {
  height: 100%;
  border-radius: 5px;
  background: linear-gradient(90deg, #6a4aa8, #b06cff);
  transition: width 0.4s ease;
}
.profile-tab .profile-vip-bar--active .profile-vip-bar__fill {
  background: linear-gradient(90deg, #b8781f, #f6cd5f 68%, #fff2c0);
  box-shadow: 0 0 8px rgba(246, 205, 95, 0.7);
}

/* ── Сетка статов: слава / герои / дни в игре / достижения ── */
.profile-tab .profile-stats-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 8px;
  margin-bottom: 12px;
}
.profile-tab .profile-stats-grid__cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 10px 6px;
  border-radius: var(--radius-panel);
  background: var(--bg-panel);
  border: 1px solid rgba(232, 185, 77, 0.22);
}
.profile-tab .profile-stats-grid__icon { font-size: 18px; line-height: 1; }
.profile-tab .profile-stats-grid__val {
  font-family: 'Cinzel', serif;
  font-size: 15px;
  font-weight: 700;
  color: var(--gold-bright);
  line-height: 1.3;
}
.profile-tab .profile-stats-grid__label {
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.05em;
  color: var(--text-dim);
  text-transform: uppercase;
}

/* ── Карточка альянса ── */
.profile-tab .profile-alliance-card {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  margin-bottom: 12px;
  padding: 10px 12px;
  border-radius: var(--radius-panel);
  background: var(--bg-panel);
  border: 1px solid rgba(232, 185, 77, 0.28);
  text-align: left;
  color: inherit;
  font: inherit;
}
.profile-tab .profile-alliance-card--empty {
  justify-content: center;
  border-style: dashed;
  color: var(--text-dim);
}
.profile-tab .profile-alliance-card__icon { font-size: 20px; }
.profile-tab .profile-alliance-card__body { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.profile-tab .profile-alliance-card__name {
  font-size: 13px;
  font-weight: 700;
  color: var(--text-main);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.profile-tab .profile-alliance-card__role { font-size: 10px; color: var(--gold-bright); }
.profile-tab .profile-alliance-card__find { flex: 1 1 auto; font-size: 12px; font-weight: 700; }
.profile-tab .profile-alliance-card__arrow { flex: 0 0 auto; color: var(--gold-bright); }
`;

function ProfileSettingsSection({ userId, user, onUserUpdate, onAvatarChanged }) {
  const { t } = useI18n();
  const fileInputRef = useRef(null);

  const [email, setEmail] = useState(user?.email || '');
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailMsg, setEmailMsg] = useState('');

  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwdBusy, setPwdBusy] = useState(false);
  const [pwdMsg, setPwdMsg] = useState('');

  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarMsg, setAvatarMsg] = useState('');

  const [soundOn, setSoundOn] = useState(() => {
    try { return localStorage.getItem('aob_sound') !== 'off'; } catch { return true; }
  });

  useEffect(() => { setEmail(user?.email || ''); }, [user?.email]);

  function toggleSound() {
    setSoundOn((prev) => {
      const next = !prev;
      try { localStorage.setItem('aob_sound', next ? 'on' : 'off'); } catch { /* ignore */ }
      // Wire an optional global sound manager if one is present.
      try { if (window.aobSound?.setEnabled) window.aobSound.setEnabled(next); } catch { /* ignore */ }
      return next;
    });
  }

  async function saveEmail() {
    if (emailBusy) return;
    const value = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setEmailMsg(t('profileSettings.errEmailInvalid'));
      return;
    }
    setEmailBusy(true);
    setEmailMsg('');
    try {
      const data = await api('/api/auth/set-email', { email: value });
      if (data?.user) onUserUpdate?.(data.user);
      else onUserUpdate?.((prev) => (prev ? { ...prev, email: value } : prev));
      setEmailMsg(t('profileSettings.emailSaved'));
    } catch (e) {
      setEmailMsg(e?.message || t('profileSettings.errEmailSave'));
    } finally {
      setEmailBusy(false);
    }
  }

  async function savePassword() {
    if (pwdBusy) return;
    if (!oldPassword) { setPwdMsg(t('profileSettings.errCurrentPasswordRequired')); return; }
    if (newPassword.length < 6) { setPwdMsg(t('profileSettings.errPasswordMin')); return; }
    if (oldPassword === newPassword) { setPwdMsg(t('profileSettings.errPasswordSame')); return; }
    setPwdBusy(true);
    setPwdMsg('');
    try {
      await api('/api/auth/change-password', { oldPassword, newPassword });
      setPwdMsg(t('profileSettings.passwordUpdated'));
      setOldPassword('');
      setNewPassword('');
    } catch (e) {
      const low = (e?.message || '').toLowerCase();
      if (e?.status === 401 || low.includes('invalid') || low.includes('incorrect') || low.includes('wrong')) {
        setPwdMsg(t('profileSettings.errPasswordCurrent'));
      } else {
        setPwdMsg(e?.message || t('profileSettings.errPasswordSave'));
      }
    } finally {
      setPwdBusy(false);
    }
  }

  async function handleAvatarFile(e) {
    const file = e.target.files?.[0];
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (!file) return;
    if (!file.type?.startsWith('image/')) {
      setAvatarMsg(t('profileSettings.errImageType'));
      return;
    }
    setAvatarBusy(true);
    setAvatarMsg('');
    try {
      let dataUrl = await resizeImageFileToDataUrl(file, 128, 0.85);
      if (dataUrlByteSize(dataUrl) > AVATAR_MAX_BYTES) {
        // Retry with stronger compression before giving up.
        dataUrl = await resizeImageFileToDataUrl(file, 128, 0.6);
      }
      if (dataUrlByteSize(dataUrl) > AVATAR_MAX_BYTES) {
        setAvatarMsg(t('profileSettings.errImageLarge'));
        return;
      }
      const data = await api('/api/profile/avatar', { userId, image: dataUrl });
      if (data?.user) onUserUpdate?.(data.user);
      else onUserUpdate?.((prev) => (prev ? { ...prev, avatarImage: dataUrl } : prev));
      onAvatarChanged?.();
      setAvatarMsg(t('profileSettings.avatarUpdated'));
    } catch (err) {
      setAvatarMsg(err?.message || t('profileSettings.errAvatarUpload'));
    } finally {
      setAvatarBusy(false);
    }
  }

  const uploadedAvatar = user?.avatarImage;

  return (
    <div className="profile-settings">
      <style>{PROFILE_SETTINGS_CSS}</style>

      {/* Avatar upload */}
      <div className="profile-settings__row profile-settings__row--avatar">
        <div className="profile-settings__avatar-preview">
          {uploadedAvatar
            ? <img src={uploadedAvatar} alt={t('profileSettings.avatarAlt')} />
            : <span className="profile-settings__avatar-fallback">👑</span>}
        </div>
        <div className="profile-settings__avatar-body">
          <p className="profile-settings__label">{t('profileSettings.picture')}</p>
          <p className="profile-settings__hint">{t('profileSettings.pictureHint')}</p>
          <button
            type="button"
            className="btn-tiny"
            disabled={avatarBusy}
            onClick={() => fileInputRef.current?.click()}
          >
            {avatarBusy ? t('profileSettings.uploading') : t('profileSettings.uploadImage')}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={handleAvatarFile}
          />
          {avatarMsg && <p className="profile-settings__msg">{avatarMsg}</p>}
        </div>
      </div>

      {/* Email */}
      <div className="profile-settings__row">
        <label className="profile-settings__label" htmlFor="settings-email">{t('profileSettings.email')}</label>
        <div className="profile-settings__inline">
          <input
            id="settings-email"
            className="profile-settings__input"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            disabled={emailBusy}
            onChange={(ev) => { setEmail(ev.target.value); setEmailMsg(''); }}
          />
          <button type="button" className="btn-tiny" disabled={emailBusy} onClick={saveEmail}>
            {emailBusy ? t('profileSettings.saving') : t('profileSettings.save')}
          </button>
        </div>
        {emailMsg && <p className="profile-settings__msg">{emailMsg}</p>}
      </div>

      {/* Change password */}
      <div className="profile-settings__row">
        <p className="profile-settings__label">{t('profileSettings.changePassword')}</p>
        <input
          className="profile-settings__input"
          type="password"
          autoComplete="current-password"
          placeholder={t('profileSettings.phCurrentPassword')}
          value={oldPassword}
          disabled={pwdBusy}
          onChange={(ev) => { setOldPassword(ev.target.value); setPwdMsg(''); }}
        />
        <div className="profile-settings__inline" style={{ marginTop: 8 }}>
          <input
            className="profile-settings__input"
            type="password"
            autoComplete="new-password"
            placeholder={t('profileSettings.phNewPassword')}
            value={newPassword}
            disabled={pwdBusy}
            onChange={(ev) => { setNewPassword(ev.target.value); setPwdMsg(''); }}
          />
          <button type="button" className="btn-tiny" disabled={pwdBusy} onClick={savePassword}>
            {pwdBusy ? t('profileSettings.saving') : t('profileSettings.save')}
          </button>
        </div>
        {pwdMsg && <p className="profile-settings__msg">{pwdMsg}</p>}
      </div>

      {/* Sound toggle */}
      <div className="profile-settings__row profile-settings__row--toggle">
        <div>
          <p className="profile-settings__label">{t('profileSettings.sound')}</p>
          <p className="profile-settings__hint">{t('profileSettings.soundHint')}</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={soundOn}
          className={`profile-settings__switch ${soundOn ? 'profile-settings__switch--on' : ''}`}
          onClick={toggleSound}
        >
          <span className="profile-settings__switch-knob" />
          <span className="profile-settings__switch-label">{soundOn ? t('profileSettings.on') : t('profileSettings.off')}</span>
        </button>
      </div>
    </div>
  );
}

// ── Косметика: рамки и короны (id совпадают с backend/cosmetics.js) ──
// Титулы (id совпадают с backend/titles.js). Порядок = порядок в пикере.
const PROFILE_TITLES = ['novice', 'warrior', 'bloodlord', 'abyss_warrior', 'executioner', 'darkbringer', 'legend'];

const PROFILE_FRAMES = [
  { id: 'frame_none', unlockLevel: 0 },
  { id: 'frame_bronze', unlockLevel: 5 },
  { id: 'frame_silver', unlockLevel: 15 },
  { id: 'frame_gold', unlockLevel: 30 },
  { id: 'frame_mythic', unlockLevel: 50 },
  { id: 'founder_frame', ownedId: 'founder_frame' },
  { id: 'season_elite_frame', ownedId: 'season_elite_frame' },
  { id: 'beta_winner_frame', ownedId: 'beta_winner_frame', rewardOnly: true },
];
const PROFILE_CROWNS = [
  { id: 'crown_none', unlockLevel: 0 },
  { id: 'crown_bronze', unlockLevel: 10 },
  { id: 'crown_silver', unlockLevel: 20 },
  { id: 'crown_gold', unlockLevel: 40 },
  { id: 'arena_crown', ownedId: 'arena_crown' },
  { id: 'beta_winner_crown', ownedId: 'beta_winner_crown', rewardOnly: true },
];

function crownNode(crownId) {
  if (!crownId || crownId === 'crown_none') return null;
  if (crownId === 'arena_crown') {
    return <img className="profile-cosmetic-crown" src="/images/ui/cosmetics/arena-crown.webp" alt="" aria-hidden />;
  }
  if (crownId === 'beta_winner_crown') {
    return <img className="profile-cosmetic-crown profile-cosmetic-crown--beta" src="/images/rating/icons/reward-beta-crown.webp" alt="" aria-hidden />;
  }
  return <span className={`profile-cosmetic-crown profile-cosmetic-crown--css profile-crown--${crownId}`} aria-hidden>♛</span>;
}
// Art-backed frames render their own webp over the avatar; the rest are CSS-only
// glows. Keys must match visual-catalog.json → cosmetics.
const FRAME_ART = {
  founder_frame: '/images/ui/cosmetics/exclusive-frame.webp',
  season_elite_frame: '/images/ui/cosmetics/season-elite-frame.webp',
  beta_winner_frame: '/images/rating/icons/reward-beta-frame.webp',
};

function frameOverlayNode(frameId) {
  const src = FRAME_ART[frameId];
  if (!src) return null;
  return <img className="profile-cosmetic-frame" src={src} alt="" aria-hidden />;
}

/**
 * Picker swatch for a frame — never an empty circle. Art-backed frames show the
 * real webp; the metal/none frames render a styled ring around a mini avatar so
 * each one is visually distinct and reads as what it applies.
 */
function FrameSwatch({ id, avatarSrc }) {
  const art = FRAME_ART[id];
  return (
    <span className={`profile-cosmetic-opt__frame profile-rok-avatar-frame--${id}`}>
      <span className="profile-cosmetic-opt__frame-inner">
        {avatarSrc
          ? <img src={avatarSrc} alt="" onError={(e) => { e.target.style.visibility = 'hidden'; }} />
          : <span className="profile-cosmetic-opt__frame-ph">👤</span>}
      </span>
      {art && <img className="profile-cosmetic-opt__frame-art" src={art} alt="" aria-hidden />}
    </span>
  );
}

/** Picker swatch for a crown — styled metal crown, real webp, or a clear "none". */
function CrownSwatch({ id }) {
  if (id === 'crown_none') return <span className="profile-cosmetic-opt__crown profile-cosmetic-opt__crown--none" aria-hidden>⊘</span>;
  if (id === 'arena_crown') {
    return (
      <span className="profile-cosmetic-opt__crown">
        <img src="/images/ui/cosmetics/arena-crown.webp" alt="" />
      </span>
    );
  }
  if (id === 'beta_winner_crown') {
    return (
      <span className="profile-cosmetic-opt__crown">
        <img src="/images/rating/icons/reward-beta-crown.webp" alt="" />
      </span>
    );
  }
  return (
    <span className="profile-cosmetic-opt__crown">
      <span className={`profile-crown-glyph profile-crown--${id}`}>♛</span>
    </span>
  );
}

function CollapsibleSection({ icon, title, defaultOpen = false, badge, id, children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={`profile-collapse ${open ? 'profile-collapse--open' : ''}`} id={id}>
      <button type="button" className="profile-collapse__head" onClick={() => setOpen((o) => !o)}>
        <span className="profile-collapse__title">{icon && <span className="profile-collapse__icon">{icon}</span>}{title}</span>
        {badge != null && <span className="profile-collapse__badge">{badge}</span>}
        <span className="profile-collapse__chevron">{open ? '▾' : '▸'}</span>
      </button>
      {open && <div className="profile-collapse__body">{children}</div>}
    </div>
  );
}

/**
 * Витрина боевого отряда (1.9.67). Жанровый стандарт: character showcase в
 * Genshin, отряд в профиле Hero Wars. Заодно отвечает на вопрос «из чего
 * складывается моя мощь» — раньше в профиле её вклад был не виден вовсе.
 *
 * Мощь героя берём у СЕРВЕРА (hero.power через estimateHeroPower): своей копии
 * формулы здесь нет — именно копии формул на клиенте раз за разом заставляли
 * интерфейс врать после правок баланса.
 */
// Компактная сетка 2×2: слава, герои в коллекции, дни в игре, достижения.
// Мощь и счёт боёв уже вынесены в profile-pw выше — здесь только то, чему
// пока не было своего места на экране.
function ProfileStatsGrid({ glory, heroesCount, daysInGame, achievementsDone, achievementsTotal }) {
  const { t } = useI18n();
  const cells = [
    { key: 'glory', icon: '⭐', value: fmt(glory), label: t('profile.stats.glory') },
    { key: 'heroes', icon: '🦸', value: fmt(heroesCount), label: t('profile.stats.heroes') },
    { key: 'days', icon: '📅', value: fmt(daysInGame), label: t('profile.stats.days') },
    { key: 'achievements', icon: '🏅', value: `${achievementsDone}/${achievementsTotal}`, label: t('profile.stats.achievements') },
  ];
  return (
    <section className="profile-stats-grid">
      {cells.map((c) => (
        <div key={c.key} className="profile-stats-grid__cell">
          <span className="profile-stats-grid__icon">{c.icon}</span>
          <span className="profile-stats-grid__val">{c.value}</span>
          <span className="profile-stats-grid__label">{c.label}</span>
        </div>
      ))}
    </section>
  );
}

function SquadShowcase({ heroes, battleTeam, onOpenHeroes }) {
  const { t } = useI18n();
  const uids = (Array.isArray(battleTeam) ? battleTeam : []).filter(Boolean);
  const byUid = new Map((heroes || []).map((h) => [h.uid, h]));
  const squad = uids.map((uid) => byUid.get(uid)).filter(Boolean);
  const slots = squad.length ? squad : (heroes || []).slice(0, 3);
  if (!slots.length) return null;
  return (
    <section className="profile-show">
      <div className="profile-show__head">
        <h3 className="profile-show__title">{t('profileV2.squadTitle')}</h3>
        {onOpenHeroes && (
          <button type="button" className="profile-show__aside" onClick={onOpenHeroes}>
            {t('profileV2.change')} ›
          </button>
        )}
      </div>
      <div className="profile-squad">
        {slots.map((h) => (
          <article key={h.uid} className={`profile-squad__card profile-squad__card--${h.rarity || 'common'}`}>
            <div className="profile-squad__port">
              <img
                src={heroCodexPortraitSrc(h.templateId)}
                alt=""
                loading="lazy"
                onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }}
              />
            </div>
            <span className="profile-squad__rar">{t(`ui.rarity.${h.rarity || 'common'}`)}</span>
            <p className="profile-squad__name">{h.name}</p>
            <p className="profile-squad__pw">⚡ {fmt(estimateHeroPower(h))}</p>
          </article>
        ))}
        {slots.length < 3 && Array.from({ length: 3 - slots.length }).map((_, i) => (
          <div key={`empty-${i}`} className="profile-squad__empty">{t('profileV2.slotEmpty')}</div>
        ))}
      </div>
    </section>
  );
}

const SHOWCASE_MAX = 5;

/**
 * Стена достижений (1.9.67) — приём Rise of Kingdoms: витрину из пяти значков
 * собирает САМ игрок, а не автоподбор. Достижения в игре уже были, но лежали
 * свёрнутым списком в самом низу профиля.
 *
 * Выбор хранится на сервере (user.showcaseAchievements) — только список id.
 * Прогресс, тир и иконку берём из тех же achievements, что и полный список:
 * своей копии прогресса витрина не держит, иначе отстанет от реального.
 * Пока игрок ничего не выбрал — слоты заполняются автоподбором, чтобы стена не
 * встречала новичка пятью пустыми рамками.
 */
function AchievementWall({ achievements, showcase, userId, onUserUpdate }) {
  const { t } = useI18n();
  const list = achievements || [];
  const [pickerOpen, setPickerOpen] = useState(false);
  const [draft, setDraft] = useState(showcase || []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Зависимость — СТРОКА, а не сам массив: user приходит с сервера новым
  // объектом на каждое обновление, и по ссылке эффект срабатывал бы на каждый
  // рендер, затирая незасохранённый выбор игрока.
  const showcaseKey = (showcase || []).join(',');
  useEffect(() => { setDraft(showcaseKey ? showcaseKey.split(',') : []); }, [showcaseKey]);
  if (!list.length) return null;

  const byId = new Map(list.map((a) => [a.id, a]));
  const progress = (a) => (a.maxed ? 1 : Math.min(1, (a.value || 0) / Math.max(1, a.target || 1)));
  const autoPick = [...list]
    .sort((a, b) => (b.maxed ? 1 : 0) - (a.maxed ? 1 : 0)
      || (b.tier || 0) - (a.tier || 0)
      || progress(b) - progress(a))
    .slice(0, SHOWCASE_MAX);
  const chosen = (showcase || []).map((id) => byId.get(id)).filter(Boolean);
  const shown = chosen.length ? chosen : autoPick;
  const empty = Math.max(0, SHOWCASE_MAX - shown.length);

  const toggle = (id) => {
    setError('');
    setDraft((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= SHOWCASE_MAX) {
        setError(t('profileV2.wallFull', { n: SHOWCASE_MAX }));
        return prev;
      }
      return [...prev, id];
    });
  };

  async function save() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const data = await api('/api/profile/showcase', { userId, ids: draft });
      if (data?.user) onUserUpdate?.(data.user);
      setPickerOpen(false);
    } catch (e) {
      setError(e?.message || t('common.error'));
    }
    setBusy(false);
  }

  return (
    <section className="profile-show">
      <div className="profile-show__head">
        <h3 className="profile-show__title">{t('profileV2.wallTitle')}</h3>
        <button type="button" className="profile-show__aside" onClick={() => setPickerOpen(true)}>
          {chosen.length} / {SHOWCASE_MAX} · {t('profileV2.selectAll')} ›
        </button>
      </div>
      <div className="profile-wall">
        {shown.map((a) => (
          <button
            key={a.id}
            type="button"
            className="profile-wall__slot"
            title={t(`profile.achievements.name.${a.id}`)}
            onClick={() => setPickerOpen(true)}
          >
            <span className="profile-wall__icon">
              {ACH_ICON_NAME[a.id] ? miscIcon(ACH_ICON_NAME[a.id]) : (a.icon || '🏅')}
            </span>
            <span className="profile-wall__label">{t(`profile.achievements.name.${a.id}`)}</span>
          </button>
        ))}
        {Array.from({ length: empty }).map((_, i) => (
          <button
            key={`slot-${i}`}
            type="button"
            className="profile-wall__slot profile-wall__slot--empty"
            onClick={() => setPickerOpen(true)}
            aria-label={t('profileV2.selectAll')}
          >
            <span className="profile-wall__icon">+</span>
            <span className="profile-wall__label">—</span>
          </button>
        ))}
      </div>

      {/* Портал в document.body: у .tab-content стоит backdrop-filter, а он, как
          и transform, делает элемент точкой отсчёта для position:fixed — шторка
          уехала бы в конец длинной страницы профиля (тот же случай, что со
          шторкой переименования в 1.9.39). */}
      {pickerOpen && typeof document !== 'undefined' && createPortal(
        <div className="sheet-overlay" onClick={() => !busy && setPickerOpen(false)}>
          <div className="sheet profile-wallpick" onClick={(e) => e.stopPropagation()}>
            <h3 className="profile-wallpick__title">{t('profileV2.wallPickTitle')}</h3>
            <p className="profile-wallpick__hint">{t('profileV2.wallPickHint', { n: SHOWCASE_MAX })}</p>
            <div className="profile-wallpick__list">
              {list.map((a) => {
                const on = draft.includes(a.id);
                return (
                  <button
                    key={a.id}
                    type="button"
                    className={`profile-wallpick__row${on ? ' profile-wallpick__row--on' : ''}`}
                    onClick={() => toggle(a.id)}
                  >
                    <span className="profile-wallpick__icon">
                      {ACH_ICON_NAME[a.id] ? miscIcon(ACH_ICON_NAME[a.id]) : (a.icon || '🏅')}
                    </span>
                    <span className="profile-wallpick__body">
                      <span className="profile-wallpick__name">{t(`profile.achievements.name.${a.id}`)}</span>
                      <span className="profile-wallpick__val">
                        {a.maxed ? t('profile.achievements.done') : `${fmt(a.value)} / ${fmt(a.target)}`}
                      </span>
                    </span>
                    <span className="profile-wallpick__mark">{on ? '✓' : ''}</span>
                  </button>
                );
              })}
            </div>
            {error && <p className="profile-wallpick__error">{error}</p>}
            <div className="profile-wallpick__actions">
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setPickerOpen(false)}>
                {t('common.cancel')}
              </button>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>
                {busy ? '…' : t('profileV2.wallSave', { n: draft.length, max: SHOWCASE_MAX })}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </section>
  );
}

export default function ProfileTab({ userId, user, lordNick, lordLevel, lord, power, powerBreakdown, equipBonus, resources, buildings, heroes, lordAvatarTemplateId, onNavigateForge, onNavigateHeroes, onNavigateRating, onNavigateGuild, onNavigateExpertise, onNavigateShopArea, bloodRubies, wins, losses, referralCount, referralJoined = 0, onLocalReward, onUserUpdate, onNickChanged, onAvatarChanged, vip, solana, ownedCosmetics, founderBadge, season, backpackItems, craftBuffs, craftConfig, onUseCrafted }) {
  const { t, locale, setLocale } = useI18n();
  const localeOptions = LOCALE_OPTIONS;
  const { openInfo } = useInfo();
  const heroesPower = powerBreakdown?.heroes ?? power;
  const equipPower = powerBreakdown?.equipment ?? Object.values(equipBonus || {}).reduce((s, v) => s + v, 0) * 3;
  // Заголовок мощи = ПОЛНАЯ мощь игрока (user.power: отряд со всеми бонусами +
  // резерв), как на главной/арене/в рейтинге. powerBreakdown ниже — детализация
  // боевого отряда (герои/экипировка), поэтому сумма полос может быть меньше.
  const totalPower = power ?? powerBreakdown?.total ?? (heroesPower + equipPower);
  const combatRating = powerBreakdown?.combatRating;
  // Общие (отрядные) бонусы — таланты/исследования/здания, display-only (user.squadBonuses с бэка).
  const sharedBonusRows = (() => {
    const rows = [];
    const sb = user?.squadBonuses;
    const pct = (v) => Math.round((v || 0) * 100);
    if (sb) {
      const rs = sb.research || {};
      if (pct(rs.combat_power) > 0) rows.push({ key: 'sbCombatPower', pct: pct(rs.combat_power) });
      if (pct(rs.defense) > 0) rows.push({ key: 'sbDefense', pct: pct(rs.defense) });
      if (pct(rs.precision) > 0) rows.push({ key: 'sbPrecision', pct: pct(rs.precision) });
      if (pct(rs.evasion) > 0) rows.push({ key: 'sbEvasion', pct: pct(rs.evasion) });
      const bd = sb.buildings || {};
      if ((bd.kazarmaAtkPct || 0) > 0) rows.push({ key: 'sbKazarma', pct: bd.kazarmaAtkPct });
      if ((bd.arenaAtkPct || 0) > 0) rows.push({ key: 'sbArena', pct: bd.arenaAtkPct });
      if (pct(sb.vip) > 0) rows.push({ key: 'sbVip', pct: pct(sb.vip) });
    }
    const talents = Object.entries(user?.accountTalents?.expertise || {}).filter(([, lv]) => (lv || 0) > 0);
    if (talents.length) {
      const list = talents.map(([id, lv]) => `${talentName(t, { id, name: user.accountTalents.talents?.[id]?.name })} ${lv}`).join(', ');
      rows.push({ key: 'sbTalents', list });
    }
    return rows;
  })();
  const winRate      = wins + losses > 0 ? Math.round((wins/(wins+losses))*100) : 0;
  const xpPercent    = Math.min(100, Math.round(lord.xp / lord.xpToNext * 100));
  const vipPct = vip
    ? (vip.next ? Math.max(0, Math.min(100, Math.round((vip.spent / Math.max(1, vip.next.need)) * 100))) : 100)
    : 0;
  const daysInGame = user?.createdAt ? Math.max(1, Math.floor((Date.now() - user.createdAt) / 86400000) + 1) : 1;
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [localeBusy, setLocaleBusy] = useState(false);
  const [idRevealed, setIdRevealed] = useState(false);
  const [idCopied, setIdCopied] = useState(false);
  const revealAndCopyId = useCallback(async () => {
    setIdRevealed(true);
    try {
      await navigator.clipboard.writeText(formatPlayerId(userId));
      setIdCopied(true);
      setTimeout(() => setIdCopied(false), 1800);
    } catch { /* буфер недоступен — ID хотя бы показан */ }
  }, [userId]);
  const [vipLevels, setVipLevels] = useState(null);
  const equippedFrame = user?.equippedFrame || 'frame_none';
  const equippedCrown = user?.equippedCrown || 'crown_none';
  const unlockedFrames = new Set(user?.unlockedCosmetics?.frames || ['frame_none']);
  const unlockedCrowns = new Set(user?.unlockedCosmetics?.crowns || ['crown_none']);
  const [cosmeticBusy, setCosmeticBusy] = useState(false);
  // Draft selection — the picker previews on the avatar but nothing is saved
  // until "Apply". Draft resyncs whenever the equipped cosmetics change.
  const [draftFrame, setDraftFrame] = useState(equippedFrame);
  const [draftCrown, setDraftCrown] = useState(equippedCrown);
  useEffect(() => { setDraftFrame(equippedFrame); }, [equippedFrame]);
  useEffect(() => { setDraftCrown(equippedCrown); }, [equippedCrown]);
  const cosmeticDirty = draftFrame !== equippedFrame || draftCrown !== equippedCrown;
  const nickChanges = user?.nickChanges || 0;
  const renameCost = nickChanges === 0 ? 0 : 500;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);
  const [renameError, setRenameError] = useState('');
  const achievements = user?.achievements || [];
  const achievementsClaimable = achievements.filter((a) => a.claimable).length;
  const achievementsDoneCount = achievements.filter((a) => a.maxed).length;
  const [achievementBusy, setAchievementBusy] = useState(null);
  const equippedTitle = user?.equippedTitle || 'novice';
  const unlockedTitleSet = new Set(user?.unlockedTitles || ['novice']);
  const [titleBusy, setTitleBusy] = useState(false);
  // 1.9.83 (просьба владельца): аватарка — тот же арт, что ВНУТРИ карточки
  // героя (card-insert), а не кодексный портрет. Портрет — поясной кроп, из-за
  // него профиль и карточка героя выглядели двумя разными картинками.
  const resolvedAvatarSrc = heroCardInsertSrc(
    resolveLordAvatarTemplateId({ lordAvatarTemplateId }, heroes),
  );
  // A player-uploaded avatar image takes precedence over the hero-portrait avatar.
  const uploadedAvatarImage = user?.avatarImage || null;
  const profileAvatarSrc = uploadedAvatarImage || resolvedAvatarSrc;
  const activeAvatarId = resolveLordAvatarTemplateId({ lordAvatarTemplateId }, heroes);
  const profileUsesHeroPortrait = !uploadedAvatarImage;
  const hasFounderFrame = (ownedCosmetics || []).includes('founder_frame');
  const hasArenaCrown = (ownedCosmetics || []).includes('arena_crown');

  useEffect(() => {
    api(`/api/vip/status/${userId}`)
      .then((data) => setVipLevels(data.levels || []))
      .catch(() => setVipLevels([]));
  }, [userId]);

  function showVipPrivileges() {
    openInfo({
      title: t('profile.vipPrivileges'),
      reactContent: <VipPrivilegesBody levels={vipLevels} vip={vip} />,
    });
  }

  async function changeLocale(next) {
    if (localeBusy || next === locale) return;
    setLocaleBusy(true);
    setLocale(next);
    try {
      const data = await api('/api/profile/locale', { userId, locale: next });
      onUserUpdate(data.user);
    } catch { /* локально уже применено */ }
    setLocaleBusy(false);
  }

  async function pickAvatar(templateId) {
    // Don't fire until the owned-hero list is actually loaded, and never on a
    // hero we don't own — the picker only lists owned heroes, but a click during
    // a reload race could otherwise send a stale id and 400/403.
    if (avatarBusy || !heroes?.length) return;
    if (!heroes.some((h) => h.templateId === templateId)) return;
    if (templateId === activeAvatarId) return; // re-selecting current = no-op
    const prevAvatarId = activeAvatarId; // captured for a real revert on failure
    setAvatarBusy(true);
    onUserUpdate((prev) => (prev ? { ...prev, lordAvatarTemplateId: templateId } : prev));
    onAvatarChanged?.();
    try {
      const data = await api('/api/profile/avatar', { userId, templateId });
      onUserUpdate(data.user); // backend is the source of truth
      onAvatarChanged?.();
    } catch (e) {
      // Restore the previous avatar — no false success on 400/403.
      onUserUpdate((prev) => (prev ? { ...prev, lordAvatarTemplateId: prevAvatarId } : prev));
      onAvatarChanged?.();
    }
    setAvatarBusy(false);
  }

  // Applies the draft — one call per changed slot, persisted to KV server-side.
  async function applyCosmetics() {
    if (cosmeticBusy || !cosmeticDirty) return;
    setCosmeticBusy(true);
    try {
      let latest = null;
      if (draftFrame !== equippedFrame && unlockedFrames.has(draftFrame)) {
        latest = await api('/api/profile/cosmetic', { userId, slot: 'frame', id: draftFrame });
      }
      if (draftCrown !== equippedCrown && unlockedCrowns.has(draftCrown)) {
        latest = await api('/api/profile/cosmetic', { userId, slot: 'crown', id: draftCrown });
      }
      if (latest?.user) onUserUpdate(latest.user);
    } catch { /* ошибка показана глобальным баннером */ }
    setCosmeticBusy(false);
  }

  function resetCosmeticDraft() {
    setDraftFrame(equippedFrame);
    setDraftCrown(equippedCrown);
  }

  async function handleRename() {
    const name = renameValue.trim();
    if (renameBusy || !name) return;
    setRenameBusy(true);
    setRenameError('');
    try {
      const data = await api('/api/profile/rename', { userId, nick: name });
      onUserUpdate(data.user);
      if (data.firstName) onNickChanged?.(data.firstName);
      setRenameOpen(false);
      setRenameValue('');
    } catch (e) {
      setRenameError(e?.message || t('profile.rename.error'));
    }
    setRenameBusy(false);
  }

  async function handleClaimAchievement(id) {
    if (achievementBusy) return;
    setAchievementBusy(id);
    try {
      const data = await api('/api/achievements/claim', { userId, id });
      onUserUpdate(data.user);
    } catch { /* ошибка показана глобально */ }
    setAchievementBusy(null);
  }

  async function handleEquipTitle(id) {
    if (titleBusy || !unlockedTitleSet.has(id)) return;
    setTitleBusy(true);
    try {
      const data = await api('/api/profile/title', { userId, id });
      onUserUpdate(data.user);
    } catch { /* ошибка показана глобально */ }
    setTitleBusy(false);
  }

  const [consumableBusy, setConsumableBusy] = useState(null);
  async function handleUseConsumable(id) {
    if (consumableBusy || !onUseCrafted) return;
    setConsumableBusy(id);
    try {
      await onUseCrafted(id);
    } catch { /* ошибка уже показана глобальным баннером */ }
    setConsumableBusy(null);
  }

  const craftRecipesAll = (craftConfig?.recipes?.length ? craftConfig.recipes : MATERIAL_CRAFT_RECIPES) || [];
  const ownedConsumables = craftRecipesAll
    .filter((r) => r.outputType === 'crafted')
    .map((r) => ({ ...r, count: (backpackItems || {})[`crafted:${r.id}`] || 0 }))
    .filter((c) => c.count > 0);

  // Сгенерированные иконки секций вместо emoji (1.5.8) — см. scripts/generate-misc-game-assets.py.
  const sectionIcon = (name) => (
    <img className="profile-collapse__iconimg" src={assetUrl(`/images/ui/misc/icon-${name}.webp`)} alt="" aria-hidden loading="lazy" />
  );

  // 2.0.21 (решение владельца): Древо мастерства убирается из игры. Первым
  // шагом закрыт ВХОД — раздел исчез из меню профиля, вкладываться в него
  // больше нельзя. Уже накопленные бонусы пока продолжают работать: вырезать
  // их из боевых формул нужно отдельно и с замерами, иначе сила всех отрядов
  // просядет посреди дня без предупреждения.
  const profileMenu = [
    { id: 'chests', img: '/images/ui/chest/chest-gold.webp', anchor: 'profile-rank-chests' },
    { id: 'friends', img: '/images/ui/misc/icon-vip.webp', anchor: 'profile-friends' },
  ];

  function scrollToAnchor(id) {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // Бонусы построек приходят с сервера готовыми числами (1.9.43).
  //
  // Жалоба игрока: «отображаются старые бонусы, вы изменили кузницу и шахты».
  // Здесь считалась СВОЯ копия формул, и она отстала от баланса: добыча шла по
  // постоянным +45% за уровень, хотя рост давно затухающий (13-й уровень —
  // 259 142/час вместо ~98 200), а скидка кузницы — по 4% за уровень вместо
  // buildingDiscount (−36% вместо −11,8%). Тот же случай, что со временем
  // стройки и ценой ускорения: второй реализации формулы быть не должно.
  //
  // Иконки остаются на клиенте — это оформление, а не расчёт.
  const castleBonusesFromServer = user?.castleBonuses;
  const BONUS_ICONS = {
    kazarma: '/images/ui/misc/icon-sword.webp',
    kuznitsa: '/images/ui/misc/icon-gears.webp',
    akademiya: '/images/ui/misc/icon-xp-scroll.webp',
    laboratoriya: '/images/materials/magic_essence.webp',
    arena: '/images/rating/icons/mode-pvp.webp',
    sokrovischnitsa: '/images/ui/misc/icon-resource-box.webp',
    gold_mine: '/images/ui/res/res-gold.webp',
    sawmill: '/images/ui/res/res-wood.webp',
    quarry: '/images/ui/res/res-stone.webp',
    iron_mine: '/images/ui/res/res-iron.webp',
  };
  // Порядок показа задаём здесь, чтобы не зависеть от порядка ключей в ответе.
  const BONUS_ORDER = [
    'kazarma', 'kuznitsa', 'akademiya', 'laboratoriya', 'arena',
    'sokrovischnitsa', 'gold_mine', 'sawmill', 'quarry', 'iron_mine',
  ];
  const castleBonuses = BONUS_ORDER
    .filter((key) => castleBonusesFromServer?.[key])
    .map((key) => {
      const { level, ...params } = castleBonusesFromServer[key];
      return { key, img: BONUS_ICONS[key], lvl: level, params };
    });

  return (
    <div className="tab-content profile-tab">
      <style>{PROFILE_REDESIGN_CSS}</style>
      <style>{PROFILE_V2_CSS}</style>
      <div className="profile-ambient" aria-hidden>
        <span className="profile-ambient__fog" />
        <span className="profile-ambient__fire" />
        <span className="profile-ambient__edge" />
        <span className="profile-ambient__ash profile-ambient__ash--1" />
        <span className="profile-ambient__ash profile-ambient__ash--2" />
        <span className="profile-ambient__ash profile-ambient__ash--3" />
        <span className="profile-ambient__ash profile-ambient__ash--4" />
        <span className="profile-ambient__ash profile-ambient__ash--5" />
        <span className="profile-ambient__ash profile-ambient__ash--6" />
      </div>
      <div className="profile-headwrap">
        {/* Круглая иконка у заголовка убрана (просьба владельца): в шапке и так
            две круглые кнопки — «?» и шестерёнка, третий круг рядом лишний. */}
        <TabTitleRow title={t('profile.title')} helpId="tabs.profile" />
        {/* Настройки уехали с полотна профиля под шестерёнку: профиль — витрина,
            а не форма. Почта, пароль, звук и язык теперь живут здесь. */}
        <button
          type="button"
          className="profile-gear"
          onClick={() => setSettingsOpen((v) => !v)}
          aria-label={t('profile.settingsTitle')}
        >
          ⚙
        </button>
      </div>

      {settingsOpen && (
        <div className="profile-rok-panel" style={{ marginBottom: 12 }}>
          <ProfileSettingsSection
            userId={userId}
            user={user}
            onUserUpdate={onUserUpdate}
            onAvatarChanged={onAvatarChanged}
          />
          <div className="profile-language-picker">
            <h3 className="section-title">{t('profile.language')}</h3>
            <p className="profile-language-picker__hint">{t('profile.languageHint')}</p>
            <div className="profile-language-picker__grid">
              {localeOptions.map((loc) => (
                <button
                  key={loc.id}
                  type="button"
                  className={`profile-language-picker__btn ${locale === loc.id ? 'profile-language-picker__btn--active' : ''}`}
                  disabled={localeBusy}
                  onClick={() => changeLocale(loc.id)}
                >
                  <span className="profile-language-picker__flag">{loc.flag}</span>
                  <span className="profile-language-picker__label">{loc.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="profile-rok-hero profile-rok-hero--v2">
        <div className="profile-rok-banner">
          <div className="profile-rok-banner-vignette" />
        </div>

        <div className="profile-nc-row">
          <div className="profile-rok-avatar-wrap">
            <div className={`profile-rok-avatar-frame profile-rok-avatar-frame--${equippedFrame}`}>
              {crownNode(equippedCrown)}
              <div className="profile-rok-avatar-inner">
                <img
                  className={`profile-rok-avatar-img hero-bust-crop${profileUsesHeroPortrait ? ' profile-rok-avatar-img--portrait' : ''}`}
                  src={profileAvatarSrc}
                  alt=""
                  onError={(e) => { e.target.style.display = 'none'; e.target.nextSibling && (e.target.nextSibling.style.display = 'flex'); }}
                />
                <span className="profile-rok-avatar-icon" style={{ display: 'none' }}>👑</span>
              </div>
              <span className="profile-rok-level-ring">{lordLevel}</span>
              {frameOverlayNode(equippedFrame)}
            </div>
          </div>

          <div className="profile-nc-body">
            <h2 className="profile-rok-name">
              {lordNick || t('common.lord')}
              <button type="button" className="profile-rok-name-edit" onClick={() => { setRenameValue(lordNick || ''); setRenameError(''); setRenameOpen(true); }} aria-label={t('profile.rename.button')}>✎</button>
            </h2>
            <p className="profile-nc-title">{t(`profile.titles.name.${equippedTitle}`)}</p>
            <p className="profile-rok-kingdom">
              {t('profile.kingdomShort')}
              <button type="button" className="profile-id-toggle" onClick={revealAndCopyId} aria-label={t('profile.idReveal')}>
                {idCopied ? `✓ ${t('profile.idCopied')}` : (idRevealed ? formatPlayerId(userId) : '📋')}
              </button>
            </p>
          </div>
        </div>

        {(hasArenaCrown || hasFounderFrame) && (
          <div className="profile-cosmetic-bonuses">
            {hasArenaCrown && <span><img src="/images/ui/cosmetics/arena-crown.webp" alt="" /> +3% ATK</span>}
            {hasFounderFrame && <span><img src="/images/ui/cosmetics/exclusive-frame.webp" alt="" /> +5% DEF</span>}
          </div>
        )}
        {(founderBadge || season?.premiumActive || season?.eliteActive) && (
          <div className="profile-cosmetic-badges">
            {founderBadge && <span className="profile-founder-badge">⭐ Founder</span>}
            {season?.premiumActive && <span className="profile-pass-badge">🎫 Premium Pass</span>}
            {season?.eliteActive && <span className="profile-pass-badge profile-pass-badge--elite">💎 Elite Pass</span>}
          </div>
        )}
        <button
          type="button"
          className={`profile-vip-bar ${vip?.level > 0 ? 'profile-vip-bar--active' : ''}`}
          onClick={showVipPrivileges}
          aria-label={t('profile.vipPrivileges')}
        >
          <div className="profile-vip-bar__head">
            <span className="profile-vip-bar__badge">VIP {vip?.level || 0}</span>
            <span className="profile-vip-bar__goal">
              {vip
                ? (vip.next
                  ? t('profile.vipUntil', { spent: fmt(vip.spent), need: fmt(vip.next.need), level: vip.next.level })
                  : t('profile.vipMax'))
                : t('profile.vipShopHint')}
            </span>
          </div>
          <div className="profile-vip-bar__track">
            <div className="profile-vip-bar__fill" style={{ width: `${vipPct}%` }} />
          </div>
        </button>

        <div className="profile-rok-xp">
          <div className="profile-rok-xp-header">
            <span>{t('common.level')} {lordLevel}</span>
            <span>{lord.xp}/{lord.xpToNext} XP</span>
          </div>
          <div className="profile-xp-bar profile-rok-xp-bar">
            <div className="profile-xp-fill" style={{ width: `${xpPercent}%` }} />
          </div>
        </div>
      </div>

      {/* Гость: привязка email+пароля. Живёт в профиле, а не на экране
          кошелька: сканеры кошельков флагают связку «пароль + connect wallet»
          на одном экране как фишинг (1.9.12, кейс Phantom blocklist). */}
      {user && !user.registered && (
        <AccountUpgrade onUpgraded={(u) => { if (u && onUserUpdate) onUserUpdate(u); }} />
      )}

      {/* Мощь — главное число экрана, рядом вход в разбор. Ниже счёт боёв.
          Друзья уехали в меню: в этом ряду они смешивали боевые числа с
          социальными. */}
      <section className="profile-pw">
        <div className="profile-pw__top">
          <div className="profile-pw__val">
            <span className="profile-rok-power-icon">⚡</span>
            <span className="profile-pw__num">{fmt(totalPower)}</span>
            <span className="profile-pw__cap">{t('common.power')}</span>
            <InfoTip helpId="account.power" title={t('common.power')} />
          </div>
          <button type="button" className="profile-pw__more" onClick={() => scrollToAnchor('profile-power-breakdown')}>
            {t('profileV2.breakdown')} ›
          </button>
        </div>
        <div className="profile-pw__pills">
          <div className="profile-pw__pill profile-pw__pill--win">
            <b>{wins}</b>
            <small>{t('profile.wins')}</small>
          </div>
          <div className="profile-pw__pill profile-pw__pill--loss">
            <b>{losses}</b>
            <small>{t('profile.losses')}</small>
          </div>
          <div className="profile-pw__pill profile-pw__pill--rate">
            <b>{winRate}%</b>
            <small>{t('profile.winRate')}</small>
          </div>
        </div>
      </section>

      <ProfileStatsGrid
        glory={user?.glory || 0}
        heroesCount={heroes?.length || 0}
        daysInGame={daysInGame}
        achievementsDone={achievementsDoneCount}
        achievementsTotal={achievements.length}
      />

      <AllianceCard userId={userId} guildId={user?.guildId} onNavigateGuild={onNavigateGuild} />

      <SquadShowcase heroes={heroes} battleTeam={user?.battleTeam} onOpenHeroes={onNavigateHeroes} />

      <AchievementWall
        achievements={achievements}
        showcase={user?.showcaseAchievements}
        userId={userId}
        onUserUpdate={onUserUpdate}
      />

      {/* Галерея портретов сворачивается (2.0.6, просьба игрока): у собравшего
          коллекцию это сорок с лишним аватаров, и они отодвигали всё остальное
          в профиле на экран вниз. Аватар выбирают редко — по умолчанию закрыто. */}
      {heroes?.length > 0 && (
        <CollapsibleSection
          icon="🖼"
          title={t('profile.avatarTitle')}
          badge={heroes.length}
        >
        <div className="profile-avatar-picker">
          <p className="profile-avatar-picker__hint">{t('profile.avatarHint')}</p>
          <div className="profile-avatar-picker__grid">
            {heroes.map((h) => (
              <button
                key={h.uid}
                type="button"
              className={`profile-avatar-picker__slot ${activeAvatarId === h.templateId ? 'profile-avatar-picker__slot--active' : ''}`}
              disabled={avatarBusy || !heroes.length}
              onClick={() => pickAvatar(h.templateId)}
              title={h.name}
            >
              <img className="hero-bust-crop" src={heroCardInsertSrc(h.templateId)} alt={h.name} onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }} />
              </button>
            ))}
          </div>
        </div>
        </CollapsibleSection>
      )}

      <CollapsibleSection icon="🎨" title={t('profile.cosmetics.title')}>
        <p className="profile-cosmetics__group-label">{t('profile.titles.label')}</p>
        <div className="profile-titles">
          {PROFILE_TITLES.map((id) => {
            const unlocked = unlockedTitleSet.has(id);
            const active = equippedTitle === id;
            return (
              <button
                key={id}
                type="button"
                className={`profile-title-opt ${active ? 'profile-title-opt--active' : ''} ${!unlocked ? 'profile-title-opt--locked' : ''}`}
                disabled={!unlocked || titleBusy}
                onClick={() => handleEquipTitle(id)}
              >
                {t(`profile.titles.name.${id}`)}
                {!unlocked && ' 🔒'}
              </button>
            );
          })}
        </div>
        <p className="profile-cosmetics__hint">{t('profile.cosmetics.hint')}</p>

        {/* Live preview of the DRAFT selection — nothing is saved until Apply. */}
        <div className="profile-cosmetics__preview">
          <div className={`profile-rok-avatar-frame profile-rok-avatar-frame--${draftFrame} profile-cosmetics__preview-avatar`}>
            {crownNode(draftCrown)}
            <div className="profile-rok-avatar-inner">
              <img className="profile-rok-avatar-img hero-bust-crop" src={profileAvatarSrc} alt=""
                onError={(e) => { e.target.style.display = 'none'; }} />
            </div>
            {frameOverlayNode(draftFrame)}
          </div>
          <div className="profile-cosmetics__preview-actions">
            <button type="button" className="profile-cosmetics__apply" disabled={!cosmeticDirty || cosmeticBusy} onClick={applyCosmetics}>
              {cosmeticBusy ? t('profile.cosmetics.applying') : t('profile.cosmetics.apply')}
            </button>
            {cosmeticDirty && (
              <button type="button" className="profile-cosmetics__cancel" disabled={cosmeticBusy} onClick={resetCosmeticDraft}>
                {t('profile.cosmetics.cancel')}
              </button>
            )}
          </div>
        </div>

        <p className="profile-cosmetics__group-label">{t('profile.cosmetics.frames')}</p>
        <div className="profile-cosmetics__grid">
          {PROFILE_FRAMES.map((f) => {
            const locked = !unlockedFrames.has(f.id);
            const active = draftFrame === f.id;
            const equipped = equippedFrame === f.id;
            const lockText = f.rewardOnly
              ? t('profile.cosmetics.unlockRating')
              : f.ownedId ? t('profile.cosmetics.unlockShop') : t('profile.cosmetics.unlockLevel', { n: f.unlockLevel });
            return (
              <button
                key={f.id}
                type="button"
                className={`profile-cosmetic-opt ${active ? 'profile-cosmetic-opt--active' : ''} ${locked ? 'profile-cosmetic-opt--locked' : ''}`}
                disabled={locked || cosmeticBusy}
                onClick={() => setDraftFrame(f.id)}
              >
                <FrameSwatch id={f.id} avatarSrc={profileAvatarSrc} />
                <span className="profile-cosmetic-opt__label">{t(`profile.cosmetics.name.${f.id}`)}</span>
                {equipped && <span className="profile-cosmetic-opt__worn">{t('profile.cosmetics.worn')}</span>}
                {locked && <span className="profile-cosmetic-opt__lock">🔒 {lockText}</span>}
              </button>
            );
          })}
        </div>
        <p className="profile-cosmetics__group-label">{t('profile.cosmetics.crowns')}</p>
        <div className="profile-cosmetics__grid">
          {PROFILE_CROWNS.map((c) => {
            const locked = !unlockedCrowns.has(c.id);
            const active = draftCrown === c.id;
            const equipped = equippedCrown === c.id;
            const lockText = c.rewardOnly
              ? t('profile.cosmetics.unlockRating')
              : c.ownedId ? t('profile.cosmetics.unlockShop') : t('profile.cosmetics.unlockLevel', { n: c.unlockLevel });
            return (
              <button
                key={c.id}
                type="button"
                className={`profile-cosmetic-opt ${active ? 'profile-cosmetic-opt--active' : ''} ${locked ? 'profile-cosmetic-opt--locked' : ''}`}
                disabled={locked || cosmeticBusy}
                onClick={() => setDraftCrown(c.id)}
              >
                <CrownSwatch id={c.id} />
                <span className="profile-cosmetic-opt__label">{t(`profile.cosmetics.name.${c.id}`)}</span>
                {equipped && <span className="profile-cosmetic-opt__worn">{t('profile.cosmetics.worn')}</span>}
                {locked && <span className="profile-cosmetic-opt__lock">🔒 {lockText}</span>}
              </button>
            );
          })}
        </div>
      </CollapsibleSection>

      <div className="profile-rok-menu">
        {profileMenu.map(item => (
          <button
            key={item.id}
            type="button"
            className="profile-rok-menu-row"
            onClick={() => (item.action ? item.action() : scrollToAnchor(item.anchor))}
          >
            <img className="profile-rok-menu-icon" src={assetUrl(item.img)} alt="" aria-hidden loading="lazy" />
            <span className="profile-rok-menu-text">
              <span className="profile-rok-menu-label">{t(`profile.menu.${item.id}`)}</span>
              <span className="profile-rok-menu-sub">
                {t(`profile.menu.${item.id}Sub`, item.id === 'friends'
                  ? { count: referralJoined || referralCount }
                  : item.id === 'expertise'
                    ? { count: bloodRubies || 0 }
                    : undefined)}
              </span>
            </span>
            <span className="profile-rok-menu-chevron">›</span>
          </button>
        ))}
      </div>

      {/* 1.9.16: «Характеристики» — боевой паспорт отряда (без золота и VIP,
          как просил владелец). Стоит над разбором мощи: сначала «сколько я бью
          и держу», потом «из чего сложилась мощь». */}
      <CollapsibleSection icon="⚔️" title={t('profileV2.combatStats')}>
        <CombatStatsPanel userId={userId} />
      </CollapsibleSection>

      <div className="power-breakdown-card profile-rok-panel" id="profile-power-breakdown">
        <div className="power-breakdown-total">
          <span className="power-breakdown-icon">⚡</span>
          <div>
            <p className="power-breakdown-val">{fmt(totalPower)}</p>
            <p className="power-breakdown-label">{t('profile.powerBreakdown')}</p>
          </div>
        </div>
        {combatRating != null && combatRating !== totalPower && (
          <p className="power-breakdown-combat-rating">
            {t('profile.combatRating')}: <strong>{fmt(combatRating)}</strong>
          </p>
        )}
        {/*
          Жалоба игрока: «мощь падает сама по себе, улучшения теряются».
          Разгадка в том, что крафт-бусты входят в мощь и сгорают за 3–5 боёв:
          число падает без единого действия игрока, и это выглядит как откат
          прогресса. Предупреждаем прямо в панели мощи — там, где человек видит
          цифру, а не в рюкзаке, куда он не заглядывает после боя.
        */}
        {craftBuffs?.length > 0 && (
          <p className="power-breakdown-temp">
            ⏳ {t('profile.powerTemporary', {
              n: Math.min(...craftBuffs.map((b) => b.battlesLeft || 0)),
            })}
          </p>
        )}
        <div className="power-breakdown-bars">
          {[
            { key:'heroes', val: heroesPower, max: totalPower, color:'#e8b94d' },
            { key:'equipment', val: equipPower, max: totalPower, color:'#5aa7e0', labelKey:'profile.lordEquipmentSquad' },
            ...(powerBreakdown?.equipmentStats > 0 ? [{ key:'equipStats', val: powerBreakdown.equipmentStats, max: totalPower, color:'#7ec8a3' }] : []),
            ...(powerBreakdown?.equipmentSpecials > 0 ? [{ key:'equipSpecials', val: powerBreakdown.equipmentSpecials, max: totalPower, color:'#c97bd4' }] : []),
          ].map(row => (
            <div key={row.key} className="power-breakdown-row">
              <span className="power-breakdown-row-label">{t(row.labelKey || `profile.${row.key}`, row.labelParams)}</span>
              <div className="power-breakdown-row-track">
                <div className="power-breakdown-row-fill"
                  style={{ width:`${row.max>0?Math.round(row.val/row.max*100):0}%`, background:row.color }} />
              </div>
              <span className="power-breakdown-row-val">{fmt(row.val)}</span>
            </div>
          ))}
        </div>
        {sharedBonusRows.length > 0 && (
          <div className="profile-rok-vip-bonuses">
            <span>{t('profile.sharedBonuses')}</span>
            {sharedBonusRows.map((r) => (
              <span key={r.key}>{t(`profile.${r.key}`, r.list ? { list: r.list } : { pct: r.pct })}</span>
            ))}
          </div>
        )}
        {vip?.bonusIncome > 0 && (
          <div className="profile-rok-vip-bonuses">
            <span>{t('profile.incomeBonus', { pct: Math.round(vip.bonusIncome * 100) })}</span>
            <span>{t('profile.combatBonus', { pct: Math.round(vip.bonusCombat * 100) })}</span>
          </div>
        )}
      </div>

      <style>{PROFILE_CONSUMABLES_CSS}</style>
      <CollapsibleSection icon={sectionIcon('potion')} title={t('buffs.consumablesTitle')} defaultOpen>
      {craftBuffs?.length > 0 && (
        <div className="profile-craftbuffs">
          <p className="profile-craftbuffs__title">{t('buffs.active')}</p>
          {craftBuffs.map((b) => (
            <p key={b.id} className="profile-craftbuffs__item">
              <span>{b.icon || '✨'} {b.name}</span>
              <span className="profile-craftbuffs__left">{t('buffs.battlesLeft', { n: b.battlesLeft })}</span>
            </p>
          ))}
        </div>
      )}
      {ownedConsumables.length > 0 ? (
        <div className="profile-consumables">
          {ownedConsumables.map((c) => (
            <div key={c.id} className={`profile-consumable profile-consumable--${c.rarity || 'common'}`}>
              <span className="profile-consumable__icon">{c.icon || '🧪'}</span>
              <div className="profile-consumable__info">
                <p className="profile-consumable__name">
                  {c.name} <span className="profile-consumable__count">×{c.count}</span>
                </p>
                {c.description && <p className="profile-consumable__desc">{c.description}</p>}
              </div>
              <button
                type="button"
                className="btn-tiny profile-consumable__use"
                disabled={consumableBusy === c.id}
                onClick={() => handleUseConsumable(c.id)}
              >
                {consumableBusy === c.id ? '…' : t('buffs.activate')}
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className="profile-consumables__empty">
          {t('buffs.consumablesEmpty')}{' '}
          <button type="button" className="profile-consumables__link" onClick={onNavigateForge}>
            {t('buffs.openForge')}
          </button>
        </p>
      )}

      </CollapsibleSection>

      {castleBonuses.length > 0 && (
      <CollapsibleSection icon={sectionIcon('castle')} title={t('profile.castleBonuses')}>
      <div className="castle-bonus-list">
        {castleBonuses.map(b => (
          <div key={b.key} className="castle-bonus-row">
            <img className="castle-bonus-icon" src={assetUrl(b.img)} alt="" aria-hidden loading="lazy" />
            <div className="castle-bonus-info">
              <p className="castle-bonus-name">
                {t(`profile.buildings.${b.key}`)} <span className="castle-bonus-lvl">{t('profileExtra.buildingLevelShort', { lvl: b.lvl })}</span>
              </p>
              <p className="castle-bonus-text">{t(`profile.buildingBonus.${b.key}`, b.params)}</p>
            </div>
          </div>
        ))}
      </div>
      </CollapsibleSection>
      )}

      <ProfileSubtreeBoundary>
        <Suspense fallback={<p className="web3-panel__hint">{t('web3.loading')}</p>}>
          <LazyWeb3TokenPanel userId={userId} solana={solana} onUserUpdate={onUserUpdate} />
        </Suspense>
      </ProfileSubtreeBoundary>

      {achievements.length > 0 && (
        <CollapsibleSection id="profile-achievements" icon={sectionIcon('medal')} title={t('profile.achievements.title')} badge={achievementsClaimable > 0 ? achievementsClaimable : null}>
          <div className="profile-achievements">
            {achievements.map((a) => (
              <div key={a.id} className={`profile-ach${a.maxed ? ' profile-ach--maxed' : ''}`}>
                {ACH_ICON_NAME[a.id]
                  ? miscIcon(ACH_ICON_NAME[a.id], 'profile-ach__iconimg')
                  : <span className="profile-ach__icon">{a.icon}</span>}
                <div className="profile-ach__body">
                  <p className="profile-ach__name">
                    {t(`profile.achievements.name.${a.id}`)}
                    {!a.maxed && <span className="profile-ach__tier"> · {t('profile.achievements.tier', { n: a.tier })}</span>}
                  </p>
                  <div className="profile-ach__track">
                    <div className="profile-ach__fill" style={{ width: `${a.maxed ? 100 : Math.min(100, Math.round((a.value / a.target) * 100))}%` }} />
                  </div>
                  <p className="profile-ach__val">{a.maxed ? t('profile.achievements.done') : `${fmt(a.value)} / ${fmt(a.target)}`}</p>
                </div>
                {a.claimable ? (
                  <button type="button" className="btn-tiny profile-ach__claim" disabled={achievementBusy === a.id} onClick={() => handleClaimAchievement(a.id)}>
                    {achievementBusy === a.id ? '…' : t('profile.achievements.claim')}
                  </button>
                ) : a.maxed ? (
                  <span className="profile-ach__check">✓</span>
                ) : (
                  <span className="profile-ach__reward">
                    {a.reward?.crystals ? (
                      <><ResourceIcon type="crystals" size="sm" />{a.reward.crystals}</>
                    ) : a.reward?.gold ? (
                      <><ResourceIcon type="gold" size="sm" />{fmt(a.reward.gold)}</>
                    ) : ''}
                  </span>
                )}
              </div>
            ))}
          </div>
        </CollapsibleSection>
      )}

      <CollapsibleSection id="profile-rank-chests" icon={sectionIcon('chest')} title={t('profile.menu.chests')}>
        <ProfileSubtreeBoundary>
          <RankChestsSection userId={userId} power={totalPower} onClaimed={(tier) => onLocalReward(tier)} />
        </ProfileSubtreeBoundary>
      </CollapsibleSection>

      <ProfileSubtreeBoundary>
        <PurchaseHistorySection userId={userId} onNavigate={onNavigateShopArea} />
      </ProfileSubtreeBoundary>

      <CollapsibleSection id="profile-friends" icon={sectionIcon('friends')} title={t('profile.friends')}>
        <InviteFriendSection referralCount={referralCount} referralJoined={referralJoined} userId={userId} />
      </CollapsibleSection>

      {/* 1.9.39 (жалоба владельца: «не работает кнопка изменить имя»).
          Кнопка ✎ исправно открывала шторку — её просто не было видно.
          position: fixed отсчитывается не от вьюпорта, а от ближайшего предка,
          создающего containing block, и таким предком оказывался сам
          .tab-content: у него backdrop-filter. Профиль — длинная страница
          (~2300px), поэтому оверлей растягивался на всю её высоту, а шторка с
          align-items: flex-end уезжала в самый низ, за пределы экрана. Ломалось
          и на телефоне, и в браузере. Портал в document.body выносит оверлей
          из-под любых фильтров: на мобилке он привязан к вьюпорту, на десктопе
          — к колонке приложения. */}
      {renameOpen && typeof document !== 'undefined' && createPortal(
        <div className="sheet-overlay" onClick={() => !renameBusy && setRenameOpen(false)}>
          <div className="sheet profile-rename-sheet" onClick={(e) => e.stopPropagation()}>
            <h3 className="profile-rename-sheet__title">{t('profile.rename.title')}</h3>
            <p className="profile-rename-sheet__cost">
              {renameCost === 0 ? t('profile.rename.free') : t('profile.rename.cost', { n: renameCost })}
            </p>
            <input
              className="profile-rename-sheet__input"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              maxLength={18}
              placeholder={t('profile.rename.placeholder')}
            />
            {renameError && <p className="profile-rename-sheet__error">{renameError}</p>}
            <div className="profile-rename-sheet__actions">
              <button type="button" className="btn btn-ghost" disabled={renameBusy} onClick={() => setRenameOpen(false)}>
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={renameBusy || !renameValue.trim()}
                onClick={handleRename}
              >
                {renameBusy ? '…' : (renameCost === 0 ? t('profile.rename.confirmFree') : t('profile.rename.confirmPaid', { n: renameCost }))}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}

    </div>
  );
}
