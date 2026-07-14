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
import { resolveBackpackItemDisplay, legacyBackpackFromItems, CHEST_META, equipImageSrc } from '../utils/backpackItems';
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

const BattleScene = lazy(() => import('../components/BattleScene'));

export function RankChestsSection({ userId, power, onClaimed }) {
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
      setMsg(`✅ Получен ${data.tier.name}!`);
      setTimeout(() => setMsg(''), 2000);
      onClaimed(data);
      load();
    } catch (e) { setMsg(e.message); setTimeout(() => setMsg(''), 2000); }
  }

  if (!tiers) return null;

  return (
    <div className="rank-chests">
      <h3 className="section-title">🎁 Сундуки за мощь</h3>
      {msg && <p className="forge-msg">{msg}</p>}
      <div className="rank-chest-list">
        {tiers.map(t => (
          <div key={t.id} className={`rank-chest-card ${!t.unlocked ? 'rank-chest-locked' : ''} ${t.claimed ? 'rank-chest-claimed' : ''}`}>
            <span className="rank-chest-icon">{t.icon}</span>
            <div className="rank-chest-info">
              <p className="rank-chest-name">{t.name}</p>
              <p className="rank-chest-req">Мощь {fmt(t.minPower)}+</p>
              <p className="rank-chest-reward">🪙 {fmt(t.gold)} · 💎 {fmt(t.crystals)}</p>
            </div>
            {t.claimed ? (
              <span className="rank-chest-done">✓</span>
            ) : t.unlocked ? (
              <button className="btn-tiny" onClick={() => handleClaim(t.id)}>Забрать</button>
            ) : (
              <span className="rank-chest-lock">🔒</span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export function InviteFriendSection({ referralCount }) {
  function handleInvite(e) {
    e.preventDefault();
    const opened = openTelegramGroupInviteLink(TELEGRAM_FRIENDS_INVITE_LINK);
    if (!opened) {
      window.alert(`Откройте ссылку вручную: ${TELEGRAM_FRIENDS_INVITE_LINK}`);
    }
  }

  return (
    <div className="invite-card">
      <div className="invite-card-left">
        <span className="invite-icon">👥</span>
        <div>
          <p className="invite-title">Пригласи друга</p>
          <p className="invite-sub">
            +{fmt(3000)} <ResourceIcon type="gold" size="sm" className="invite-sub__icon" /> и +50 <ResourceIcon type="crystals" size="sm" className="invite-sub__icon" /> за каждого · Приглашено: {referralCount}
          </p>
        </div>
      </div>
      <a
        href={TELEGRAM_FRIENDS_INVITE_LINK}
        target="_blank"
        rel="noopener noreferrer"
        className="btn-tiny invite-card__invite-btn"
        onClick={handleInvite}
      >
        Пригласить
      </a>
    </div>
  );
}

export function formatVipPerks(tier) {
  const perks = [];
  if (tier.bonusIncome > 0) perks.push(`+${Math.round(tier.bonusIncome * 100)}% к доходу зданий`);
  if (tier.bonusCombat > 0) perks.push(`+${Math.round(tier.bonusCombat * 100)}% к урону в бою`);
  if (tier.shopDiscount > 0) perks.push(`−${Math.round(tier.shopDiscount * 100)}% на покупку алмазов за золото`);
  return perks;
}

export function VipPrivilegesBody({ levels, vip }) {
  const tiers = (levels || []).filter((t) => t.level > 0);
  return (
    <div className="vip-privileges">
      <p className="vip-privileges__intro">
        VIP повышается от покупок алмазов в магазине. Бонусы действуют постоянно.
      </p>
      {tiers.map((tier) => {
        const active = (vip?.level || 0) >= tier.level;
        return (
          <div key={tier.level} className={`vip-privileges__row ${active ? 'vip-privileges__row--active' : ''}`}>
            <div className="vip-privileges__head">
              <b>VIP {tier.level}</b>
              <span className="vip-privileges__need">{fmt(tier.need)} 💎 потрачено</span>
            </div>
            <ul className="vip-privileges__list">
              {formatVipPerks(tier).map((line) => (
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
  return createPortal(
    <div className="help-modal-overlay" onClick={onClose}>
      <div className="help-modal" style={{ maxWidth: 380, maxHeight: '80vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
        <button type="button" className="help-modal-close" onClick={onClose} aria-label="Закрыть">✕</button>
        <h3 className="help-modal-title">{meta.icon} {meta.name}</h3>

        {equippedItem && (
          <div className="equip-slot-picker__current">
            <div className="equip-slot-picker__current-img">
              <EquipSprite src={equipImageSrc(equippedItem)} variant="backpack" className="backpack-slot__equip-img" />
            </div>
            <div className="equip-slot-picker__current-info">
              <p className="equip-slot-picker__current-name">{equippedItem.name}</p>
              {equippedItem.bonusText && <p className="equip-slot-picker__current-bonus">{equippedItem.bonusText}</p>}
            </div>
            <button type="button" className="btn-tiny" disabled={busy} onClick={onUnequip}>Снять</button>
          </div>
        )}

        <p className="equip-slot-picker__label">Доступно в рюкзаке:</p>
        {items.length === 0 ? (
          <p className="empty-text" style={{ margin: '0 0 10px' }}>Нет предметов — скрафтите в Кузнице</p>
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
                  title={item.name}
                >
                  <EquipSprite src={equipImageSrc(item)} variant="backpack" className="backpack-slot__equip-img" />
                  {isWorn && <span className="equip-slot-picker__worn-tag">Надето</span>}
                </button>
              );
            })}
          </div>
        )}

        {onNavigateForge && (
          <button type="button" className="btn btn-ghost" style={{ marginTop: 12, width: '100%' }} onClick={() => { onClose(); onNavigateForge(); }}>
            ⚒️ В кузницу — скрафтить
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
}

export default function ProfileTab({ userId, lordNick, lordLevel, lord, power, powerBreakdown, equipBonus, equipSpecials, equipped, inventory, resources, buildings, heroes, lordAvatarTemplateId, onNavigateForge, onNavigateRating, onNavigateGuild, onNavigateExpertise, onNavigateShopArea, onEquip, onUnequip, bloodRubies, wins, losses, referralCount, onLocalReward, onUserUpdate, onAvatarChanged, vip, solana, ownedCosmetics, founderBadge, season }) {
  const { t, locale, setLocale } = useI18n();
  const localeOptions = LOCALE_OPTIONS;
  const { openInfo } = useInfo();
  const heroesPower = powerBreakdown?.heroes ?? power;
  const equipPower = powerBreakdown?.equipment ?? Object.values(equipBonus || {}).reduce((s, v) => s + v, 0) * 3;
  const totalPower = powerBreakdown?.total ?? (power + equipPower);
  const combatRating = powerBreakdown?.combatRating;
  const winRate      = wins + losses > 0 ? Math.round((wins/(wins+losses))*100) : 0;
  const xpPercent    = Math.min(100, Math.round(lord.xp / lord.xpToNext * 100));
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [localeBusy, setLocaleBusy] = useState(false);
  const [vipLevels, setVipLevels] = useState(null);
  const [activeSlot, setActiveSlot] = useState(null);
  const [equipBusy, setEquipBusy] = useState(false);
  const profileAvatarSrc = resolveLordAvatar({ lordAvatarTemplateId }, heroes);
  const activeAvatarId = resolveLordAvatarTemplateId({ lordAvatarTemplateId }, heroes);
  const profileUsesHeroPortrait = true;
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
    if (avatarBusy) return;
    setAvatarBusy(true);
    onUserUpdate((prev) => (prev ? { ...prev, lordAvatarTemplateId: templateId } : prev));
    onAvatarChanged?.();
    try {
      const data = await api('/api/profile/avatar', { userId, templateId });
      onUserUpdate(data.user);
      onAvatarChanged?.();
    } catch (e) {
      onUserUpdate((prev) => (prev ? { ...prev, lordAvatarTemplateId } : prev));
      onAvatarChanged?.();
    }
    setAvatarBusy(false);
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

  const profileMenu = [
    { id: 'expertise', icon: '💎', action: onNavigateExpertise },
    { id: 'rating', icon: '🥇', action: onNavigateRating },
    { id: 'forge', icon: '⚒️', action: onNavigateForge },
    { id: 'guild', icon: '🛡️', action: onNavigateGuild },
    { id: 'chests', icon: '🎁', anchor: 'profile-rank-chests' },
    { id: 'friends', icon: '👥', anchor: 'profile-friends' },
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
  const productionRate = (base, level) => Math.round(base * Math.pow(1.35, level - 1));

  const castleBonuses = [
    { icon:'⚔️', key:'kazarma', lvl:kazarmaLvl, params:{ dmg:kazarmaLvl*3, hp:kazarmaLvl*5 } },
    { icon:'⚒️', key:'kuznitsa', lvl:kuznitsaLvl, params:{ pct:Math.min(kuznitsaLvl*4,60) } },
    { icon:'📜', key:'akademiya', lvl:akademiyaLvl, params:{ xp:akademiyaLvl*6 } },
    { icon:'🧪', key:'laboratoriya', lvl:laboratoriyaLvl, params:{ pct:Math.min(laboratoriyaLvl*4,60) } },
    { icon:'🏟️', key:'arena', lvl:arenaLvl, params:{ pct:arenaLvl*4 } },
    { icon:'💰', key:'sokrovischnitsa', lvl:sokrovLvl, params:{ pct:Math.max(0, sokrovLvl-1)*3 } },
    { icon:'⛏️', key:'gold_mine', lvl:goldMineLvl, params:{ rate:productionRate(400, goldMineLvl) } },
    { icon:'🌲', key:'sawmill', lvl:sawmillLvl, params:{ rate:productionRate(250, sawmillLvl) } },
    { icon:'🪨', key:'quarry', lvl:quarryLvl, params:{ rate:productionRate(200, quarryLvl) } },
    { icon:'⚙️', key:'iron_mine', lvl:ironMineLvl, params:{ rate:productionRate(150, ironMineLvl) } },
  ];

  return (
    <div className="tab-content profile-tab">
      <TabTitleRow titleImg={TAB_ICONS.profile} title={t('profile.title')} helpId="tabs.profile" />

      <div className="profile-rok-hero">
        <div className="profile-rok-banner">
          <div className="profile-rok-banner-vignette" />
        </div>

        <div className="profile-rok-avatar-wrap">
          <div className={`profile-rok-avatar-frame${hasFounderFrame ? ' profile-rok-avatar-frame--founder' : ''}`}>
            {hasArenaCrown && <img className="profile-cosmetic-crown" src="/images/ui/cosmetics/arena-crown.webp" alt="" aria-hidden />}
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
            {hasFounderFrame && <img className="profile-cosmetic-frame" src="/images/ui/cosmetics/exclusive-frame.webp" alt="" aria-hidden />}
          </div>
        </div>

        <h2 className="profile-rok-name">{lordNick || t('common.lord')}</h2>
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
        <p className="profile-rok-kingdom">{t('profile.kingdom', { id: userId.slice(0, 8) })}</p>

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
              disabled={avatarBusy}
              onClick={() => pickAvatar(h.templateId)}
              title={h.name}
            >
              <img className="hero-bust-crop" src={heroCodexPortraitSrc(h.templateId)} alt={h.name} onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }} />
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="profile-rok-menu">
        {profileMenu.map(item => (
          <button
            key={item.id}
            type="button"
            className="profile-rok-menu-row"
            onClick={() => (item.action ? item.action() : scrollToAnchor(item.anchor))}
          >
            <span className="profile-rok-menu-icon">{item.icon}</span>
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
            { key:'equipment', val: equipPower, max: totalPower, color:'#5aa7e0' },
            ...(powerBreakdown?.equipmentStats > 0 ? [{ key:'equipStats', val: powerBreakdown.equipmentStats, max: totalPower, color:'#7ec8a3' }] : []),
            ...(powerBreakdown?.equipmentSpecials > 0 ? [{ key:'equipSpecials', val: powerBreakdown.equipmentSpecials, max: totalPower, color:'#c97bd4' }] : []),
          ].map(row => (
            <div key={row.key} className="power-breakdown-row">
              <span className="power-breakdown-row-label">{t(`profile.${row.key}`)}</span>
              <div className="power-breakdown-row-track">
                <div className="power-breakdown-row-fill"
                  style={{ width:`${row.max>0?Math.round(row.val/row.max*100):0}%`, background:row.color }} />
              </div>
              <span className="power-breakdown-row-val">{fmt(row.val)}</span>
            </div>
          ))}
        </div>
        {vip?.bonusIncome > 0 && (
          <div className="profile-rok-vip-bonuses">
            <span>{t('profile.incomeBonus', { pct: Math.round(vip.bonusIncome * 100) })}</span>
            <span>{t('profile.combatBonus', { pct: Math.round(vip.bonusCombat * 100) })}</span>
          </div>
        )}
      </div>

      <h3 className="section-title">{t('profile.equipSection')}</h3>
      <div className="profile-equip-grid">
        {EQUIP_SLOTS.map(slot => {
          const item = equipped[slot];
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
                  <p className="profile-slot-name">{item.name}</p>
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
                  <span className="profile-slot-icon">➕</span>
                  <p className="profile-slot-empty-label">{meta.name}</p>
                </>
              )}
            </button>
          );
        })}
      </div>

      {Object.values(equipBonus).some(v=>v>0) && (
        <div className="profile-equip-bonus">
          <p className="profile-equip-bonus-title">{t('profile.equipBonusTitle')}</p>
          <div className="profile-bonus-row">
            {Object.entries(equipBonus).filter(([,v])=>v>0).map(([k,v])=>(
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
              <span key={k} className="profile-bonus-chip profile-bonus-chip--legend">+{Math.round(v * 100)}% {SPECIAL_LABELS[k]}</span>
            ))}
          </div>
        </div>
      )}

      <h3 className="section-title">{t('profile.castleBonuses')}</h3>
      <div className="castle-bonus-list">
        {castleBonuses.map(b => (
          <div key={b.key} className="castle-bonus-row">
            <span className="castle-bonus-icon">{b.icon}</span>
            <div className="castle-bonus-info">
              <p className="castle-bonus-name">
                {t(`profile.buildings.${b.key}`)} <span className="castle-bonus-lvl">ур.{b.lvl}</span>
              </p>
              <p className="castle-bonus-text">{t(`profile.buildingBonus.${b.key}`, b.params)}</p>
            </div>
          </div>
        ))}
      </div>

      <Suspense fallback={<p className="web3-panel__hint">Загрузка Web3…</p>}>
        <LazyWeb3TokenPanel userId={userId} solana={solana} onUserUpdate={onUserUpdate} />
      </Suspense>

      <div id="profile-rank-chests">
        <RankChestsSection userId={userId} power={totalPower} onClaimed={(tier) => onLocalReward(tier)} />
      </div>

      <PurchaseHistorySection userId={userId} onNavigate={onNavigateShopArea} />

      <h3 className="section-title" id="profile-friends">👥 Друзья</h3>
      <InviteFriendSection referralCount={referralCount} />

      {activeSlot && (
        <EquipSlotPicker
          slot={activeSlot}
          meta={EQUIP_META[activeSlot]}
          equippedItem={equipped[activeSlot]}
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
