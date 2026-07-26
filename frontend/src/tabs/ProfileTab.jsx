import React, { useState, useEffect, useCallback, useMemo, useRef, lazy, Suspense } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../i18n';
import { LOCALE_OPTIONS } from '../i18n/localeOptions';
import { api } from '../utils/api.js';
import { sceneBackgroundStyle } from '../constants/sceneBackgrounds';
import { assetUrl, uiAsset, buildingAsset, materialAsset, amuletAsset } from '../utils/imageAssets';
import { TAB_ICONS } from '../constants/tabIcons';
import NavIcon from '../components/NavIcon';
import ResourceIcon from '../components/ResourceIcon';
import SkillIcon from '../components/SkillIcon';
import EquipSprite from '../components/EquipSprite';
import GameButton from '../components/GameButton';
import LazyImg from '../components/LazyImg';
import StarRow from '../components/StarRow';
import { HelpButton, InfoTip, useInfo } from '../components/InfoTooltip';
import BattleTeamPowerPanel from '../components/BattleTeamPowerPanel';
import PvpSeasonPanel from '../components/PvpSeasonPanel';
import DisabledCtaHint, {
  pveFightDisabledReason,
  wavesDisabledReason,
  pvpFightDisabledReason,
  towerFightDisabledReason,
} from '../components/DisabledCtaHint';
import { resolveBackpackItemDisplay, legacyBackpackFromItems, CHEST_META, equipImageSrc, MATERIAL_CRAFT_RECIPES } from '../utils/backpackItems';
import { equipName, talentName } from '../utils/equipText';
import {
  HEROES_CATALOG, HERO_LOCAL, heroThumbSrc, heroCodexPortraitSrc, heroCardThumbSrc, heroArenaStanceSrc,
  heroCodexPortraitStyle, heroCodexFrameClass, catalogCodexFrameClass, normalizeHeroRarity, rarityFrameClass,
  resolveLordAvatar, resolveLordAvatarTemplateId,
} from '../data/heroesCatalog';
import {
  formatHeroHp, heroMaxHpDisplay, resolveCombatProfile, formatCombatStat, COMBAT_STAT_ORDER, COMBAT_STAT_META,
} from '../utils/heroDisplay';
import { skillStatChips, formatSkillStatsLine } from '../utils/skillStats';
import {
  EXPERTISE_MAX_PER_STAT, EXPERTISE_STAT_ORDER, expertiseCostFor,
  expertiseStatMeta, formatExpertiseCost, expertiseResetCrystalCost,
} from '../utils/expertiseConfig';
import { getTelegramProfile, openTelegramGroupInviteLink, TELEGRAM_FRIENDS_INVITE_LINK } from '../platform';
import WalletConnectChip from '../components/WalletConnectChip';
import TabTitleRow from '../components/TabTitleRow';
import PurchaseHistorySection from '../components/PurchaseHistorySection';
import {
  fmt,
  fmtIncPerSec,
  buildResourceRows,
  castleUpgradeCostDisplay,
  buildingUpgradeCostDisplay,
  bossImageForFloor,
  floorPreviewImage,
  isLockedFloor,
  heroMatchesCodexFilter,
  WORLDS,
  PATH_POSITIONS,
  TOWER_VISIBLE_RANGE,
  PVE_FLOOR_VISIBLE,
  BOSS_FLOOR_IMAGES,
  CASTLE_BUILDINGS,
  MAP_W,
  MAP_H,
  CASTLE_ROOMS,
  SUMMON_COST,
  SUMMON_PITY_MAX,
  STAT_MAX,
  STAT_COLOR,
  HERO_CODEX_FILTERS,
  RARITY_STYLES,
  RARITY_LABEL,
  CDX_STAT_MAX,
  CDX_STAT_CLR,
  CDX_STAT_ICON,
  CDX_STAT_NAME,
  CASTLE_UPGRADES,
  DISPLAY_SLOTS,
  TREE_POSITIONS,
  layeredSceneBgStyle,
  EQUIP_SLOTS,
  EQUIP_META,
  SPECIAL_LABELS,
} from '../app/gameUiShared';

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

export function InviteFriendSection({ referralCount, userId }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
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
            +{fmt(3000)} <ResourceIcon type="gold" size="sm" className="invite-sub__icon" /> {t('profileExtra.inviteAnd')} +50 <ResourceIcon type="crystals" size="sm" className="invite-sub__icon" /> {t('profileExtra.invitePer', { count: referralCount })}
          </p>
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

function EquipSlotPicker({ slot, meta, equippedItem, items, busy, onClose, onEquip, onUnequip, onNavigateForge }) {
  const { t } = useI18n();
  return createPortal(
    <div className="help-modal-overlay" onClick={onClose}>
      <div className="help-modal" style={{ maxWidth: 380, maxHeight: '80vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
        <button type="button" className="help-modal-close" onClick={onClose} aria-label={t('profileExtra.slotClose')}>✕</button>
        <h3 className="help-modal-title">{meta.icon} {meta.nameKey ? t(meta.nameKey) : meta.name}</h3>

        {equippedItem && (
          <div className="equip-slot-picker__current">
            <div className="equip-slot-picker__current-img">
              <EquipSprite src={equipImageSrc(equippedItem)} variant="backpack" className="backpack-slot__equip-img" />
            </div>
            <div className="equip-slot-picker__current-info">
              <p className="equip-slot-picker__current-name">{equipName(t, equippedItem)}</p>
              {equippedItem.bonusText && <p className="equip-slot-picker__current-bonus">{equippedItem.bonusText}</p>}
            </div>
            <button type="button" className="btn-tiny" disabled={busy} onClick={onUnequip}>{t('profileExtra.unequip')}</button>
          </div>
        )}

        <p className="equip-slot-picker__label">{t('profileExtra.backpackAvail')}</p>
        {items.length === 0 ? (
          <p className="empty-text" style={{ margin: '0 0 10px' }}>{t('profileExtra.noItems')}</p>
        ) : (
          <div className="equip-slot-picker__grid">
            {items.map((item) => {
              const isWorn = equippedItem?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`backpack-slot backpack-slot--filled backpack-slot--equip backpack-slot--rarity-${item.rarity || 'common'}`}
                  disabled={busy || isWorn}
                  onClick={() => onEquip(item)}
                  title={equipName(t, item)}
                >
                  <EquipSprite src={equipImageSrc(item)} variant="backpack" className="backpack-slot__equip-img" />
                  {isWorn && <span className="equip-slot-picker__worn-tag">{t('profileExtra.worn')}</span>}
                </button>
              );
            })}
          </div>
        )}

        {onNavigateForge && (
          <button type="button" className="btn btn-ghost" style={{ marginTop: 12, width: '100%' }} onClick={() => { onClose(); onNavigateForge(); }}>
            {t('profileExtra.toForge')}
          </button>
        )}
      </div>
    </div>,
    document.body,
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

export default function ProfileTab({ userId, user, lordNick, lordLevel, lord, power, powerBreakdown, equipBonus, equipSpecials, equipped, inventory, resources, buildings, heroes, lordAvatarTemplateId, onNavigateForge, onNavigateRating, onNavigateGuild, onNavigateExpertise, onNavigateShopArea, onEquip, onUnequip, bloodRubies, wins, losses, referralCount, onLocalReward, onUserUpdate, onNickChanged, onAvatarChanged, vip, solana, ownedCosmetics, founderBadge, season, backpackItems, craftBuffs, craftConfig, onUseCrafted }) {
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
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [localeBusy, setLocaleBusy] = useState(false);
  const [vipLevels, setVipLevels] = useState(null);
  const [activeSlot, setActiveSlot] = useState(null);
  const [equipBusy, setEquipBusy] = useState(false);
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
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);
  const [renameError, setRenameError] = useState('');
  const achievements = user?.achievements || [];
  const achievementsClaimable = achievements.filter((a) => a.claimable).length;
  const [achievementBusy, setAchievementBusy] = useState(null);
  const equippedTitle = user?.equippedTitle || 'novice';
  const unlockedTitleSet = new Set(user?.unlockedTitles || ['novice']);
  const [titleBusy, setTitleBusy] = useState(false);
  const resolvedAvatarSrc = resolveLordAvatar({ lordAvatarTemplateId }, heroes);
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

  async function handleEquipItem(item) {
    if (equipBusy || !item?.id) return;
    setEquipBusy(true);
    try {
      await onEquip?.(item);
      setActiveSlot(null);
    } catch { /* ошибка уже показана глобальным баннером */ }
    setEquipBusy(false);
  }

  async function handleUnequipSlot() {
    if (equipBusy || !activeSlot) return;
    setEquipBusy(true);
    try {
      await onUnequip?.(activeSlot);
      setActiveSlot(null);
    } catch { /* ошибка уже показана глобальным баннером */ }
    setEquipBusy(false);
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

  const profileMenu = [
    { id: 'expertise', img: '/images/ui/misc/icon-power.webp', action: onNavigateExpertise },
    { id: 'chests', img: '/images/ui/chest/chest-gold.webp', anchor: 'profile-rank-chests' },
    { id: 'friends', img: '/images/ui/misc/icon-vip.webp', anchor: 'profile-friends' },
  ];

  function scrollToAnchor(id) {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // Реальные бонусы построек — те же формулы, что и в бэкенде/фронте, показываем честно
  const kazarmaLvl = buildings?.kazarma?.level || 1;
  const kuznitsaLvl = buildings?.kuznitsa?.level || 1;
  const akademiyaLvl = buildings?.akademiya?.level || 1;
  const laboratoriyaLvl = buildings?.laboratoriya?.level || 1;
  const arenaLvl = buildings?.arena?.level || 1;
  const sokrovLvl = buildings?.sokrovischnitsa?.level || 1;
  const goldMineLvl = buildings?.gold_mine?.level || 1;
  const sawmillLvl = buildings?.sawmill?.level || 1;
  const quarryLvl = buildings?.quarry?.level || 1;
  const ironMineLvl = buildings?.iron_mine?.level || 1;
  // Зеркало backend RESOURCE_BUILDING_GROWTH (economy.js): +45% добычи за уровень.
  const productionRate = (base, level) => Math.round(base * Math.pow(1.45, level - 1));

  // Сгенерированные иконки вместо emoji (1.5.7) — все прозрачные, без чёрных боксов.
  const castleBonuses = [
    { img:'/images/ui/misc/icon-sword.webp', key:'kazarma', lvl:kazarmaLvl, params:{ dmg:kazarmaLvl*3, hp:kazarmaLvl*5 } },
    { img:'/images/ui/misc/icon-gears.webp', key:'kuznitsa', lvl:kuznitsaLvl, params:{ pct:Math.min(Math.max(0, kuznitsaLvl-1)*4,60) } },
    { img:'/images/ui/misc/icon-xp-scroll.webp', key:'akademiya', lvl:akademiyaLvl, params:{ xp:akademiyaLvl*6 } },
    { img:'/images/materials/magic_essence.webp', key:'laboratoriya', lvl:laboratoriyaLvl, params:{ pct:Math.min(laboratoriyaLvl*4,60) } },
    { img:'/images/rating/icons/mode-pvp.webp', key:'arena', lvl:arenaLvl, params:{ pct:arenaLvl*4 } },
    { img:'/images/ui/misc/icon-resource-box.webp', key:'sokrovischnitsa', lvl:sokrovLvl, params:{ pct:Math.max(0, sokrovLvl-1)*3 } },
    { img:'/images/ui/res/res-gold.webp', key:'gold_mine', lvl:goldMineLvl, params:{ rate:productionRate(3000, goldMineLvl) } },
    { img:'/images/ui/res/res-wood.webp', key:'sawmill', lvl:sawmillLvl, params:{ rate:productionRate(3000, sawmillLvl) } },
    { img:'/images/ui/res/res-stone.webp', key:'quarry', lvl:quarryLvl, params:{ rate:productionRate(3000, quarryLvl) } },
    { img:'/images/ui/res/res-iron.webp', key:'iron_mine', lvl:ironMineLvl, params:{ rate:productionRate(3000, ironMineLvl) } },
  ];

  return (
    <div className="tab-content profile-tab">
      <style>{PROFILE_REDESIGN_CSS}</style>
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
      <TabTitleRow titleImg={TAB_ICONS.profile} title={t('profile.title')} helpId="tabs.profile" />

      <div className="profile-rok-hero">
        <div className="profile-rok-banner">
          <div className="profile-rok-banner-vignette" />
        </div>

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

        <h2 className="profile-rok-name">
          {lordNick || t('common.lord')}
          <button type="button" className="profile-rok-name-edit" onClick={() => { setRenameValue(lordNick || ''); setRenameError(''); setRenameOpen(true); }} aria-label={t('profile.rename.button')}>✎</button>
        </h2>
        <p className="profile-rok-title">{t(`profile.titles.name.${equippedTitle}`)}</p>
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
        <p className="profile-rok-kingdom">{t('profile.kingdom', { id: formatPlayerId(userId) })}</p>

        <div className="profile-rok-power-row">
          <span className="profile-rok-power-icon">⚡</span>
          <span className="profile-rok-power-val">{fmt(totalPower)}</span>
          <span className="profile-rok-power-label">{t('common.power')}</span>
          <InfoTip helpId="account.power" title={t('common.power')} />
        </div>

        {vip ? (
          <button type="button" className="profile-rok-vip" onClick={showVipPrivileges} aria-label={t('profile.vipPrivileges')}>
            <span className="profile-rok-vip-badge">VIP {vip.level}</span>
            <span className="profile-rok-vip-sub">
              {vip.next
                ? t('profile.vipUntil', { spent: fmt(vip.spent), need: fmt(vip.next.need), level: vip.next.level })
                : t('profile.vipMax')}
            </span>
            <span className="profile-rok-vip-hint">{t('profile.vipHint')}</span>
          </button>
        ) : (
          <button type="button" className="profile-rok-vip profile-rok-vip--empty" onClick={showVipPrivileges} aria-label={t('profile.vipPrivileges')}>
            <span className="profile-rok-vip-badge profile-rok-vip-badge--dim">VIP 0</span>
            <span className="profile-rok-vip-sub">{t('profile.vipShopHint')}</span>
            <span className="profile-rok-vip-hint">{t('profile.vipHint')}</span>
          </button>
        )}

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

      <div className="profile-rok-stats">
        <div className="profile-rok-stat">
          <span className="profile-rok-stat-icon">🏆</span>
          <b>{wins}</b>
          <small>{t('profile.wins')}</small>
        </div>
        <div className="profile-rok-stat">
          <span className="profile-rok-stat-icon">💀</span>
          <b>{losses}</b>
          <small>{t('profile.losses')}</small>
        </div>
        <div className="profile-rok-stat">
          <span className="profile-rok-stat-icon">📊</span>
          <b>{winRate}%</b>
          <small>{t('profile.winRate')}</small>
        </div>
        <div className="profile-rok-stat">
          <span className="profile-rok-stat-icon">👥</span>
          <b>{referralCount}</b>
          <small>{t('profile.friends')}</small>
        </div>
      </div>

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

      <CollapsibleSection icon="⚙️" title={t('profile.settingsTitle')}>
        <ProfileSettingsSection
          userId={userId}
          user={user}
          onUserUpdate={onUserUpdate}
          onAvatarChanged={onAvatarChanged}
        />
      </CollapsibleSection>

      {heroes?.length > 0 && (
        <div className="profile-avatar-picker">
          <h3 className="section-title">{t('profile.avatarTitle')}</h3>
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
              <img className="hero-bust-crop" src={heroCodexPortraitSrc(h.templateId)} alt={h.name} onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }} />
              </button>
            ))}
          </div>
        </div>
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
                  ? { count: referralCount }
                  : item.id === 'expertise'
                    ? { count: bloodRubies || 0 }
                    : undefined)}
              </span>
            </span>
            <span className="profile-rok-menu-chevron">›</span>
          </button>
        ))}
      </div>

      <div className="power-breakdown-card profile-rok-panel">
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
        <div className="power-breakdown-bars">
          {[
            { key:'heroes', val: heroesPower, max: totalPower, color:'#e8b94d' },
            { key:'equipment', val: equipPower, max: totalPower, color:'#5aa7e0', labelKey:'profile.lordEquipmentSquad', labelParams:{ n: powerBreakdown?.equipmentTeamSize || 3 } },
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

      <CollapsibleSection title={t('profile.equipSection')} defaultOpen>
      <div className="profile-equip-grid">
        {EQUIP_SLOTS.map(slot => {
          const item = (equipped || {})[slot];
          const meta = EQUIP_META[slot];
          return (
            <button
              type="button"
              key={slot}
              className={`profile-slot profile-slot--clickable ${item ? 'profile-slot-filled profile-slot-'+item.rarity : 'profile-slot-empty'}`}
              onClick={() => setActiveSlot(slot)}
            >
              {item ? (
                <>
                  <EquipSprite src={equipImageSrc(item)} variant="backpack" className="profile-slot__img" />
                  <p className="profile-slot-name">{equipName(t, item)}</p>
                  <p className="profile-slot-bonus">
                    {item.bonusText || (item.bonus
                      ? Object.entries(item.bonus)
                        .filter(([, v]) => Number(v) > 0)
                        .map(([k, v]) => `+${v}${k === 'crit' ? '%' : ''} ${k.toUpperCase()}`)
                        .join(' ')
                      : '')}
                  </p>
                </>
              ) : (
                <>
                  {meta.img
                    ? <NavIcon src={meta.img} alt="" className="profile-slot-iconimg" />
                    : <span className="profile-slot-icon">➕</span>}
                  <p className="profile-slot-empty-label">{meta.nameKey ? t(meta.nameKey) : meta.name}</p>
                </>
              )}
            </button>
          );
        })}
      </div>

      {Object.values(equipBonus || {}).some(v=>v>0) && (
        <div className="profile-equip-bonus">
          <p className="profile-equip-bonus-title">{t('profile.equipBonusTitle')}</p>
          <div className="profile-bonus-row">
            {Object.entries(equipBonus || {}).filter(([,v])=>v>0).map(([k,v])=>(
              <span key={k} className="profile-bonus-chip">+{v}{k === 'crit' ? '%' : ''} {k.toUpperCase()}</span>
            ))}
          </div>
        </div>
      )}
      {Object.values(equipSpecials || {}).some(v => v > 0) && (
        <div className="profile-equip-bonus profile-equip-bonus--special">
          <p className="profile-equip-bonus-title">{t('profile.equipSpecialTitle')}</p>
          <div className="profile-bonus-row">
            {Object.entries(equipSpecials).filter(([,v]) => v > 0).map(([k, v]) => (
              <span key={k} className="profile-bonus-chip profile-bonus-chip--legend">+{Math.round(v * 100)}% {t(`ui.special.${k}`)}</span>
            ))}
          </div>
        </div>
      )}

      </CollapsibleSection>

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

      <ProfileSubtreeBoundary>
        <Suspense fallback={<p className="web3-panel__hint">{t('web3.loading')}</p>}>
          <LazyWeb3TokenPanel userId={userId} solana={solana} onUserUpdate={onUserUpdate} />
        </Suspense>
      </ProfileSubtreeBoundary>

      {achievements.length > 0 && (
        <CollapsibleSection icon={sectionIcon('medal')} title={t('profile.achievements.title')} badge={achievementsClaimable > 0 ? achievementsClaimable : null}>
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
        <InviteFriendSection referralCount={referralCount} userId={userId} />
      </CollapsibleSection>

      {renameOpen && (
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
        </div>
      )}

      {activeSlot && (
        <EquipSlotPicker
          slot={activeSlot}
          meta={EQUIP_META[activeSlot]}
          equippedItem={(equipped || {})[activeSlot]}
          items={(inventory || []).filter((i) => i.slot === activeSlot)}
          busy={equipBusy}
          onClose={() => setActiveSlot(null)}
          onEquip={handleEquipItem}
          onUnequip={handleUnequipSlot}
          onNavigateForge={onNavigateForge}
        />
      )}
    </div>
  );
}
