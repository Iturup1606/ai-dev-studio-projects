import React, { useState, useEffect, useCallback, useMemo, useRef, lazy, Suspense } from 'react';
import { createPortal } from 'react-dom';
import { getUserId, setCanonicalUserId, setGuestSecret, openTelegramGroupInviteLink, TELEGRAM_FRIENDS_INVITE_LINK } from './platform';
import { buildInitPayload } from './app/buildInitPayload';
import { useI18n, LOCALES } from './i18n';
import { api, setSessionToken, getSessionToken, setApiInitHandler, setApiAuthFailHandler } from './utils/api.js';
import AuthGate from './components/AuthGate';
import { computeProgressGoals } from './utils/progressGoals';
import { trackGameEvent } from './utils/gameAnalytics';
import {
  formatHeroHp,
  heroMaxHpDisplay,
  resolveCombatProfile,
  formatCombatStat,
  COMBAT_STAT_ORDER,
  COMBAT_STAT_META,
} from './utils/heroDisplay';
import { skillStatChips, formatSkillStatsLine } from './utils/skillStats';
import {
  EXPERTISE_MAX_PER_STAT,
  EXPERTISE_STAT_ORDER,
  expertiseCostFor,
  expertiseStatMeta,
  formatExpertiseCost,
  expertiseResetCrystalCost,
} from './utils/expertiseConfig';
import { isMobileClient, userPollIntervalMs } from './utils/clientDevice';
import { sceneBackgroundStyle } from './constants/sceneBackgrounds';
import {
  RARITY_CRAFT,
  HERO_STATUS_IN_SQUAD,
  HERO_STATUS_CASTLE,
  NAV_TABS,
  CASTLE_INFO,
} from './constants/appChrome';
import { resolveBackpackItemDisplay, legacyBackpackFromItems, filterBackpackGearGrid, CHEST_META, CRAFT_MATERIALS, MATERIAL_RARITY_META, MATERIAL_CRAFT_RECIPES, BOSS_CHEST_IDS, equipImageSrc, EQUIP_SELL_GOLD } from './utils/backpackItems';
import { EquipCraftReveal } from './components/EquipCraftReveal';
import { assetUrl, toWebp, uiAsset, buildingAsset, materialAsset, amuletAsset } from './utils/imageAssets';
import { TAB_ICONS } from './constants/tabIcons';
import AdminGate from './components/AdminLogin';

// Real path, not ?admin= — a query string lands in logs, Referer and history.
// The vercel.json catch-all already rewrites /admin/* to index.html.
const ADMIN_PAGE = window.location.pathname.startsWith('/admin');

const LEGACY_SQUAD_KEY = 'eradon_squad';
function squadStorageKey(userId) {
  return userId ? `aob_squad_${userId}` : LEGACY_SQUAD_KEY;
}
function loadSquadFromStorage(userId) {
  try {
    const key = squadStorageKey(userId);
    let saved = localStorage.getItem(key);
    if (!saved && userId) {
      const legacy = localStorage.getItem(LEGACY_SQUAD_KEY);
      if (legacy) {
        localStorage.setItem(key, legacy);
        saved = legacy;
      }
    }
    const parsed = JSON.parse(saved);
    if (Array.isArray(parsed) && parsed.length === 3) return parsed;
  } catch { /* ignore */ }
  return [null, null, null];
}
function saveSquadToStorage(userId, squad) {
  try {
    localStorage.setItem(squadStorageKey(userId), JSON.stringify(squad));
  } catch { /* ignore */ }
}

import EQUIPMENT_CATALOG_LOCAL from './data/equipment.json';
import {
  HEROES_CATALOG, HERO_LOCAL, heroThumbSrc, heroCodexPortraitSrc, heroCardThumbSrc, heroArenaStanceSrc, heroMissingAssetWarning, heroCodexPortraitStyle, heroCodexFrameClass,
  catalogCodexFrameClass, normalizeHeroRarity, rarityFrameClass, CLASS_SYNERGY, resolveLordAvatar, resolveLordAvatarTemplateId, DEFAULT_LORD_AVATAR_TEMPLATE_ID, heroLordCircleSrc,
} from './data/heroesCatalog';
import NavIcon from './components/NavIcon';
import HubProfileCard from './components/HubProfileCard';
import ResourceBar from './components/ResourceBar';
import ResourceIcon from './components/ResourceIcon';
import ResourceRewardLine from './components/ResourceRewardLine';
import SkillIcon from './components/SkillIcon';
import EquipSprite from './components/EquipSprite';
const BattleScene = lazy(() => import('./components/BattleScene'));
import DisabledCtaHint, {
  pveFightDisabledReason,
  wavesDisabledReason,
  pvpFightDisabledReason,
  towerFightDisabledReason,
  altarSummonDisabledReason,
} from './components/DisabledCtaHint';
import PvpSeasonPanel from './components/PvpSeasonPanel';
import WalletConnectChip from './components/WalletConnectChip';
const LazyWeb3TokenPanel = lazy(() => import('./components/Web3TokenPanel'));
const LazySeasonPassModal = lazy(() => import('./components/SeasonPassModal'));
const LazyOnboardingGuide = lazy(() => import('./components/OnboardingGuide'));
const LazyWalletTab = lazy(() => import('./tabs/WalletTab'));
const LazyAllianceTab = lazy(() => import('./tabs/AllianceTab'));
const LazyExpertiseTab = lazy(() => import('./tabs/ExpertiseTab'));
import ProgressGoalsPanel from './components/ProgressGoalsPanel';
import TorchFlames from './components/TorchFlames';
import { HelpButton, InfoTip, useInfo } from './components/InfoTooltip';
import { useConfirm } from './components/ConfirmDialog';
import GameButton, { useBodyScrollLock } from './components/GameButton';
import BattleTeamPowerPanel from './components/BattleTeamPowerPanel';
import LazyImg from './components/LazyImg';
import { ONBOARDING_STORAGE_KEY } from './constants/onboarding';
import {
  CastleHubScreen, CastleHubTab, AltarPanel, CastleRoomShell,
  CastleUpgradesSection, CastleDisplaySection, InstituteSection,
  AmuletsSection, CastleTreasuryPanel, CastleMapBuilding, QueueTimer,
} from './tabs/CastleTab';

const LazyShopTab = lazy(() => import('./tabs/ShopTab'));
const LazyMarketTab = lazy(() => import('./tabs/MarketTab'));
const LazyRatingTab = lazy(() => import('./tabs/RatingTab'));
const LazyEventsTab = lazy(() => import('./tabs/EventsTab'));
const LazyBattleTab = lazy(() => import('./tabs/BattleTab'));
// Именованный экспорт BattleAnimationView — для боя за территорию (иначе
// ReferenceError, ErrorBoundary сбрасывал экран → «Атаковать» ничего не делал).
const LazyBattleAnimationView = lazy(() =>
  import('./tabs/BattleTab').then((m) => ({ default: m.BattleAnimationView })));
const LazyHeroesTab = lazy(() => import('./tabs/HeroesTab'));
const LazyProfileTab = lazy(() => import('./tabs/ProfileTab'));

import {
  CASTLE_ROOMS,
  RARITY_STYLES,
  CATALOG_RARITY_TO_KEY,
  RARITY_LABEL,
  CDX_STAT_MAX,
  CDX_STAT_CLR,
  CDX_STAT_ICON,
  CDX_STAT_NAME,
  SUMMON_COST,
  RES_COST_LABELS,
  SUMMON_PITY_MAX,
  EQUIP_SLOTS,
  MAP_W,
  MAP_H,
  CASTLE_BUILDINGS,
  TREE_POSITIONS,
  CASTLE_UPGRADES,
  DISPLAY_SLOTS,
  CODEX_FILTERS,
  heroMatchesCodexFilter,
  STAT_MAX,
  STAT_COLOR,
  CHEST_TAB_TYPES,
  CHEST_REWARD_META,
  PVE_FLOOR_VISIBLE,
  BOSS_FLOOR_IMAGES,
  WORLDS,
  PATH_POSITIONS,
  TOWER_VISIBLE_RANGE,
  fmt,
  layeredSceneBgImage,
  layeredSceneBgStyle,
  normalizeAppError,
  CASTLE_UPGRADE_BASE,
  CASTLE_UPGRADE_GROWTH,
  castleUpgradeCostDisplay,
  BUILDING_UPGRADE_BASE,
  BUILDING_UPGRADE_GROWTH,
  buildingUpgradeCostDisplay,
  SPENDABLE_RESOURCE_LABELS,
  findMissingSpendableResource,
  insufficientResourcesMessage,
  requiredCastleLevelForBuilding,
  requiredCastleLevelForDisplaySlot,
  rarityOf,
  fmtIncPerSec,
  buildResourceRows,
  formatEquipSpecial,
  resolveEquipmentFromUser,
  calcEquipBonus,
  calcEquipSpecials,
  bossImageForFloor,
  floorPreviewImage,
  isLockedFloor,
  squadFromBattleTeam,
  battleTeamFromSquad,
  RES_ICON_PATHS,
  RES_META,
  sortedResourceEntries,
  EQUIP_META,
  SPECIAL_LABELS,
  RARITY_STARS,
} from './app/gameUiShared';

const APP_VERSION = '1.3.7';

// Initial /api/init is retried a few times before the player sees a failure: a
// serverless cold start can take seconds and mobile links drop single requests.
const LOAD_RETRY_MAX = 3;
const LOAD_RETRY_DELAYS = [1200, 2500];

/** Short, non-identifying code the player can quote to support. */
function makeErrorId() {
  return `E-${Date.now().toString(36).slice(-5).toUpperCase()}`;
}

function TabLoadingFallback() {
  const { t } = useI18n();
  return <div className="tab-content"><p className="empty-text">{t('common.loading')}</p></div>;
}

// ============================================================
//  AGE OF BLOOD — monolithic App (merged from split modules)
// ============================================================

const IS_DEV = import.meta.env.VITE_ENABLE_DEV_TOOLS === '1'
  && typeof window !== 'undefined'
  && new URLSearchParams(window.location.search).has('dev');

// ── app/constants.js ──
const TELEGRAM_BOT_USERNAME = 'your_bot_username';


const SCENE_META = {
  home:    { variant: 'dust',  count: 12 },
  castle:  { variant: 'dust',  count: 14 },
  altar:   { variant: 'mote',  count: 18 },
  heroes:  { variant: 'dust',  count: 0 },
  battle:  { variant: 'ember', count: 16 },
  profile: { variant: 'mote',  count: 12 },
  wallet:  { variant: 'mote',  count: 12 },
  expertise: { variant: 'mote', count: 12 },
  rating:  { variant: 'mote',  count: 14 },
  events:  { variant: 'dust',  count: 4 },
  shop:    { variant: 'mote',  count: 12 },
  equipment: { variant: 'ember', count: 14 },
  forge:   { variant: 'ember', count: 14 },
  upgrades: { variant: 'dust', count: 12 },
  display: { variant: 'mote',  count: 12 },
  institute: { variant: 'mote', count: 14 },
  'battle-lobby': { variant: 'ember', count: 12 },
  map:     { variant: 'dust',  count: 12 },
  tower:   { variant: 'mote',  count: 14 },
  mines:   { variant: 'dust',  count: 12 },
  guild:   { variant: 'mote',  count: 14 },
  backpack: { variant: 'ember', count: 10 },
  chest:   { variant: 'mote',  count: 12 },
};
const CHEST_ICON_PATHS = {
  wood: uiAsset('/images/ui/chest/chest-wood.png'),
  iron: uiAsset('/images/ui/chest/chest-iron.png'),
  gold: uiAsset('/images/ui/chest/chest-gold.png'),
  woodOpen: uiAsset('/images/ui/chest/chest-wood-open.png'),
  ironOpen: uiAsset('/images/ui/chest/chest-iron-open.png'),
  goldOpen: uiAsset('/images/ui/chest/chest-gold-open.png'),
  boss_common_chest: uiAsset('/images/ui/chest/boss_common_chest.webp'),
  boss_rare_chest: uiAsset('/images/ui/chest/boss_rare_chest.webp'),
  boss_epic_chest: uiAsset('/images/ui/chest/boss_epic_chest.webp'),
};

const LORD_EMBLEM = TAB_ICONS.castle;

// ============================================================
//  ИНТЕРАКТИВНАЯ КАРТА ЗАМКА
// ============================================================
  // ширина виртуальной карты
  // высота виртуальной карты

// Здания на карте: позиции, размеры, действия

// Деревья (декорация по периметру)

// Слоты витрины: тип → какой стат героя усиливает буст

const STAT_GROWTH    = { str:2.7, int:3.6, sta:2.43, agi:1.5, acc:1.8 };





// Позиции ступенек на пути (снизу вверх, зигзагом, как в референсе)
 // сколько этажей показываем за раз в ленте

// ECON_SCALE=10 — мягкие валюты масштабированы; держим в синхроне с backend/economy.js.
const ECON_SCALE_UI = 10;
const TERRITORY_TYPES_UI = [
  { id: 'gold', name: 'Золотые прииски', short: 'Прииск', facilityIcon: 'pickaxe', color: '#e8b94d', rate: 180 * ECON_SCALE_UI, guardBaseHp: 1600 },
  { id: 'wood', name: 'Лесопилки', short: 'Лес', color: '#4a8c4a', rate: 140 * ECON_SCALE_UI, guardBaseHp: 1400 },
  { id: 'stone', name: 'Каменоломни', short: 'Камень', color: '#9aa3ad', rate: 110 * ECON_SCALE_UI, guardBaseHp: 1300 },
  { id: 'iron', name: 'Железные рудники', short: 'Руда', facilityIcon: 'gears', color: '#7a8a9a', rate: 124 * ECON_SCALE_UI, guardBaseHp: 1420 },
];
const TERRITORY_MAX_SLOTS_UI = 6;
const TERRITORY_CAP_HOURS_UI = 8;
const TERRITORY_MANUAL_BONUS_UI = 1.15;
const TERRITORY_EXPAND_BASE_UI = 10000 * ECON_SCALE_UI;
const TERRITORY_EXPAND_GROWTH_UI = 2.5;

const TERRITORY_GUARDS = [
  'territory.guard1', 'territory.guard2', 'territory.guard3', 'territory.guard4', 'territory.guard5', 'territory.guard6',
];

function territoryExpandCostDisplay(currentSlots) {
  return Math.round(TERRITORY_EXPAND_BASE_UI * Math.pow(TERRITORY_EXPAND_GROWTH_UI, currentSlots - 2) / 1000) * 1000;
}

function territoryGuardHp(type, slotIndex, lordLevel = 1) {
  const guardTier = slotIndex + 1;
  const lordScale = 1 + (lordLevel || 1) * 0.02;
  return Math.round((type.guardBaseHp + guardTier * 500) * lordScale);
}

function territoryPendingAmount(slot, rate, bonusMult = 1) {
  if (!slot?.claimed || !slot.claimedAt) return 0;
  const hours = Math.min(TERRITORY_CAP_HOURS_UI, (Date.now() - slot.claimedAt) / 3600000);
  return Math.floor(hours * rate * bonusMult * TERRITORY_MANUAL_BONUS_UI);
}

function territoryFillPct(slot) {
  if (!slot?.claimed || !slot.claimedAt) return 0;
  const hours = Math.min(TERRITORY_CAP_HOURS_UI, (Date.now() - slot.claimedAt) / 3600000);
  return Math.round((hours / TERRITORY_CAP_HOURS_UI) * 100);
}

function territoryBonusMultClient(user) {
  if (!user) return 1;
  const buildings = user.buildings || {};
  const resources = user.resources || {};
  const woodCap = 8000 + (buildings.kuznitsa?.level || 1) * 15000;
  const stoneCap = 6000 + (buildings.sokrovischnitsa?.level || 1) * 12000;
  const woodPct = woodCap > 0 ? (resources.wood || 0) / woodCap : 1;
  const stonePct = stoneCap > 0 ? (resources.stone || 0) / stoneCap : 1;
  const collectMult = (woodPct + stonePct) / 2 < 0.5 ? 1.1 : 1;
  const excavationTier = user.research?.excavation || 0;
  return collectMult * (1 + excavationTier * 0.07);
}
const LOADING_PHRASES = [
  'Пробуждаем древних героев…',
  'Куём мечи в горниле войны…',
  'Собираем армии Эрадона…',
  'Открываем врата Алтаря…',
  'Считаем золото в сокровищнице…',
  'Вызываем духов павших воинов…',
  'Точим клинки перед битвой…',
  'Читаем пророчество о Лорде…',
];

const LORE_LINES = [
  'Эрадон пал во тьму.',
  'Тысячи воинов погибли.',
  'Но пророчество говорит об одном Лорде…',
  'Том, кто объединит героев.',
  'Том, кто вернёт Свет.',
  'Это — ты.',
  '⚔️ Собирай героев и веди их в бой.',
  '🏰 Отстраивай Замок и открывай новые силы.',
  '🗺️ Захватывай территории и покоряй Башню.',
  'Твой путь начинается здесь.',
];

// Значения совпадают с бэкендом DAILY_REWARDS (daily-quests.js, S=20): золото/дерево/камень масштабированы ×20, кристаллы — как есть.
const DAILY_REWARDS_UI = [
  { day: 1, iconType: 'gold', reward: { gold: 2000 } },
  { day: 2, iconType: 'wood', reward: { gold: 3000, wood: 2000 } },
  { day: 3, iconType: 'crystals', reward: { gold: 4000, stone: 2000, crystals: 1 } },
  { day: 4, iconType: 'stone', reward: { gold: 5000, wood: 3000, stone: 2000 } },
  { day: 5, iconType: 'crystals', reward: { gold: 6000, crystals: 2 } },
  { day: 6, iconType: 'crystals', reward: { gold: 8000, wood: 4000, stone: 3000, crystals: 2 } },
  { day: 7, crown: true, reward: { gold: 12000, wood: 6000, stone: 5000, crystals: 6 } },
];

const EXPEDITION_DURATION_MS = 4 * 60 * 60 * 1000; // 4 часа


// ── Профиль ──────────────────────────────────────────────────










function canShowDailyLogin(user) {
  if (!user || user.dailyClaimedToday) return false;
  if ((user.loginStreak || 0) < 1) return false;
  return true;
}


// ── components/shared/Embers.jsx ──
function Embers({ variant = 'dust', count = 14 }) {
  const particles = useMemo(() => Array.from({ length: count }, (_, i) => ({
    id: i,
    left: Math.random() * 100,
    delay: Math.random() * 8,
    duration: 6 + Math.random() * 7,
    size: 2 + Math.random() * 3,
    drift: Math.round(Math.random() * 50 - 25),
  })), [count]);

  return (
    <div className={`embers embers-${variant}`} aria-hidden="true">
      {particles.map(p => (
        <span
          key={p.id}
          className="ember-particle"
          style={{
            left: `${p.left}%`,
            width: `${p.size}px`,
            height: `${p.size}px`,
            animationDelay: `${p.delay}s`,
            animationDuration: `${p.duration}s`,
            '--drift': `${p.drift}px`,
          }}
        />
      ))}
    </div>
  );
}


// ── components/shared/StarRow.jsx ──
function StarRow({ stars, maxStars }) {
  const progress = Math.max(0, (stars || 1) - 1); // 1★ = 0 заполнений (базовый ранг)
  const goldFilled = Math.min(progress, 5);
  const blueFilled = Math.min(Math.max(0, progress - 5), 5);
  const hasBlueTier = (maxStars || 5) > 5;
  return (
    <div className="star-row-wrap">
      <div className="star-row">
        {[1, 2, 3, 4, 5].map((i) => {
          if (i <= goldFilled) {
            return <span key={i} className="star star-filled">★</span>;
          }
          return <span key={i} className="star star-empty">★</span>;
        })}
      </div>
      {hasBlueTier && (
        <div className="star-row star-row-blue">
          {[1, 2, 3, 4, 5].map((i) => (
            <span key={i} className={`star star-blue ${i <= blueFilled ? 'star-filled' : 'star-empty'}`}>★</span>
          ))}
        </div>
      )}
    </div>
  );
}


// ── components/shared/ResourceFloatLayer.jsx ──
function ResourceFloatLayer({ floats }) {
  if (!floats.length) return null;
  return (
    <div className="resource-float-layer" aria-hidden>
      {floats.map((f) => (
        <span
          key={f.id}
          className="resource-float"
          style={{ left: `${f.x}%`, top: `${f.y}%`, '--float-color': RES_META[f.key]?.color || '#6fcf97' }}
        >
          +{fmt(Math.floor(f.amount))}
        </span>
      ))}
    </div>
  );
}


// ── components/shared/TabTransition.jsx ──
function TabTransition({ tabKey, children }) {
  return (
    <div key={tabKey} className="tab-transition">
      {children}
    </div>
  );
}


// ── components/shared/TabBackBar.jsx ──
function TabBackBar({ onBack, label }) {
  const { t } = useI18n();
  const text = label ?? t('common.backHome');
  return (
    <div className="tab-back-bar">
      <GameButton type="button" className="tab-back-btn" onClick={onBack}>
        <span className="tab-back-btn__chevron" aria-hidden>‹</span>
        <span className="tab-back-btn__text">{text}</span>
      </GameButton>
    </div>
  );
}


// ── components/shared/TabTitleRow.jsx ──
function TabTitleRow({ icon, titleImg, title, helpId, helpTitle, children }) {
  return (
    <div className="tab-title-row">
      <h2 className="tab-title" style={{ margin: 0 }}>
        {titleImg ? (
          <span className="tab-title__icon-wrap">
            <NavIcon src={titleImg} alt="" className="tab-title__icon" />
          </span>
        ) : icon ? (
          <span className="tab-title__emoji">{icon}</span>
        ) : null}
        <span className="tab-title__text">{title}</span>
      </h2>
      {helpId ? (
        <HelpButton helpId={helpId} title={helpTitle || title}>{children}</HelpButton>
      ) : null}
    </div>
  );
}


// ── components/shared/SoonModal.jsx ──
function SoonModal({ title, onClose }) {
  const { t } = useI18n();
  useBodyScrollLock(true);
  return (
    <div className="sheet-overlay" onClick={onClose}>
      <div className="sheet sheet--soon" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <h3 className="soon-modal-title">{title}</h3>
        <p className="soon-modal-text">{t('soon.text')}</p>
        <GameButton type="button" className="btn btn-gold" onClick={onClose}>{t('common.gotIt')}</GameButton>
      </div>
    </div>
  );
}


// ── components/shared/ModalSheet.jsx ──
function ModalSheet({ title, icon, onClose, children }) {
  const { t } = useI18n();
  useBodyScrollLock(true);
  return (
    <div className="sheet-overlay" onClick={onClose}>
      <div className="sheet" onClick={e => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="sheet-header">
          {icon && <span className="sheet-icon">{icon}</span>}
          <h3>{title}</h3>
        </div>
        {children}
        <GameButton type="button" className="btn btn-ghost" onClick={onClose}>{t('common.close')}</GameButton>
      </div>
    </div>
  );
}


// ── components/shared/MailModal.jsx ──
const MAIL_REWARD_LABELS = {
  gold: 'Золото', wood: 'Дерево', stone: 'Камень', iron: 'Железо',
  crystals: 'Алмазы', summonCards: 'Карты призыва', heroDust: 'Пыль героев',
};

// A round hero-bust avatar rendered from another player's lord templateId.
function PlayerAvatar({ templateId, className = '' }) {
  const tid = resolveLordAvatarTemplateId({ lordAvatarTemplateId: templateId });
  return (
    <span className={`mm-avatar ${className}`}>
      <img key={tid} src={heroLordCircleSrc(tid)} alt="" loading="lazy" decoding="async" />
    </span>
  );
}

const MAIL_TABS = [
  { key: 'news', icon: '📰' },
  { key: 'world', icon: '🌍' },
  { key: 'dm', icon: '✉️' },
  { key: 'friends', icon: '🤝' },
  { key: 'search', icon: '🔍' },
];

function MailModal({ userId, onClose, onUserUpdate }) {
  const { t } = useI18n();
  useBodyScrollLock(true);
  const [tab, setTab] = useState('news');
  const [dmTarget, setDmTarget] = useState(null);

  const openDm = useCallback((player) => {
    setDmTarget(player);
    setTab('dm');
  }, []);

  return (
    <div className="sheet-overlay sheet-overlay--full" onClick={onClose}>
      <div className="sheet sheet--mail sheet--social" onClick={(e) => e.stopPropagation()}>
        <div className="mm-head">
          <h3 className="mm-title">📬 {t('hub.mail')}</h3>
          <button type="button" className="mm-close" onClick={onClose} aria-label={t('common.close')}>✕</button>
        </div>
        <div className="mm-body">
          {tab === 'news' && <MailNewsPanel userId={userId} onUserUpdate={onUserUpdate} />}
          {tab === 'world' && <WorldChatPanel userId={userId} />}
          {tab === 'dm' && <DmPanel userId={userId} initialOther={dmTarget} onCloseThread={() => setDmTarget(null)} />}
          {tab === 'friends' && <FriendsPanel userId={userId} onOpenDm={openDm} />}
          {tab === 'search' && <PlayerSearchPanel userId={userId} onOpenDm={openDm} />}
        </div>
        <div className="mm-tabs mm-tabs--bottom">
          {MAIL_TABS.map((tb) => (
            <button
              key={tb.key}
              type="button"
              className={`mm-tab ${tab === tb.key ? 'mm-tab--active' : ''}`}
              onClick={() => setTab(tb.key)}
            >
              <span className="mm-tab__icon">{tb.icon}</span>
              <span className="mm-tab__label">{t(`social.tabs.${tb.key}`)}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// ── News (the original in-game mailbox: system/gift/compensation letters) ──
function MailNewsPanel({ userId, onUserUpdate }) {
  const { t } = useI18n();
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [claimingId, setClaimingId] = useState(null);

  const syncMailData = useCallback((data) => {
    setMessages(data.messages || []);
    if (data.user) onUserUpdate?.(data.user);
    else if (data.summary) onUserUpdate?.((prev) => prev ? { ...prev, mail: data.summary } : prev);
  }, [onUserUpdate]);

  useEffect(() => {
    let active = true;
    api(`/api/mail/${userId}`)
      .then((data) => { if (active) syncMailData(data); })
      .catch((e) => { if (active) setError(e.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [userId, syncMailData]);

  async function markRead(mail) {
    if (mail.readAt) return;
    try {
      const data = await api('/api/mail/read', { userId, mailId: mail.id });
      syncMailData(data);
    } catch (e) { setError(e.message); }
  }

  async function claim(mail) {
    if (claimingId) return;
    setClaimingId(mail.id); setError('');
    try {
      const data = await api('/api/mail/claim', { userId, mailId: mail.id });
      syncMailData(data);
    } catch (e) { setError(e.message); }
    finally { setClaimingId(null); }
  }

  return (
    <>
      {error && <p className="mail-error">{error}</p>}
      <div className="mail-list">
        {loading && <p className="mail-empty">{t('mail.loading')}</p>}
        {!loading && !messages.length && <p className="mail-empty">{t('mail.empty')}</p>}
        {messages.map((m) => (
          <div key={m.id} className={`mail-item mail-item--${m.type || 'system'} ${m.readAt ? '' : 'mail-item--unread'}`}>
            <div className="mail-item-head">
              <p className="mail-item-title">{m.title}</p>
              {!m.readAt && <span className="mail-unread-dot" title={t('mail.unread')} />}
            </div>
            <p className="mail-item-text">{m.body}</p>
            {m.hasReward && (
              <div className="mail-rewards">
                {Object.entries(m.rewards || {}).map(([key, amount]) => (
                  <span key={key}><ResourceIcon type={key} size="xs" /> {t(`resources.${key}`)}: +{fmt(amount)}</span>
                ))}
              </div>
            )}
            <div className="mail-item-footer">
              <span className="mail-item-time">
                {new Date(m.createdAt).toLocaleDateString('ru-RU')} · {t('mail.until')} {new Date(m.expiresAt).toLocaleDateString('ru-RU')}
              </span>
              <div className="mail-item-actions">
                {!m.readAt && <button type="button" className="mail-read-btn" onClick={() => markRead(m)}>{t('mail.markRead')}</button>}
                {m.hasReward && (
                  <button type="button" className="mail-claim-btn" disabled={!!m.claimedAt || claimingId === m.id} onClick={() => claim(m)}>
                    {m.claimedAt ? t('common.claimed') : claimingId === m.id ? t('mail.claiming') : t('common.claim')}
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

// ── Live message list shared by world chat + DMs ──
function ChatStream({ messages, userId, empty }) {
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

function ChatComposer({ onSend, disabled, placeholder }) {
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

// ── World chat — a shared room for every player ──
function WorldChatPanel({ userId }) {
  const { t } = useI18n();
  const [messages, setMessages] = useState([]);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const data = await api('/api/world-chat');
      setMessages(data.messages || []);
    } catch (e) { setError(e.message); }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 10000);
    return () => clearInterval(id);
  }, [load]);

  async function send(text) {
    setError('');
    try {
      const data = await api('/api/world-chat/send', { userId, text });
      setMessages(data.messages || []);
      return true;
    } catch (e) { setError(e.message); return false; }
  }

  return (
    <div className="mm-chat">
      {error && <p className="mail-error">{error}</p>}
      <ChatStream messages={messages} userId={userId} empty={t('social.world.empty')} />
      <ChatComposer onSend={send} placeholder={t('social.world.placeholder')} />
    </div>
  );
}

// ── Direct messages: conversation list ⇄ one open thread ──
function DmPanel({ userId, initialOther, onCloseThread }) {
  const { t } = useI18n();
  const [threads, setThreads] = useState([]);
  const [open, setOpen] = useState(initialOther || null);
  const [messages, setMessages] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const loadThreads = useCallback(async () => {
    try {
      const data = await api(`/api/dm/${userId}`);
      setThreads(data.threads || []);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }, [userId]);

  const loadThread = useCallback(async (otherId) => {
    try {
      const data = await api(`/api/dm/thread/${userId}/${otherId}`);
      setMessages(data.messages || []);
    } catch (e) { setError(e.message); }
  }, [userId]);

  useEffect(() => { if (!open) loadThreads(); }, [open, loadThreads]);

  useEffect(() => {
    if (!open) return undefined;
    loadThread(open.otherId || open.id);
    const id = setInterval(() => loadThread(open.otherId || open.id), 8000);
    return () => clearInterval(id);
  }, [open, loadThread]);

  async function send(text) {
    if (!open) return false;
    setError('');
    try {
      const data = await api('/api/dm/send', { userId, targetId: open.otherId || open.id, text });
      setMessages(data.messages || []);
      return true;
    } catch (e) { setError(e.message); return false; }
  }

  function back() {
    setOpen(null);
    onCloseThread?.();
    loadThreads();
  }

  if (open) {
    const name = open.name || open.firstName || 'Лорд';
    return (
      <div className="mm-chat">
        <div className="mm-thread-head">
          <button type="button" className="mm-back" onClick={back}>‹ {t('common.back')}</button>
          <PlayerAvatar templateId={open.avatar ?? open.lordAvatarTemplateId} className="mm-avatar--sm" />
          <span className="mm-thread-name">{name}</span>
        </div>
        {error && <p className="mail-error">{error}</p>}
        <ChatStream messages={messages} userId={userId} empty={t('social.dm.emptyThread')} />
        <ChatComposer onSend={send} placeholder={t('social.dm.placeholder')} />
      </div>
    );
  }

  return (
    <div className="mm-list">
      {error && <p className="mail-error">{error}</p>}
      {loading && <p className="mm-empty">{t('mail.loading')}</p>}
      {!loading && !threads.length && <p className="mm-empty">{t('social.dm.empty')}</p>}
      {threads.map((th) => (
        <button key={th.otherId} type="button" className="mm-thread-row" onClick={() => setOpen(th)}>
          <PlayerAvatar templateId={th.avatar} />
          <span className="mm-thread-row__main">
            <span className="mm-thread-row__name">{th.name}</span>
            <span className="mm-thread-row__last">{th.lastFromSelf ? t('social.dm.youPrefix') : ''}{th.lastText}</span>
          </span>
          {th.unread > 0 && <span className="mm-badge">{Math.min(99, th.unread)}</span>}
        </button>
      ))}
    </div>
  );
}

// ── Friends: incoming requests, friend list, sent requests ──
function FriendsPanel({ userId, onOpenDm }) {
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

// ── Player search: find by name/id, add friend or message ──
function PlayerSearchPanel({ userId, onOpenDm }) {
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



// ── components/shared/LordStrip.jsx ──
function LordStrip({ lord, lordNick, xpPercent, onAvatarClick, compact = false, avatarSrc }) {
  const { t } = useI18n();
  const src = avatarSrc || heroCodexPortraitSrc(DEFAULT_LORD_AVATAR_TEMPLATE_ID);
  return (
    <div className={`lord-strip ${compact ? 'lord-strip--compact' : ''}`}>
      <button type="button" className="lord-strip__avatar" onClick={onAvatarClick} aria-label={t('hub.lordProfile')}>
        <span className="lord-strip__avatar-ring" />
        {src ? (
          <img className="lord-strip__avatar-img" src={src} alt="" onError={(e) => { e.target.style.display = 'none'; e.target.nextSibling && (e.target.nextSibling.style.display = 'flex'); }} />
        ) : null}
        <span className="lord-strip__avatar-icon" style={{ display: src ? 'none' : 'flex' }}>👑</span>
        <span className="lord-strip__avatar-lvl">{lord.level}</span>
      </button>
      <div className="lord-strip__info">
        <span className="lord-strip__name">{lordNick || t('hub.lordDefault')}</span>
        <span className="lord-strip__level">
          {t('hub.lordLevel', { n: lord.level })}
          <InfoTip helpId="account.xp" title={t('hub.lordXpTitle')} />
        </span>
        <div className="lord-strip__xp-track">
          <div className="lord-strip__xp-fill" style={{ width: `${xpPercent}%` }} />
        </div>
        {!compact && (
          <span className="lord-strip__xp-text">{t('hub.lordXp', { xp: lord.xp, max: lord.xpToNext })}</span>
        )}
      </div>
    </div>
  );
}


// ── components/shared/BottomNav.jsx ──
function BottomNav({ active, onChange, onSoon, lordLevel = 1, hidden = false }) {
  const { t } = useI18n();
  return (
    <nav className={`bottom-nav ${hidden ? 'bottom-nav--hidden' : ''}`} aria-label="Main menu">
      {NAV_TABS.map((tab) => {
        const locked = (tab.unlockLordLevel || 1) > lordLevel;
        return (
        <GameButton
          key={tab.key}
          type="button"
          className={`nav-btn ${active === tab.key ? 'nav-btn-active' : ''} ${locked ? 'nav-btn--locked' : ''}`}
          data-testid={`nav-${tab.key}`}
          onClick={() => {
            if (locked) onSoon(t('hub.navLocked', { tab: t(`nav.${tab.key}`), level: tab.unlockLordLevel }));
            else onChange(tab.key);
          }}
          aria-current={active === tab.key ? 'page' : undefined}
        >
          <span className="nav-btn__icon-wrap">
            <NavIcon src={tab.img} alt="" />
          </span>
          <span className="nav-label">{locked ? `🔒 ${t(`nav.${tab.key}`)}` : t(`nav.${tab.key}`)}</span>
        </GameButton>
        );
      })}
    </nav>
  );
}


// ── components/shared/TopPanel.jsx ──
function TopPanel({
  resources,
  income,
  lord,
  lordNick,
  expedition,
  onClaimExpedition,
  expeditionTimeLeft,
  lordAvatarSrc,
  onProfile,
}) {
  const { t } = useI18n();
  const xpPercent = Math.min(100, Math.round((lord.xp / lord.xpToNext) * 100));
  return (
    <div className="top-panel">
      <div className="top-panel__main-row">
        <div className="top-panel__profile-col">
          <LordStrip
            lord={lord}
            lordNick={lordNick}
            xpPercent={xpPercent}
            onAvatarClick={onProfile}
            compact
            avatarSrc={lordAvatarSrc}
          />
        </div>

        <div className="top-panel__resources">
          <ResourceBar resources={resources} income={income} variant="hub" />
        </div>
      </div>

      {expedition.active && (
        <div className={`expedition-strip ${expedition.ready ? 'expedition-ready' : ''}`}>
          <span>{t('hub.expeditionStrip')}</span>
          {expedition.ready ? (
            <button className="btn-tiny expedition-claim-btn" onClick={onClaimExpedition}>
              <img src="/images/ui/hub/hub-claim-rewards.webp" alt="" />
              {t('hub.claimReward')}
            </button>
          ) : (
            <span className="expedition-timer">{expeditionTimeLeft}</span>
          )}
        </div>
      )}
    </div>
  );
}


// ── components/shared/HeroCard.jsx ──
function HeroCard({ hero, onClick, selected, compact, codex, picker, disabled }) {
  const { t } = useI18n();
  const local = HERO_LOCAL[hero.templateId] || {};
  const portrait = heroCodexPortraitSrc(hero);
  const rarity = rarityFrameClass(local.rarity || (hero.maxStars > 5 ? 'epic' : 'common'));
  const maxHp = heroMaxHpDisplay(hero);

  return (
    <div
      className={[
        'hero-card',
        `hero-card-${rarity}`,
        compact ? 'hero-card--compact' : '',
        picker ? 'hero-card--picker' : '',
        codex ? 'hero-card--codex' : '',
        selected ? 'hero-card-selected' : '',
        disabled ? 'hero-card--disabled' : '',
      ].filter(Boolean).join(' ')}
      onClick={() => !disabled && onClick && onClick(hero)}
    >
      <div className="hero-card-img">
        {portrait ? (
          <img src={portrait} alt={hero.name} />
        ) : (
          <img src="/images/heroes/placeholder.png" alt={hero.name} />
        )}
        {local.element && (
          <span className="hero-card-element" title={local.elementLabel}>{local.element}</span>
        )}
        <span className="hero-level-badge">{t('common.lvlShort', { n: hero.level })}</span>
        {!picker && !codex && (
          <span className="hero-hp-badge" title={t('heroCard.hp')}>❤️ {formatHeroHp(maxHp)}</span>
        )}
      </div>

      <div className="hero-card-name">{hero.name}</div>

      {!picker && <StarRow stars={hero.stars} maxStars={hero.maxStars} />}
    </div>
  );
}



// ── modals/IntroScreen.jsx ──
function IntroScreen({ onEnter }) {
  const { t } = useI18n();
  const loreLines = useMemo(() => Array.from({ length: 10 }, (_, i) => t(`intro.lore${i + 1}`)), [t]);
  const loadingPhrases = useMemo(() => Array.from({ length: 8 }, (_, i) => t(`loading.phrase${i + 1}`)), [t]);
  const [phase, setPhase]       = useState('lore');    // lore | form | loading | done
  const [loreIdx, setLoreIdx]   = useState(0);
  const [nick, setNick]         = useState('');
  const [nickErr, setNickErr]   = useState('');
  const [gender, setGender]     = useState('male');
  const [loadMsg, setLoadMsg]   = useState(loadingPhrases[0]);
  const [loadPct, setLoadPct]   = useState(0);
  const [msgIdx, setMsgIdx]     = useState(0);

  // Лоровые фразы — листаются автоматически
  useEffect(() => {
    if (phase !== 'lore') return;
    if (loreIdx >= loreLines.length) { setPhase('form'); return; }
    const timer = setTimeout(() => setLoreIdx(i => i + 1), loreIdx === 0 ? 600 : 1200);
    return () => clearTimeout(timer);
  }, [loreIdx, phase, loreLines.length]);

  // Прогресс-бар и сообщения при загрузке
  useEffect(() => {
    if (phase !== 'loading') return;
    const msgTimer = setInterval(() => {
      setMsgIdx(i => {
        const next = (i + 1) % loadingPhrases.length;
        setLoadMsg(loadingPhrases[next]);
        return next;
      });
    }, 700);
    const pctTimer = setInterval(() => {
      setLoadPct(p => {
        if (p >= 100) { clearInterval(pctTimer); return 100; }
        return p + Math.random() * 18;
      });
    }, 400);
    return () => { clearInterval(msgTimer); clearInterval(pctTimer); };
  }, [phase]);

  // Когда бар дошёл до 100 — вызываем onEnter
  useEffect(() => {
    if (loadPct >= 100 && phase === 'loading') {
      const doneTimer = setTimeout(() => { setPhase('done'); onEnter(nick.trim(), gender); }, 400);
      return () => clearTimeout(doneTimer);
    }
  }, [loadPct, phase, nick, onEnter]);

  function handleSubmit() {
    const n = nick.trim();
    if (!n) { setNickErr(t('intro.errEmpty')); return; }
    if (n.length < 2) { setNickErr(t('intro.errShort')); return; }
    if (n.length > 18) { setNickErr(t('intro.errLong')); return; }
    setNickErr('');
    if (navigator.vibrate) navigator.vibrate([60, 30, 60]);
    setPhase('loading');
    setLoadPct(0);
  }

  return (
    <div className="intro-screen">
      {/* Фоновая фотография (положи файл в public/images/ui/loading-background.jpg) */}
      <img
        className="intro-bg-photo"
        src="/images/ui/loading-background.webp"
        alt=""
        onError={e => { e.target.style.display = 'none'; }}
      />

      {/* Фоновые частицы */}
      <div className="intro-embers">
        {Array.from({ length: 20 }, (_, i) => (
          <span key={i} className="intro-ember"
            style={{ left:`${Math.random()*100}%`, animationDelay:`${i*0.4}s`, animationDuration:`${5+Math.random()*5}s` }} />
        ))}
      </div>

      {/* Логотип */}
      <div className={`intro-logo ${phase !== 'lore' ? 'intro-logo-small' : ''}`}>
        <h1 className="intro-game-title">Age of<br/>Blood</h1>
        <p className="intro-game-sub">⚔ Battle for Eradon ⚔</p>
      </div>

      {/* Лоровые фразы */}
      {phase === 'lore' && (
        <div className="intro-lore">
          {loreLines.slice(0, loreIdx).map((line, i) => (
            <p key={i} className={`intro-lore-line ${i === loreIdx - 1 ? 'intro-lore-new' : 'intro-lore-old'}`}>
              {line}
            </p>
          ))}
          <button className="intro-skip-btn" onClick={() => { setLoreIdx(loreLines.length); }}>
            {t('intro.skip')}
          </button>
        </div>
      )}

      {/* Форма ввода ника */}
      {phase === 'form' && (
        <div className="intro-form">
          <div className="intro-scroll-wrap">
            <div className="intro-scroll">
              <p className="intro-scroll-title">{t('intro.scrollTitle')}</p>
              <p className="intro-scroll-desc">
                {t('intro.scrollDesc1')}<br/>
                {t('intro.scrollDesc2')}
              </p>

              <div className="intro-input-wrap">
                <span className="intro-input-crown">👑</span>
                <input
                  className={`intro-input ${nickErr ? 'intro-input-error' : ''}`}
                  type="text"
                  placeholder={t('intro.namePlaceholder')}
                  maxLength={18}
                  value={nick}
                  onChange={e => { setNick(e.target.value); setNickErr(''); }}
                  onKeyDown={e => e.key === 'Enter' && handleSubmit()}
                  autoFocus
                />
              </div>
              {nickErr && <p className="intro-nick-err">{nickErr}</p>}
              <p className="intro-input-hint">{nick.length}/18</p>

              <div className="intro-gender-row">
                <button type="button"
                  className={`intro-gender-btn ${gender==='male'?'intro-gender-active':''}`}
                  onClick={() => setGender('male')}>{t('intro.genderMale')}</button>
                <button type="button"
                  className={`intro-gender-btn ${gender==='female'?'intro-gender-active':''}`}
                  onClick={() => setGender('female')}>{t('intro.genderFemale')}</button>
              </div>

              <button className="intro-enter-btn" onClick={handleSubmit}>
                <span>{t('intro.enter')}</span>
                <span className="intro-enter-arrow">⚔</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Загрузка */}
      {phase === 'loading' && (
        <div className="intro-loading">
          <div className="intro-loading-sword">⚔️</div>
          <p className="intro-loading-msg">{loadMsg}</p>
          <div className="intro-bar-wrap">
            <div className="intro-bar-fill" style={{ width: `${Math.min(100, loadPct)}%` }} />
          </div>
          <p className="intro-loading-pct">{Math.min(100, Math.floor(loadPct))}%</p>
          <p className="intro-loading-lord">{t('intro.loadingLord', { nick })}</p>
        </div>
      )}
    </div>
  );
}


// ── modals/DailyLoginModal.jsx ──
function DailyLoginModal({ streak, onClaim, onClose, claiming = false }) {
  const { t } = useI18n();
  useBodyScrollLock(true);
  const canClaim = streak >= 1;
  return (
    <div className="sheet-overlay daily-login-overlay" onClick={onClose}>
      <div className="sheet daily-modal" onClick={e => e.stopPropagation()}>
        <div className="sheet-handle" />
        <h3 className="daily-title daily-title--with-tip">
          <span>{t('daily.title')}</span>
        </h3>
        <p className="sheet-desc" style={{textAlign:'center'}}>
          {canClaim ? t('daily.descCan') : t('daily.descCant')}
        </p>
        <div className="daily-grid">
          {DAILY_REWARDS_UI.map(d => {
            const isToday = d.day === streak;
            const past    = d.day < streak;
            return (
              <div key={d.day} className={`daily-cell ${past?'daily-cell-past':''} ${isToday?'daily-cell-today':''}`}>
                <span className="daily-cell-icon">
                  {d.crown ? '👑' : <ResourceIcon type={d.iconType} size="lg" />}
                </span>
                <span className="daily-cell-day">{t('daily.day', { n: d.day })}</span>
                <span className="daily-cell-reward">
                  <ResourceRewardLine reward={d.reward} fmt={fmt} iconSize="xs" />
                </span>
                {past && <span className="daily-cell-check">✓</span>}
              </div>
            );
          })}
        </div>
        {canClaim ? (
          <GameButton
            type="button"
            className="btn btn-gold"
            loading={claiming}
            debounceMs={800}
            onClick={onClaim}
          >
            {t('daily.claimDay', { streak })}
          </GameButton>
        ) : (
          <GameButton type="button" className="btn btn-gold" onClick={onClose}>{t('daily.ok')}</GameButton>
        )}
      </div>
    </div>
  );
}


// ── modals/OfflineIncomeModal.jsx ──
function OfflineIncomeModal({ offline, onClose }) {
  const { t } = useI18n();
  useBodyScrollLock(true);
  const hrs = Math.floor(offline.awaySeconds / 3600);
  const mins = Math.floor((offline.awaySeconds % 3600) / 60);
  const timeLabel = hrs > 0 ? t('offline.timeHM', { h: hrs, m: mins }) : t('offline.timeM', { m: mins });

  return (
    <div className="sheet-overlay" onClick={onClose}>
      <div className="sheet" onClick={e => e.stopPropagation()}>
        <div className="sheet-handle" />
        <h3 className="daily-title">{t('offline.title')}</h3>
        <p className="sheet-desc" style={{textAlign:'center'}}>{t('offline.desc', { time: timeLabel })}</p>
        <div className="offline-rewards">
          {sortedResourceEntries(offline).map(([type, amount]) => (
            <div key={type} className="offline-reward-row">
              <ResourceIcon type={type} size="md" />
              <b>+{fmt(amount)}</b>
            </div>
          ))}
        </div>
        <GameButton type="button" className="btn btn-gold" onClick={onClose}>{t('common.claim')}</GameButton>
      </div>
    </div>
  );
}


// ── modals/WelcomeTicketsModal.jsx ──
function WelcomeTicketsModal({ pulls, onDone }) {
  const { t } = useI18n();
  const [opened, setOpened] = useState([false, false, false]);
  const [leaderUid, setLeaderUid] = useState(null);
  const allOpened = opened.every(Boolean);

  function openTicket(i) {
    if (opened[i]) return;
    setOpened(prev => { const next = [...prev]; next[i] = true; return next; });
    if (navigator.vibrate) navigator.vibrate(40);
  }

  return (
    <div className="help-modal-overlay">
      <div className="welcome-tickets-sheet">
        <h2 className="welcome-tickets-title">🎁 {t('welcome.title')}</h2>
        <p className="sheet-desc">{t('welcome.hint')}</p>

        <div className="welcome-tickets-row">
          {pulls.map((hero, i) => {
            const rarity = rarityOf(hero);
            const portrait = heroCodexPortraitSrc(hero);
            return (
              <button
                key={i}
                className={`welcome-ticket ${opened[i] ? 'welcome-ticket-opened' : ''} ${leaderUid === hero.uid ? 'welcome-ticket-selected' : ''}`}
                style={{ '--rarity-color': rarity.color, '--rarity-glow': rarity.glow }}
                onClick={() => (opened[i] ? setLeaderUid(hero.uid) : openTicket(i))}
              >
                {!opened[i] ? (
                  <>
                    <span className="welcome-ticket-icon">⚜️</span>
                    <span className="welcome-ticket-label">{t('welcome.open')}</span>
                  </>
                ) : (
                  <>
                    <div className="welcome-ticket-portrait">
                      <img src={portrait} alt={hero.name} onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }} />
                    </div>
                    <p className="welcome-ticket-name">{hero.name}</p>
                  </>
                )}
              </button>
            );
          })}
        </div>

        {allOpened && (
          <>
            <p className="sheet-desc">{t('welcome.choose')}</p>
            <button
              className="btn btn-gold"
              style={{marginTop:16}}
              disabled={!leaderUid}
              onClick={() => onDone(leaderUid)}
            >
              {t('onboarding.startAction')} ⚔️
            </button>
          </>
        )}
      </div>
    </div>
  );
}


// ── modals/ChestRewardModal.jsx ──
function BossChestOpenModal({ result, onClose }) {
  const { t } = useI18n();
  const drops = result?.drops || [];
  return (
    <div className="sheet-overlay sheet-overlay--chest sheet-overlay--boss-chest" onClick={onClose}>
      <div className="sheet chest-reward-sheet boss-chest-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="chest-reward-burst boss-chest-burst" aria-hidden>
          <span className="boss-chest-burst__glow" />
          <span className="boss-chest-burst__flash" />
          <span className="boss-chest-burst__icon">🎁</span>
        </div>
        <h3 className="chest-reward-title">{t('chest.opened')}</h3>
        <p className="boss-chest-subtitle">{result?.chestName}</p>
        <div className="boss-chest-drops">
          {drops.map((d, i) => {
            const meta = CRAFT_MATERIALS[d.materialId] || { name: d.materialId, icon: '🧪', rarity: 'common' };
            const rarityMeta = MATERIAL_RARITY_META[meta.rarity] || MATERIAL_RARITY_META.common;
            return (
              <div
                key={`${d.materialId}-${i}`}
                className={`boss-chest-drop-card boss-chest-drop-card--${meta.rarity}`}
                style={{ '--drop-rarity-color': rarityMeta.color, '--drop-rarity-glow': rarityMeta.glow, '--reveal-delay': `${i * 0.1}s` }}
              >
                <span className="boss-chest-drop-card__icon">
                  <img
                    src={materialAsset(d.materialId)}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    onError={(e) => { e.currentTarget.style.display = 'none'; const fb = e.currentTarget.nextElementSibling; if (fb) fb.style.display = ''; }}
                  />
                  <span className="boss-chest-drop-card__emoji" style={{ display: 'none' }}>{meta.icon}</span>
                </span>
                <div className="boss-chest-drop-card__info">
                  <span className="boss-chest-drop-card__name">{meta.nameKey ? t(meta.nameKey) : meta.name}</span>
                  <span className="boss-chest-drop-card__rarity">{rarityMeta.labelKey ? t(rarityMeta.labelKey) : rarityMeta.label}</span>
                </div>
                <b className="boss-chest-drop-card__count">+{d.count}</b>
              </div>
            );
          })}
        </div>
        <button type="button" className="btn btn-gold" style={{ width: '100%', marginTop: 12 }} onClick={onClose}>
          {t('common.claim')}
        </button>
      </div>
    </div>
  );
}

function ChestRewardModal({ result, onClose, chestImg }) {
  const { t } = useI18n();
  const rewards = CHEST_REWARD_META.filter((m) => (result.rewards[m.key] || 0) > 0);
  return (
    <div className="sheet-overlay sheet-overlay--chest" onClick={onClose}>
      <div className="sheet chest-reward-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="chest-reward-burst" aria-hidden>
          {chestImg ? (
            <img src={chestImg} alt="" className="chest-reward-burst__img" />
          ) : (
            '🎁'
          )}
        </div>
        <h3 className="chest-reward-title">
          {result.chestName}{result.opened > 1 ? ` ×${result.opened}` : ''}
        </h3>
        <div className="chest-reward-list">
          {rewards.map((m, i) => (
            <div key={m.key} className="chest-reward-row" style={{ '--reveal-delay': `${i * 0.12}s` }}>
              <span className="chest-reward-row__icon">
                <ResourceIcon type={m.key} size="md" />
              </span>
              <span className="chest-reward-row__label">{t(`resources.${m.key}`)}</span>
              <b className="chest-reward-row__val">+{fmt(result.rewards[m.key])}</b>
            </div>
          ))}
        </div>
        <button type="button" className="btn btn-gold" style={{ width: '100%', marginTop: 12 }} onClick={onClose}>
          {t('common.claim')}
        </button>
      </div>
    </div>
  );
}




// ── tabs/battle/index.jsx ──
// ── tabs/heroes/index.jsx ──


// ── tabs/misc.jsx ──

// ── Кузница / крафт ──────────────────────────────────────────
const MATERIAL_RARITY_ORDER = ['common', 'rare', 'epic'];

function formatDustReward(reward) {
  if (!reward || typeof reward !== 'object') return '';
  const parts = [];
  if (reward.gold) parts.push(`${fmt(reward.gold)}🪙`);
  if (reward.crystals) parts.push(`${reward.crystals}💎`);
  if (reward.summonCards) parts.push(`${reward.summonCards}🃏`);
  return parts.join(' · ') || 'награда';
}

function MaterialInventoryGrid({ materials, materialsCatalog, rarityColors }) {
  const { t } = useI18n();
  const groups = MATERIAL_RARITY_ORDER.map((rarity) => {
    const items = Object.entries(materialsCatalog)
      .filter(([, meta]) => (meta.rarity || 'common') === rarity)
      .map(([id, meta]) => ({ id, ...meta, count: materials?.[id] || 0 }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ru'));
    return { rarity, items };
  }).filter((g) => g.items.length > 0);

  const totalOwned = Object.values(materials || {}).reduce((s, n) => s + (n || 0), 0);

  return (
    <div className="material-inventory">
      <div className="material-inventory__header">
        <h4 className="section-title">{t('material.warehouse')}</h4>
        <span className="material-inventory__total">{t('material.total', { n: totalOwned })}</span>
      </div>
      {groups.map(({ rarity, items }) => {
        const rarityMeta = MATERIAL_RARITY_META[rarity] || MATERIAL_RARITY_META.common;
        const rarityColor = rarityColors?.[rarity] || rarityMeta.color;
        return (
          <div key={rarity} className="material-inventory__group">
            <p className="material-inventory__group-title" style={{ color: rarityColor }}>{rarityMeta.labelKey ? t(rarityMeta.labelKey) : rarityMeta.label}</p>
            <div className="material-inventory__grid">
              {items.map((mat) => (
                <div
                  key={mat.id}
                  className={`material-inventory__cell ${mat.count > 0 ? '' : 'material-inventory__cell--empty'}`}
                  style={{ '--mat-rarity-color': rarityColor }}
                  title={(mat.descriptionKey ? t(mat.descriptionKey) : mat.description) || (mat.nameKey ? t(mat.nameKey) : mat.name)}
                >
                  <span className="material-inventory__icon">
                    <img src={materialAsset(mat.id)} alt="" className="material-inventory__img" />
                  </span>
                  <span className="material-inventory__name">{mat.nameKey ? t(mat.nameKey) : mat.name}</span>
                  <span className="material-inventory__count">×{mat.count}</span>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function MaterialEconomyExtras({ userId, resources, materials, craftConfig, heroDust, onUserUpdate, onMsg }) {
  const { t } = useI18n();
  const converters = craftConfig?.converters || {};
  const sellPrices = craftConfig?.sellPrices || {};
  const sellRatio = craftConfig?.sellRatio ?? 0.4;
  const reforgeCost = craftConfig?.reforgeCost ?? 5;
  const epicReforgeCost = craftConfig?.epicReforgeCost ?? 8;
  const dustCost = craftConfig?.dustExchangeCost ?? 1800;
  const dustReward = craftConfig?.dustExchangeReward || { gold: 3500, crystals: 25, summonCards: 1 };
  const materialsCatalog = craftConfig?.materials || CRAFT_MATERIALS;
  const [busy, setBusy] = useState(false);
  const [rareSource, setRareSource] = useState('silver_shard');
  const [epicTarget, setEpicTarget] = useState('boss_heart');

  const matName = (id) => materialsCatalog[id]?.name || id;

  const converterLabel = (resType) => {
    const c = converters[resType];
    if (!c) return null;
    const net = Math.max(1, Math.round(c.materialGain * (1 - (c.feePct || 0))));
    return (
      <span className="material-economy-btn__label">
        {fmt(c.resourceCost)} <ResourceIcon type={resType} size="xs" /> → {net} {matName(c.materialId)}
      </span>
    );
  };

  async function run(action, body) {
    if (busy) return;
    setBusy(true);
    try {
      const data = await api(action, { userId, ...body });
      onUserUpdate(data.user);
      if (data.gold != null) onMsg?.(`+${data.gold} 🪙`);
      else if (data.gained != null) onMsg?.(`+${data.gained} ${matName(data.materialId)}`);
      else if (data.reward) onMsg?.(t('material.received', { reward: formatDustReward(data.reward) }));
      else onMsg?.(t('common.done'));
    } catch (e) {
      onMsg?.(normalizeAppError(e, t));
    }
    setBusy(false);
  }

  const sellableMats = Object.entries(materials || {})
    .filter(([id, n]) => n > 0 && sellPrices[id])
    .sort((a, b) => b[1] - a[1]);

  return (
    <div className="material-economy-extras">
      <h4 className="section-title">{t('material.convertTitle')}</h4>
      <p className="material-economy-extras__hint">{t('material.convertHint')}</p>
      <div className="material-economy-extras__row">
        <button type="button" className="btn-tiny material-economy-btn" disabled={busy || (resources?.wood || 0) < (converters.wood?.resourceCost || 90)}
          onClick={() => run('/api/craft/convert-resource', { resourceType: 'wood', batches: 1 })}>
          {converterLabel('wood') || t('material.convWood')}
        </button>
        <button type="button" className="btn-tiny material-economy-btn" disabled={busy || (resources?.stone || 0) < (converters.stone?.resourceCost || 70)}
          onClick={() => run('/api/craft/convert-resource', { resourceType: 'stone', batches: 1 })}>
          {converterLabel('stone') || t('material.convStone')}
        </button>
        <button type="button" className="btn-tiny material-economy-btn" disabled={busy || (resources?.iron || 0) < (converters.iron?.resourceCost || 50)}
          onClick={() => run('/api/craft/convert-resource', { resourceType: 'iron', batches: 1 })}>
          {converterLabel('iron') || t('material.convIron')}
        </button>
        <button type="button" className="btn-tiny material-economy-btn" disabled={busy || (resources?.gold || 0) < (converters.gold?.resourceCost || 800)}
          onClick={() => run('/api/craft/convert-resource', { resourceType: 'gold', batches: 1 })}>
          {converterLabel('gold') || t('material.convGold')}
        </button>
      </div>
      <p className="material-economy-extras__hint" style={{ marginTop: 6 }}>{t('material.leatherHint')}</p>

      <h4 className="section-title" style={{ marginTop: 14 }}>{t('material.reforgeTitle')}</h4>
      <div className="material-economy-extras__row">
        <button type="button" className="btn-tiny material-economy-btn" disabled={busy || (materials?.iron_ore || 0) < reforgeCost}
          onClick={() => run('/api/craft/reforge', { materialId: 'iron_ore', times: 1 })}>
          {t('material.reforgeCommon', { n: reforgeCost })}
        </button>
        <button type="button" className="btn-tiny material-economy-btn" disabled={busy || (heroDust || 0) < dustCost}
          onClick={() => run('/api/dust/exchange', {})}>
          {t('material.dustExchange', { n: dustCost, reward: formatDustReward(dustReward) })}
        </button>
      </div>
      <div className="material-economy-extras__row" style={{ marginTop: 8 }}>
        <select value={rareSource} onChange={(e) => setRareSource(e.target.value)} disabled={busy} aria-label={t('material.rareSelectAria')}>
          {['silver_shard', 'blood_crystal', 'rune_shard', 'magic_essence'].map((id) => (
            <option key={id} value={id}>{matName(id)} ×{materials?.[id] || 0}</option>
          ))}
        </select>
        <span>→</span>
        <select value={epicTarget} onChange={(e) => setEpicTarget(e.target.value)} disabled={busy} aria-label={t('material.epicSelectAria')}>
          {['boss_heart', 'ancient_seal', 'dragon_shard', 'dark_relic'].map((id) => (
            <option key={id} value={id}>{matName(id)}</option>
          ))}
        </select>
        <button type="button" className="btn-tiny material-economy-btn"
          disabled={busy || (materials?.[rareSource] || 0) < epicReforgeCost}
          onClick={() => run('/api/craft/reforge-epic', { materialId: rareSource, targetMaterialId: epicTarget, times: 1 })}>
          {t('material.reforgeEpic', { n: epicReforgeCost })}
        </button>
      </div>

      {sellableMats.length > 0 && (
        <>
          <h4 className="section-title" style={{ marginTop: 14 }}>{t('material.sellTitle')}</h4>
          <div className="material-economy-extras__sell">
            {sellableMats.map(([id, n]) => {
              const amount = Math.min(n, 5);
              const gold = Math.round((sellPrices[id] || 10) * amount * sellRatio);
              return (
                <button key={id} type="button" className="btn-tiny material-economy-btn" disabled={busy}
                  onClick={() => run('/api/craft/sell-material', { materialId: id, amount })}>
                  {materialsCatalog[id]?.icon || '🧪'} {matName(id)} ×{amount} (~{gold}🪙)
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

function MaterialCraftSection({ materials, onCraft, craftMsg, craftConfig, userId, resources, heroDust, onUserUpdate, craftBuffs }) {
  const recipes = craftConfig?.recipes?.length ? craftConfig.recipes : MATERIAL_CRAFT_RECIPES;
  const materialsCatalog = craftConfig?.materials || CRAFT_MATERIALS;
  const rarityColors = craftConfig?.rarityColors || Object.fromEntries(
    Object.entries(MATERIAL_RARITY_META).map(([k, v]) => [k, v.color]),
  );
  const [localMsg, setLocalMsg] = useState('');
  const { t } = useI18n();

  function canAfford(cost) {
    return !Object.entries(cost).some(([k, v]) => (materials?.[k] || 0) < v);
  }

  const displayMsg = craftMsg || localMsg;

  return (
    <div className="material-craft-section">
      {craftBuffs?.length > 0 && (
        <div className="craft-buffs-banner">
          <p className="craft-buffs-banner__title">{t('buffs.active')}</p>
          {craftBuffs.map((b) => (
            <p key={b.id} className="craft-buffs-banner__item">
              {b.icon || '✨'} {b.name} — {t('buffs.battlesLeft', { n: b.battlesLeft })} · {b.description}
            </p>
          ))}
        </div>
      )}
      <MaterialInventoryGrid
        materials={materials}
        materialsCatalog={materialsCatalog}
        rarityColors={rarityColors}
      />
      <MaterialEconomyExtras
        userId={userId}
        resources={resources}
        materials={materials}
        craftConfig={craftConfig}
        heroDust={heroDust}
        onUserUpdate={onUserUpdate}
        onMsg={setLocalMsg}
      />
      {displayMsg && <p className="forge-msg">{displayMsg}</p>}
      <h4 className="section-title" style={{ marginTop: 14 }}>{t('material.recipes')}</h4>
      <div className="material-craft-list">
        {recipes.map((recipe) => {
          const rarityMeta = MATERIAL_RARITY_META[recipe.rarity] || MATERIAL_RARITY_META.common;
          const rarityColor = rarityColors[recipe.rarity] || rarityMeta.color;
          const affordable = canAfford(recipe.cost);
          return (
            <div
              key={recipe.id}
              className={`material-craft-card material-craft-card--${recipe.rarity}`}
              style={{ '--craft-rarity-color': rarityColor }}
            >
              <div className="material-craft-card__icon">{recipe.icon}</div>
              <div className="material-craft-card__body">
                <p className="material-craft-card__name">{recipe.nameKey ? t(recipe.nameKey) : recipe.name}</p>
                <p className="material-craft-card__rarity" style={{ color: rarityColor }}>{rarityMeta.labelKey ? t(rarityMeta.labelKey) : rarityMeta.label}</p>
                {recipe.effectDesc ? (
                  <p className="material-craft-card__effect">⚔️ {recipe.effectDesc}</p>
                ) : (recipe.descriptionKey || recipe.description) ? (
                  <p className="material-craft-card__desc">{recipe.descriptionKey ? t(recipe.descriptionKey) : recipe.description}</p>
                ) : null}
                <div className="material-craft-card__cost">
                  {Object.entries(recipe.cost).map(([matId, need]) => {
                    const meta = materialsCatalog[matId] || { icon: '🧪', name: matId, image: null };
                    const have = materials?.[matId] || 0;
                    return (
                      <span key={matId} className={`material-craft-cost${have >= need ? ' material-craft-cost--ok' : ' material-craft-cost--low'}`} title={meta.nameKey ? t(meta.nameKey) : meta.name}>
                        <img
                          className="material-craft-cost__icon"
                          src={materialAsset(matId)}
                          alt=""
                          onError={(e) => { e.target.style.display = 'none'; e.target.nextSibling && (e.target.nextSibling.style.display = 'inline'); }}
                        />
                        <span className="material-craft-cost__emoji" style={{ display: 'none' }}>{meta.icon}</span>
                        {' '}{have}/{need}
                      </span>
                    );
                  })}
                </div>
              </div>
              <button
                type="button"
                className={`btn-tiny material-craft-card__btn ${affordable ? '' : 'forge-btn-locked'}`}
                onClick={() => affordable && onCraft(recipe)}
              >
                {affordable ? t('material.craft') : t('material.noMaterials')}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ForgeTab({ resources, recipes, onCraft, onMaterialCraft, materials, craftConfig, kuznitsaLevel, userId, onUserUpdate, lordLevel, heroDust, craftBuffs, embedded = false }) {
  const { t } = useI18n();
  const [filterSlot, setFilterSlot] = useState('all');
  const [craftMsg,   setCraftMsg]   = useState('');
  const [craftBusy, setCraftBusy] = useState(false);
  const [subTab, setSubTab]         = useState('gear');
  const slots = ['all', ...EQUIP_SLOTS];

  const discount = Math.min(0.6, (kuznitsaLevel || 1) * 0.04);
  const recipesList = recipes?.length ? recipes : EQUIPMENT_CATALOG_LOCAL;
  const recipesFiltered = filterSlot === 'all' ? recipesList : recipesList.filter(r => r.slot === filterSlot);

  function discountedCost(cost) {
    const out = {};
    Object.entries(cost).forEach(([k, v]) => { out[k] = Math.round(v * (1 - discount)); });
    return out;
  }

  function canAfford(cost) {
    return !findMissingSpendableResource(resources, discountedCost(cost));
  }

  async function handleCraft(recipe) {
    if (craftBusy) return;
    if (!canAfford(recipe.cost)) {
      setCraftMsg(insufficientResourcesMessage(resources, discountedCost(recipe.cost), t));
      setTimeout(() => setCraftMsg(''), 2500);
      return;
    }
    setCraftBusy(true);
    try {
      await onCraft(recipe);
    } catch (e) {
      setCraftMsg(e.message || t('forge.craftError'));
      setTimeout(() => setCraftMsg(''), 2500);
    } finally {
      setCraftBusy(false);
    }
  }

  async function handleMaterialCraft(recipe) {
    try {
      await onMaterialCraft(recipe);
      setCraftMsg(t('forge.crafted', { name: recipe.nameKey ? t(recipe.nameKey) : recipe.name }));
    } catch (e) {
      setCraftMsg(e.message || t('forge.craftError'));
    }
    setTimeout(()=>setCraftMsg(''),2500);
  }

  const body = (
    <>
      {!embedded && (
        <TabTitleRow titleImg={TAB_ICONS.forge} title={t('forge.title')} helpId="tabs.forge" />
      )}

      <div className="castle-inner-tabs" style={{ marginBottom: 12 }}>
        <button type="button" className={`cit-btn ${subTab === 'gear' ? 'cit-active' : ''}`} onClick={() => setSubTab('gear')}>{t('forge.tabGear')}</button>
        <button type="button" className={`cit-btn ${subTab === 'materials' ? 'cit-active' : ''}`} onClick={() => setSubTab('materials')}>{t('forge.tabMaterials')}</button>
        <button type="button" className={`cit-btn ${subTab === 'amulets' ? 'cit-active' : ''}`} onClick={() => setSubTab('amulets')}>{t('forge.tabAmulets')}</button>
      </div>

      {subTab === 'amulets' ? (
        <AmuletsSection userId={userId} resources={resources} onUserUpdate={onUserUpdate} lordLevel={lordLevel} />
      ) : subTab === 'materials' ? (
        <MaterialCraftSection
          materials={materials}
          onCraft={handleMaterialCraft}
          craftMsg={craftMsg}
          craftConfig={craftConfig}
          userId={userId}
          resources={resources}
          heroDust={heroDust}
          onUserUpdate={onUserUpdate}
          craftBuffs={craftBuffs}
        />
      ) : (
      <>
      {discount > 0 && (
        <div className="forge-discount-banner">
          {t('forge.discount', { level: kuznitsaLevel, pct: Math.round(discount * 100) })}
        </div>
      )}

      <div className="forge-filter">
        {slots.map(s => (
          <button key={s} type="button" className={`cdx-filter-btn forge-filter-btn ${filterSlot === s ? 'cdx-filter-active' : ''}`}
            onClick={() => setFilterSlot(s)}>
            {s === 'all' ? t('common.all') : (
              <>
                <span className="forge-filter-btn__icon">{EQUIP_META[s].icon}</span>
                <span>{t(`equip.${s}`)}</span>
              </>
            )}
          </button>
        ))}
      </div>

      {craftMsg && <p className="forge-msg">{craftMsg}</p>}

      <div className={`forge-list ${embedded ? 'forge-list--room' : ''}`}>
        {!recipesFiltered.length && (
          <p className="forge-msg">{t('forge.loadingCatalog')}</p>
        )}
        {recipesFiltered.map(recipe => {
          const affordable = canAfford(recipe.cost);
          const imgSrc = equipImageSrc(recipe);

          const cost = discountedCost(recipe.cost || {});
          const statText = recipe.bonusText || recipe.affinityLabel || '';
          return (
            <div key={recipe.id} className={`forge-card forge-card-minimal forge-card-${recipe.rarity}`}>
              <div className="forge-card-thumb">
                <EquipSprite
                  src={imgSrc}
                  className="forge-card-img"
                  onError={(e) => { e.target.style.display = 'none'; e.target.nextSibling && (e.target.nextSibling.style.display = 'flex'); }}
                />
                <span className="forge-card-icon-fallback">{EQUIP_META[recipe.slot].icon}</span>
                {recipe.grade && <span className="forge-card-grade">{recipe.grade}</span>}
              </div>
              <p className="forge-card-name">{recipe.name}</p>
              {statText && <p className="forge-card-stat">{statText}</p>}
              <div className="forge-card-cost" aria-label={t('forge.costAria')}>
                {Object.entries(cost).map(([res, amount]) => {
                  const have = resources?.[res] || 0;
                  return (
                    <span key={res} className={`forge-card-cost__item${have < amount ? ' forge-card-cost__item--low' : ''}`}>
                      <ResourceIcon type={res} size="xs" /> {fmt(amount)}
                    </span>
                  );
                })}
              </div>
              <button
                type="button"
                className={`forge-card-craft-btn ${affordable && !craftBusy ? '' : 'forge-btn-locked'}`}
                disabled={craftBusy || !affordable}
                onClick={() => handleCraft(recipe)}
              >
                {affordable ? t('forge.craft') : t('forge.notEnoughRes')}
              </button>
            </div>
          );
        })}
      </div>
      </>
      )}
    </>
  );

  if (embedded) return body;
  return <div className="tab-content">{body}</div>;
}
function BackpackTab({ backpackGrid, backpackSlots, backpackUsed, backpackItems, materials, heroDust = 0, bloodRubies = 0, craftConfig, resources, equipmentCatalog, equipmentRolls, equipped, onExpand, onUseCrafted, onEquip, onSell, craftBuffs, userId, onUserUpdate, onError }) {
  const { t } = useI18n();
  const [bpTab, setBpTab] = useState('items');
  const [selected, setSelected] = useState(null);
  const [actionBusy, setActionBusy] = useState(false);

  useEffect(() => {
    setSelected(null);
  }, [bpTab]);

  const allSlots = filterBackpackGearGrid(backpackGrid);
  const itemSlots = Array.from({ length: backpackSlots }, (_, i) => allSlots[i] || null);

  // Точная формула бэкенда backpackExpandCost: roundNice(500 * 2^N, 50), N = (slots-40)/10.
  const expandPurchases = Math.max(0, Math.round((backpackSlots - 40) / 10));
  const expandCost = Math.round(500 * Math.pow(2, expandPurchases) / 50) * 50;
  const used = backpackUsed ?? allSlots.filter(Boolean).length;

  const displayCtx = { heroesCatalog: HEROES_CATALOG, heroLocal: HERO_LOCAL, equipmentCatalog, equipmentRolls, craftConfig };
  const selectedDisplay = selected && selected.type !== 'card' && selected.type !== 'summon'
    ? resolveBackpackItemDisplay(selected, displayCtx)
    : null;

  async function handleEquipFromBackpack() {
    const recipe = selectedDisplay?.recipe || (selectedDisplay?.id ? { id: selectedDisplay.id, name: selectedDisplay.name, slot: selectedDisplay.subtitle } : null);
    if (!recipe?.id || actionBusy) return;
    setActionBusy(true);
    try {
      await onEquip?.(recipe);
      setSelected(null);
    } catch (e) {
      onError?.(e);
    } finally {
      setActionBusy(false);
    }
  }

  async function handleSellFromBackpack() {
    const recipe = selectedDisplay?.recipe || (selectedDisplay?.id ? { id: selectedDisplay.id } : null);
    if (!recipe?.id || actionBusy) return;
    setActionBusy(true);
    try {
      await onSell?.(recipe);
      setSelected(null);
    } catch (e) {
      onError?.(e);
    } finally {
      setActionBusy(false);
    }
  }

  const materialsCatalog = craftConfig?.materials || CRAFT_MATERIALS;

  const allMaterialEntries = Object.entries(materialsCatalog)
    .map(([id, meta]) => ({ id, ...meta, count: materials?.[id] || 0 }))
    .sort((a, b) => (a.rarity || '').localeCompare(b.rarity || '') || a.name.localeCompare(b.name));

  async function handleUseCraftedFromBackpack() {
    if (!selected?.id || selected.type !== 'crafted' || actionBusy || !onUseCrafted) return;
    setActionBusy(true);
    try {
      await onUseCrafted(selected.id);
      setSelected(null);
    } catch (e) {
      onError?.(e);
    } finally {
      setActionBusy(false);
    }
  }

  return (
    <div className="backpack-tab">
      {craftBuffs?.length > 0 && (
        <div className="craft-buffs-banner craft-buffs-banner--backpack">
          <p className="craft-buffs-banner__title">{t('buffs.active')}</p>
          {craftBuffs.map((b) => (
            <p key={b.id} className="craft-buffs-banner__item">{b.icon || '✨'} {b.name} — {t('buffs.battlesLeft', { n: b.battlesLeft })}</p>
          ))}
        </div>
      )}
      <div className="backpack-tab__vault">
        <header className="backpack-tab__header">
          <div className="backpack-tab__title-row">
            <h1 className="backpack-tab__title">🎒 {t('nav.backpack')}</h1>
            <span className="backpack-tab__capacity">{used} / {backpackSlots}</span>
          </div>
          <div className="backpack-tab__capacity-bar" aria-hidden>
            <span style={{ width: `${Math.min(100, Math.round((used / Math.max(1, backpackSlots)) * 100))}%` }} />
          </div>
          <button
            type="button"
            className="btn-tiny backpack-tab__expand"
            disabled={(resources.crystals || 0) < expandCost}
            onClick={onExpand}
          >
            {t('backpack.expand', { n: expandCost })}
          </button>
        </header>

        <div className="backpack-inner-tabs" role="tablist" aria-label={t('backpack.tabsAria')}>
          <button type="button" role="tab" aria-selected={bpTab === 'items'} className={`backpack-tab-btn ${bpTab === 'items' ? 'backpack-tab-btn--active' : ''}`} onClick={() => setBpTab('items')}>{t('backpack.tabItems')}</button>
          <button type="button" role="tab" aria-selected={bpTab === 'materials'} className={`backpack-tab-btn ${bpTab === 'materials' ? 'backpack-tab-btn--active' : ''}`} onClick={() => setBpTab('materials')}>{t('backpack.tabMaterials')}</button>
        </div>

        <div className="backpack-tab__content">
          {bpTab === 'items' && (
            <div className="backpack-tab__grid" role="list" aria-label={t('backpack.gridAria')}>
              {Array.from({ length: backpackSlots }, (_, i) => {
                const item = itemSlots[i] || null;
                const display = item ? resolveBackpackItemDisplay(item, displayCtx) : null;
                const slotClass = [
                  'backpack-slot',
                  item ? 'backpack-slot--filled' : 'backpack-slot--empty',
                  display?.isEquipment ? `backpack-slot--equip backpack-slot--rarity-${display.rarity || 'common'}` : '',
                  item?.type === 'crafted' ? `backpack-slot--crafted backpack-slot--rarity-${display?.rarity || 'common'}` : '',
                  item?.type === 'chest' ? 'backpack-slot--chest' : '',
                  item?.type === 'material' ? 'backpack-slot--material' : '',
                ].filter(Boolean).join(' ');
                return (
                  <button
                    key={i}
                    type="button"
                    role="listitem"
                    className={slotClass}
                    style={display?.rarityColor ? { '--slot-rarity-color': display.rarityColor, '--slot-rarity-glow': display.rarityGlow } : undefined}
                    onClick={() => item && setSelected(item)}
                    aria-label={display ? `${display.nameKey ? t(display.nameKey) : display.name} ×${item.count}` : t('backpack.emptySlot', { n: i + 1 })}
                  >
                    {display ? (
                      <>
                        {display.isEquipment && (
                          <span className="backpack-slot__slot-badge" aria-hidden>{display.slotIcon}</span>
                        )}
                        <span className={`backpack-slot__icon ${display.isEquipment ? 'backpack-slot__icon--equip' : ''}`}>
                          {display.image ? (
                            <EquipSprite src={display.image} variant="backpack" className="backpack-slot__equip-img" />
                          ) : (
                            <span className="backpack-slot__emoji">{display.emoji || display.icon || '📦'}</span>
                          )}
                        </span>
                        {item.count > 1 && <span className="backpack-slot__count">×{item.count}</span>}
                      </>
                    ) : (
                      <span className="backpack-slot__empty-mark" aria-hidden />
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {bpTab === 'materials' && (
            <div className="backpack-materials-grid">
              <p className="backpack-materials-grid__title">{t('backpack.specialMaterials')}</p>
              <div className="backpack-material-card backpack-material-card--special">
                <span className="backpack-material-card__icon">
                  <img src={RES_ICON_PATHS.heroDust} alt="" />
                </span>
                <div className="backpack-material-card__info">
                  <span className="backpack-material-card__name">{t('resources.heroDust')}</span>
                  <span className="backpack-material-card__rarity">{t('backpack.dustDesc')}</span>
                </div>
                <b className="backpack-material-card__count">×{fmt(heroDust)}</b>
              </div>
              <div className="backpack-material-card backpack-material-card--ruby">
                <span className="backpack-material-card__icon">
                  <img src={RES_ICON_PATHS.bloodRubies} alt="" />
                </span>
                <div className="backpack-material-card__info">
                  <span className="backpack-material-card__name">{t('resources.bloodRubies')}</span>
                  <span className="backpack-material-card__rarity">{t('backpack.rubyDesc')}</span>
                </div>
                <b className="backpack-material-card__count">×{fmt(bloodRubies)}</b>
              </div>
              <p className="backpack-materials-grid__title backpack-materials-grid__title--craft">{t('backpack.forgeMaterials')}</p>
              {allMaterialEntries.map((m) => {
                const rarityMeta = MATERIAL_RARITY_META[m.rarity] || MATERIAL_RARITY_META.common;
                return (
                  <div
                    key={m.id}
                    className={`backpack-material-card backpack-material-card--${m.rarity} ${m.count > 0 ? '' : 'backpack-material-card--empty'}`}
                    style={{ '--mat-rarity-color': rarityMeta.color, '--mat-rarity-glow': rarityMeta.glow }}
                  >
                    <span className="backpack-material-card__icon">
                      <img src={m.image ? uiAsset(m.image) : materialAsset(m.id)} alt="" loading="lazy" decoding="async" />
                    </span>
                    <div className="backpack-material-card__info">
                      <span className="backpack-material-card__name">{m.nameKey ? t(m.nameKey) : m.name}</span>
                      <span className="backpack-material-card__rarity">{rarityMeta.labelKey ? t(rarityMeta.labelKey) : rarityMeta.label}</span>
                    </div>
                    <b className="backpack-material-card__count">×{m.count}</b>
                  </div>
                );
              })}
            </div>
          )}

        </div>

        {IS_DEV && userId && (
          <div className="dev-craft-panel">
            <p className="dev-craft-panel__title">🛠 Dev: боссы</p>
            <div className="dev-craft-panel__btns">
              {['normal', 'enhanced', 'world'].map((tier) => (
                <button key={tier} type="button" className="btn-tiny" onClick={async () => {
                  try {
                    const data = await api('/api/dev/boss-victory', { userId, tier });
                    onUserUpdate(data.user);
                  } catch (e) { onError?.(e); }
                }}>Босс {tier}</button>
              ))}
              {BOSS_CHEST_IDS.map((id) => (
                <button key={id} type="button" className="btn-tiny" onClick={async () => {
                  try {
                    const data = await api('/api/dev/boss-victory', { userId, chestId: id });
                    onUserUpdate(data.user);
                  } catch (e) { onError?.(e); }
                }}>+{CHEST_META[id]?.icon}</button>
              ))}
            </div>
          </div>
        )}
      </div>

      {selectedDisplay?.isEquipment && (
        <EquipCraftReveal
          item={{
            ...(selectedDisplay.recipe || { id: selectedDisplay.id, name: selectedDisplay.name, rarity: selectedDisplay.rarity }),
            roll: selectedDisplay.roll,
          }}
          onClose={() => setSelected(null)}
          onEquip={handleEquipFromBackpack}
          onSell={handleSellFromBackpack}
          sellGold={EQUIP_SELL_GOLD[selectedDisplay.rarity] || 400}
          equipBusy={actionBusy}
          sellBusy={actionBusy}
        />
      )}

      {selectedDisplay && !selectedDisplay.isEquipment && (
        <div className="backpack-detail" onClick={() => setSelected(null)}>
          <div
            className={`backpack-detail__panel ${selectedDisplay.isEquipment ? `backpack-detail__panel--equip backpack-detail__panel--rarity-${selectedDisplay.rarity || 'common'}` : ''}`}
            style={selectedDisplay.rarityColor ? { '--slot-rarity-color': selectedDisplay.rarityColor, '--slot-rarity-glow': selectedDisplay.rarityGlow } : undefined}
            onClick={(e) => e.stopPropagation()}
          >
            <button type="button" className="backpack-detail__close" onClick={() => setSelected(null)}>✕</button>
            <div className={`backpack-detail__icon ${selectedDisplay.isEquipment ? 'backpack-detail__icon--equip' : ''}`}>
              {selectedDisplay.isEquipment && selectedDisplay.image ? (
                <EquipSprite src={selectedDisplay.image} variant="backpack" className="backpack-detail__equip-img" />
              ) : (
                <span>{selectedDisplay.emoji || selectedDisplay.icon}</span>
              )}
              {selectedDisplay.isEquipment && (
                <span className="backpack-detail__slot-badge">{selectedDisplay.slotIcon}</span>
              )}
            </div>
            <h3 className="backpack-detail__name" style={selectedDisplay.rarityColor ? { color: selectedDisplay.rarityColor } : undefined}>
              {selectedDisplay.nameKey ? t(selectedDisplay.nameKey) : selectedDisplay.name}
            </h3>
            <p className="backpack-detail__sub">
              {selectedDisplay.isEquipment ? (
                <>
                  <span className="backpack-detail__rarity">{selectedDisplay.rarityLabelKey ? t(selectedDisplay.rarityLabelKey) : selectedDisplay.rarityLabel}</span>
                  {' · '}{selectedDisplay.subtitleKey ? t(selectedDisplay.subtitleKey) : selectedDisplay.subtitle}
                  {selectedDisplay.reqLevel ? ` · ${t('backpack.reqLevel', { n: selectedDisplay.reqLevel })}` : ''}
                  {' · ×'}{selected.count}
                </>
              ) : (
                <>{selectedDisplay.subtitleKey ? t(selectedDisplay.subtitleKey) : selectedDisplay.subtitle}{selectedDisplay.rarityLabel ? ` · ${selectedDisplay.rarityLabelKey ? t(selectedDisplay.rarityLabelKey) : selectedDisplay.rarityLabel}` : ''} · ×{selected.count}</>
              )}
            </p>
            {(selectedDisplay.descriptionKey || selectedDisplay.description) && (
              <p className="backpack-detail__hint">{selectedDisplay.descriptionKey ? t(selectedDisplay.descriptionKey) : selectedDisplay.description}</p>
            )}
            {selectedDisplay.bonusText && (
              <p className="backpack-detail__bonus">{selectedDisplay.bonusText}</p>
            )}
            {selectedDisplay.specialType ? (
              <p className="backpack-detail__special">✦ +{selectedDisplay.specialPct}% {t(`ui.special.${selectedDisplay.specialType}`)}</p>
            ) : selectedDisplay.specialText && (
              <p className="backpack-detail__special">✦ {selectedDisplay.specialText}</p>
            )}
            {selectedDisplay.isEquipment && (
              <p className="backpack-detail__hint">{t('backpack.equipInForge')}</p>
            )}
            {selected?.type === 'crafted' && (
              <>
                <p className="backpack-detail__hint">{t('backpack.consumableHint')}</p>
                <button
                  type="button"
                  className="btn-primary backpack-detail__use-btn"
                  disabled={actionBusy}
                  onClick={handleUseCraftedFromBackpack}
                >
                  {actionBusy ? '…' : t('common.apply')}
                </button>
              </>
            )}
          </div>
        </div>
      )}

    </div>
  );
}

// ============================================================
//  СУНДУК — открытие сундуков, добытых в боях
// ============================================================

function ChestVaultItem({ type, meta, count, busy, isOpening, onOpen, onOpenAll }) {
  const { t } = useI18n();
  const canOpen = count > 0 && !busy;
  return (
    <div className={`chest-vault-item chest-vault-item--${type.id} ${count > 0 ? 'chest-vault-item--ready' : 'chest-vault-item--empty'} ${isOpening ? 'chest-vault-item--opening' : ''}`}>
      <button
        type="button"
        className="chest-vault-item__hit"
        onClick={canOpen && !isOpening ? onOpen : undefined}
        disabled={!canOpen || isOpening}
        aria-label={t('chest.itemAria', { name: (meta.nameKey ? t(meta.nameKey) : meta.name) || type.id, n: count })}
      >
        <span className="chest-vault-item__glow" aria-hidden />
        <span className="chest-vault-item__coins" aria-hidden />
        <span className="chest-vault-item__sprite">
          <img src={type.img} alt="" className="chest-vault-item__img chest-vault-item__img--closed" />
          <img src={type.imgOpen || type.img} alt="" className="chest-vault-item__img chest-vault-item__img--open" />
          <span className="chest-vault-item__sparkles" aria-hidden />
        </span>
        {count > 0 && <span className="chest-vault-item__count">×{count}</span>}
      </button>
      <p className="chest-vault-item__name">
        {(meta.nameKey ? t(meta.nameKey) : meta.name) || type.id}
        <InfoTip helpId={`chest.${type.id}`} title={(meta.nameKey ? t(meta.nameKey) : meta.name) || type.id} />
      </p>
      <p className="chest-vault-item__desc">{t(`chest.desc.${type.id}`)}</p>
      {count > 1 && (
        <button
          type="button"
          className="chest-vault-item__open-all"
          disabled={busy || isOpening}
          onClick={onOpenAll}
        >
          {t('chest.openX', { n: Math.min(count, 10) })}
        </button>
      )}
    </div>
  );
}

function BossChestVaultItem({ id, meta, rarityMeta, count, busy, isOpening, onOpen }) {
  const { t } = useI18n();
  const canOpen = count > 0 && !busy;
  return (
    <div
      className={`chest-vault-item chest-vault-item--boss chest-vault-item--boss-${meta.rarity || 'common'} ${count > 0 ? 'chest-vault-item--ready' : 'chest-vault-item--empty'} ${isOpening ? 'chest-vault-item--opening' : ''}`}
      style={{ '--chest-rarity-color': rarityMeta?.color, '--chest-rarity-glow': rarityMeta?.glow }}
    >
      <button
        type="button"
        className="chest-vault-item__hit"
        onClick={canOpen && !isOpening ? onOpen : undefined}
        disabled={!canOpen || isOpening}
        aria-label={t('chest.itemAria', { name: (meta.nameKey ? t(meta.nameKey) : meta.name) || id, n: count })}
      >
        <span className="chest-vault-item__glow" aria-hidden />
        <span className="chest-vault-item__coins" aria-hidden />
        <span className="chest-vault-item__sprite">
          <img src={meta.img} alt="" className="chest-vault-item__img chest-vault-item__img--closed" />
          <img src={meta.imgOpen || meta.img} alt="" className="chest-vault-item__img chest-vault-item__img--open" />
          <span className="chest-vault-item__sparkles" aria-hidden />
        </span>
        {count > 0 && <span className="chest-vault-item__count">×{count}</span>}
      </button>
      <p className="chest-vault-item__name">{(meta.nameKey ? t(meta.nameKey) : meta.name) || id}</p>
      <p className="chest-vault-item__desc">{t(`chest.bossDesc.${id}`)}</p>
    </div>
  );
}

function ChestTab({ backpackItems, userId, onUserUpdate, onError }) {
  const { t } = useI18n();
  const [openResult, setOpenResult] = useState(null);
  const [openedChestImg, setOpenedChestImg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [openingId, setOpeningId] = useState(null);
  const [bossResult, setBossResult] = useState(null);
  const [openingBossId, setOpeningBossId] = useState(null);

  const counts = {};
  for (const t of CHEST_TAB_TYPES) counts[t.id] = backpackItems?.[`chest:${t.id}`] || 0;
  const bossCounts = {};
  for (const id of BOSS_CHEST_IDS) bossCounts[id] = backpackItems?.[`chest:${id}`] || 0;
  const totalChests = Object.values(counts).reduce((s, v) => s + v, 0)
    + Object.values(bossCounts).reduce((s, v) => s + v, 0);

  async function openChest(chestId, count, chestImg) {
    if (busy) return;
    setOpeningId(chestId);
    setBusy(true);
    await new Promise((r) => setTimeout(r, 720));
    try {
      const data = await api('/api/chest/open', { userId, chestId, count });
      onUserUpdate(data.user);
      setOpenedChestImg(chestImg || CHEST_ICON_PATHS[chestId] || null);
      setOpenResult(data);
    } catch (e) { onError(e); }
    setOpeningId(null);
    setBusy(false);
  }

  async function openBossChest(chestId) {
    if (busy || openingBossId) return;
    setOpeningBossId(chestId);
    await new Promise((r) => setTimeout(r, 680));
    try {
      const data = await api('/api/chest/open', { userId, chestId, count: 1 });
      onUserUpdate(data.user);
      setBossResult(data);
    } catch (e) { onError(e); }
    setOpeningBossId(null);
  }

  return (
    <div className="tab-content chest-tab">
      <div className="chest-vault-screen">
        <header className="chest-vault-screen__head">
          <TabTitleRow titleImg={TAB_ICONS.shop} title={t('chest.title')} helpId="tabs.chest" />
          <p className="chest-vault-screen__total">
            {totalChests > 0 ? t('chest.count', { n: totalChests }) : t('chest.emptyHint')}
          </p>
        </header>

        <div className="chest-vault-screen__stage">
          {CHEST_TAB_TYPES.map((t) => {
            const meta = CHEST_META[t.id] || {};
            const count = counts[t.id];
            return (
              <ChestVaultItem
                key={t.id}
                type={t}
                meta={meta}
                count={count}
                busy={busy}
                isOpening={openingId === t.id}
                onOpen={() => openChest(t.id, 1, t.imgOpen || t.img)}
                onOpenAll={() => openChest(t.id, Math.min(count, 10), t.imgOpen || t.img)}
              />
            );
          })}
        </div>

        <h3 className="chest-vault-screen__section-title">👑 {t('chest.bossTitle')}</h3>
        <div className="chest-vault-screen__stage chest-vault-screen__stage--boss">
          {BOSS_CHEST_IDS.map((chestId) => {
            const meta = CHEST_META[chestId] || { name: chestId, icon: '🎁' };
            const rarityMeta = MATERIAL_RARITY_META[meta.rarity] || MATERIAL_RARITY_META.common;
            return (
              <BossChestVaultItem
                key={chestId}
                id={chestId}
                meta={meta}
                rarityMeta={rarityMeta}
                count={bossCounts[chestId]}
                busy={busy}
                isOpening={openingBossId === chestId}
                onOpen={() => openBossChest(chestId)}
              />
            );
          })}
        </div>

        {totalChests === 0 && (
          <p className="chest-vault-screen__hint">
            {t('chest.hint1')}<br />
            {t('chest.hint2')}
          </p>
        )}
      </div>

      {openResult && (
        <ChestRewardModal
          result={openResult}
          chestImg={openedChestImg}
          onClose={() => { setOpenResult(null); setOpenedChestImg(null); }}
        />
      )}
      {bossResult && (
        <BossChestOpenModal
          result={bossResult}
          onClose={() => setBossResult(null)}
        />
      )}
    </div>
  );
}
function TerritoryTimer({ claimedAt, rate, bonusMult = 1 }) {
  const { t } = useI18n();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 10000);
    return () => clearInterval(t);
  }, []);
  const pending = territoryPendingAmount({ claimed: true, claimedAt }, rate, bonusMult);
  const fill = territoryFillPct({ claimed: true, claimedAt });
  const capped = fill >= 100;
  return (
    <div className="territory-timer">
      <div className="territory-timer__bar" aria-hidden>
        <span className={capped ? 'territory-timer__fill territory-timer__fill--full' : 'territory-timer__fill'} style={{ width: `${fill}%` }} />
      </div>
      <span className={`territory-timer__amt ${capped ? 'territory-timer__amt--full' : ''}`}>
        {fmt(pending)} {capped ? t('territory.full') : t('territory.accrued')}
      </span>
    </div>
  );
}

function TerritoryTab({
  territory,
  territorySlots,
  territoryStats,
  castleLevel,
  onAttack,
  onCollect,
  onCollectAll,
  onRelease,
  onExpand,
  resources,
  lordLevel,
  bonusMult = 1,
  attackBusy = false,
}) {
  const { t } = useI18n();
  const [resFilter, setResFilter] = useState('gold');
  const [selectedKey, setSelectedKey] = useState(null);
  const [collectAllBusy, setCollectAllBusy] = useState(false);
  const [, setTick] = useState(0);

  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 30000);
    return () => clearInterval(t);
  }, []);

  const allSlots = TERRITORY_TYPES_UI.flatMap((type) => {
    const slotCount = territorySlots?.[type.id] || 2;
    return Array.from({ length: slotCount }, (_, i) => {
      const key = `${type.id}_${i}`;
      const state = territory?.[key] || { claimed: false };
      return { key, type, state, guardName: t(TERRITORY_GUARDS[i % TERRITORY_GUARDS.length]), index: i };
    });
  });

  const stats = territoryStats || {};
  const autoPct = stats.autoCollectPct ?? 0;
  const manualBonusPct = stats.manualBonusPct ?? 15;
  const passivePerHour = stats.passivePerHour || {};
  const passiveTotalHour = Object.values(passivePerHour).reduce((s, v) => s + (v || 0), 0);
  const fullSlots = stats.fullSlots ?? 0;
  const nextUnlock = stats.nextAutoUnlock;

  const ownedSlots = allSlots.filter((s) => s.state.claimed);
  const grossHourly = stats.grossPerHour ?? ownedSlots.reduce((sum, s) => sum + s.type.rate, 0);
  const hourlyIncome = grossHourly;
  const pendingTotal = stats.pendingManual ?? ownedSlots.reduce(
    (sum, s) => sum + territoryPendingAmount(s.state, s.type.rate, bonusMult),
    0,
  );
  const hasCollectable = pendingTotal > 0;

  const activeType = TERRITORY_TYPES_UI.find((t) => t.id === resFilter) || TERRITORY_TYPES_UI[0];
  const slotCount = territorySlots?.[activeType.id] || 2;
  const typeSlots = Array.from({ length: slotCount }, (_, i) => {
    const key = `${activeType.id}_${i}`;
    const state = territory?.[key] || { claimed: false };
    return {
      key,
      state,
      guardName: t(TERRITORY_GUARDS[i % TERRITORY_GUARDS.length]),
      index: i,
      guardHp: territoryGuardHp(activeType, i, lordLevel),
    };
  });
  const claimedCount = typeSlots.filter((s) => s.state.claimed).length;
  const canExpand = slotCount < TERRITORY_MAX_SLOTS_UI;
  const expandCost = territoryExpandCostDisplay(slotCount);
  const selected = selectedKey ? typeSlots.find((s) => s.key === selectedKey) : null;

  async function handleCollectAll() {
    if (!hasCollectable || collectAllBusy) return;
    setCollectAllBusy(true);
    try {
      await onCollectAll?.();
    } finally {
      setCollectAllBusy(false);
    }
  }

  return (
    <div className="territory-tab">
      <div className="territory-tab__vault">
        <header className="territory-tab__header">
          <TabTitleRow titleImg={TAB_ICONS.mines} title={t('hub.mines')} helpId="tabs.territory" />
          <p className="territory-tab__desc">
            {t('territory.desc', { pct: manualBonusPct })}
          </p>
        </header>

        <div className={`territory-auto-card ${autoPct > 0 ? 'territory-auto-card--active' : 'territory-auto-card--locked'}`}>
          <div className="territory-auto-card__ring" style={{ '--auto-pct': autoPct }}>
            <span className="territory-auto-card__pct">{autoPct}%</span>
          </div>
          <div className="territory-auto-card__info">
            <h3 className="territory-auto-card__title">
              {autoPct > 0 ? (
                <span className="territory-auto-card__title-row">
                  <ResourceIcon type="gears" size="sm" /> {t('territory.autoActive')}
                </span>
              ) : (
                <span className="territory-auto-card__title-row">
                  <ResourceIcon type="locked" size="sm" /> {t('territory.autoLocked')}
                </span>
              )}
            </h3>
            {autoPct > 0 ? (
              <>
                <p className="territory-auto-card__sub">
                  {t('territory.passivePrefix')} <b>+{fmt(passiveTotalHour)}{t('common.perHourShort')}</b> {t('territory.passiveSuffix')}
                </p>
                <div className="territory-auto-card__chips">
                  {TERRITORY_TYPES_UI.map((ty) => (passivePerHour[ty.id] > 0 ? (
                    <span key={ty.id} className="territory-auto-chip" style={{ '--ter-color': ty.color }}>
                      <ResourceIcon type={ty.id} size="xs" />
                      +{fmt(passivePerHour[ty.id])}{t('common.perHourShort')}
                    </span>
                  ) : null))}
                </div>
              </>
            ) : (
              <p className="territory-auto-card__sub">
                {t('territory.autoUnlockPre')} <b>{t('territory.autoUnlockLvl')}</b> {t('territory.autoUnlockPost', { pct: nextUnlock ? `${nextUnlock.pct}%` : '22%' })}
                {castleLevel != null && <span> {t('territory.autoNow', { n: castleLevel })}</span>}
              </p>
            )}
            {autoPct > 0 && nextUnlock && (
              <p className="territory-auto-card__next">
                {t('territory.autoNext', { level: nextUnlock.castleLevel, pct: nextUnlock.pct })}
              </p>
            )}
          </div>
        </div>

        {fullSlots > 0 && (
          <div className="territory-alert territory-alert--full" role="status">
            {t('territory.fullAlert', { n: fullSlots, hours: TERRITORY_CAP_HOURS_UI, pct: manualBonusPct })}
          </div>
        )}

        <div className="territory-dashboard">
          <div className="territory-dashboard__stat">
            <span className="territory-dashboard__label">{t('territory.dashPotential')}</span>
            <b className="territory-dashboard__val">+{fmt(hourlyIncome)}</b>
          </div>
          <div className="territory-dashboard__stat">
            <span className="territory-dashboard__label">{t('territory.dashPlots')}</span>
            <b className="territory-dashboard__val">{ownedSlots.length}</b>
          </div>
          <div className="territory-dashboard__stat territory-dashboard__stat--pending">
            <span className="territory-dashboard__label">{t('territory.dashManual')}</span>
            <b className="territory-dashboard__val">{fmt(pendingTotal)}</b>
          </div>
          <button
            type="button"
            className="btn-tiny territory-dashboard__collect-all"
            disabled={!hasCollectable || collectAllBusy}
            onClick={handleCollectAll}
          >
            {collectAllBusy ? '…' : (
              <span className="territory-collect-btn">
                <ResourceIcon type="pickaxe" size="sm" /> {t('territory.collect', { pct: manualBonusPct })}
              </span>
            )}
          </button>
        </div>

        <div className="territory-res-tabs" role="tablist" aria-label={t('territory.resTypeAria')}>
          {TERRITORY_TYPES_UI.map((type) => {
            const count = territorySlots?.[type.id] || 2;
            const owned = Object.entries(territory || {}).filter(
              ([k, s]) => s?.claimed && k.startsWith(`${type.id}_`),
            ).length;
            return (
              <button
                key={type.id}
                type="button"
                role="tab"
                aria-selected={resFilter === type.id}
                className={`territory-res-tab ${resFilter === type.id ? 'territory-res-tab--active' : ''}`}
                style={{ '--ter-color': type.color }}
                onClick={() => { setResFilter(type.id); setSelectedKey(null); }}
              >
                <span className="territory-res-tab__icon">
                  <ResourceIcon type={type.id} size="sm" />
                </span>
                <span className="territory-res-tab__name">{t(`territory.types.${type.id}.short`)}</span>
                <span className="territory-res-tab__count">{owned}/{count}</span>
              </button>
            );
          })}
        </div>

        <div className="territory-zone">
          <div className="territory-zone__head">
            <h3 className="territory-zone__title" style={{ color: activeType.color }}>
              <ResourceIcon type={activeType.facilityIcon || activeType.id} size="sm" />
              {t(`territory.types.${activeType.id}.name`)}
            </h3>
            <span className="territory-zone__meta">+{activeType.rate}{t('common.perHourShort')} · {claimedCount}/{slotCount}</span>
          </div>

          <div className="territory-map-grid" role="list" aria-label={t('territory.plotsAria', { name: t(`territory.types.${activeType.id}.name`) })}>
            {typeSlots.map(({ key, state, guardName, index, guardHp }) => {
              const isSel = selectedKey === key;
              const fill = state.claimed ? territoryFillPct(state) : 0;
              const pending = state.claimed ? territoryPendingAmount(state, activeType.rate, bonusMult) : 0;
              return (
                <button
                  key={key}
                  type="button"
                  role="listitem"
                  className={[
                    'territory-node',
                    state.claimed ? 'territory-node--owned' : 'territory-node--free',
                    fill >= 100 ? 'territory-node--full' : '',
                    autoPct > 0 && state.claimed ? 'territory-node--auto' : '',
                    isSel ? 'territory-node--sel' : '',
                  ].filter(Boolean).join(' ')}
                  style={{ '--ter-color': activeType.color }}
                  onClick={() => setSelectedKey(isSel ? null : key)}
                  aria-label={state.claimed ? t('territory.nodeOwnedAria', { n: index + 1, pending }) : t('territory.nodeFreeAria', { n: index + 1, guard: guardName })}
                >
                  <span className="territory-node__pin" aria-hidden />
                  <span className="territory-node__icon">
                    {state.claimed
                      ? <ResourceIcon type={activeType.id} size="sm" />
                      : <ResourceIcon type="sword" size="sm" />}
                  </span>
                  <span className="territory-node__num">#{index + 1}</span>
                  {state.claimed && (
                    <span className="territory-node__fill" style={{ height: `${fill}%` }} aria-hidden />
                  )}
                  {state.claimed && pending > 0 && (
                    <span className="territory-node__badge">{fmt(pending)}</span>
                  )}
                </button>
              );
            })}
          </div>

          {selected && (
            <div className="territory-slot-panel" style={{ '--ter-color': activeType.color }}>
              <div className="territory-slot-panel__head">
                <h4 className="territory-slot-panel__title">
                  {t(`territory.types.${activeType.id}.short`)} #{selected.index + 1}
                </h4>
                <button type="button" className="territory-slot-panel__close" onClick={() => setSelectedKey(null)} aria-label={t('common.close')}>×</button>
              </div>
              {selected.state.claimed ? (
                <>
                  <p className="territory-slot-panel__rate">
                    {t('territory.income')} <b>+{activeType.rate}{t('common.perHourShort')}</b>
                    {autoPct > 0 && <span className="territory-slot-panel__auto"> {t('territory.autoSuffix', { pct: autoPct })}</span>}
                  </p>
                  <TerritoryTimer claimedAt={selected.state.claimedAt} rate={activeType.rate} bonusMult={bonusMult} />
                  <p className="territory-slot-panel__bonus-hint">{t('territory.manualHint', { pct: manualBonusPct })}</p>
                  <div className="territory-slot-panel__actions">
                    <button
                      type="button"
                      className="btn-tiny territory-slot-panel__collect"
                      disabled={territoryPendingAmount(selected.state, activeType.rate, bonusMult) <= 0}
                      onClick={() => onCollect(selected.key)}
                    >
                      <span className="territory-collect-btn">
                        <ResourceIcon type="pickaxe" size="xs" /> {t('territory.collectPlus', { pct: manualBonusPct })}
                      </span>
                    </button>
                    <button type="button" className="btn-tiny territory-slot-panel__release" onClick={() => { onRelease(selected.key); setSelectedKey(null); }}>
                      {t('territory.release')}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="territory-slot-panel__guard">{t('territory.guardLabel')} <b>{selected.guardName}</b></p>
                  <p className="territory-slot-panel__hp">{t('territory.guardHp', { hp: fmt(selected.guardHp) })}</p>
                  <p className="territory-slot-panel__hint">{t('territory.guardHint')}</p>
                  <button
                    type="button"
                    className="btn-tiny territory-slot-panel__attack"
                    disabled={attackBusy}
                    onClick={() => onAttack(selected.key, activeType.id, selected.index)}
                  >
                    {attackBusy ? t('territory.fighting') : t('territory.attack')}
                  </button>
                </>
              )}
            </div>
          )}

          {canExpand && (
            <button
              type="button"
              className="territory-expand-btn"
              disabled={(resources.gold || 0) < expandCost}
              onClick={() => onExpand(activeType.id)}
            >
              {t('territory.openPlot', { n: slotCount + 1 })} — <ResourceIcon type="gold" size="xs" /> {fmt(expandCost)}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ============================================================
//  АЛЬЯНС — см. tabs/AllianceTab.jsx
// ============================================================

function preloadImage(src) {
  if (!src || typeof src !== 'string') return;
  const img = new Image();
  img.decoding = 'async';
  img.src = src;
}

function extractBackgroundUrls(style) {
  const raw = style?.backgroundImage || '';
  if (!raw || typeof raw !== 'string') return [];
  const matches = raw.match(/url\(['"]?([^'")]+)['"]?\)/g) || [];
  return matches
    .map((m) => m.replace(/^url\(['"]?/, '').replace(/['"]?\)$/, ''))
    .filter(Boolean);
}

function GameApp() {
  const [user, setUser]             = useState(null);
  useEffect(() => { userRef.current = user; }, [user]);
  const [avatarRevision, setAvatarRevision] = useState(0);
  const bumpAvatarRevision = useCallback(() => setAvatarRevision((n) => n + 1), []);
  const [lordNick, setLordNick]     = useState(() => localStorage.getItem('eradon_nick') || '');
  const [introShown, setIntroShown] = useState(() => !!localStorage.getItem('eradon_nick'));
  const [activeTab, setActiveTab]   = useState('home');
  const [castleSubView, setCastleSubView] = useState(null); // null | 'altar'
  const [error, setError] = useState('');
  const [lastPulls, setLastPulls] = useState(null);
  const [battleResult, setBattleResult] = useState(null);
  const [battleMeta, setBattleMeta] = useState(null);
  const [battleChestDrop, setBattleChestDrop] = useState(null);
  const [battleBossChestDrop, setBattleBossChestDrop] = useState(null);
  const [battleReward, setBattleReward] = useState(null);
  const [battleIsNewFloor, setBattleIsNewFloor] = useState(false);
  const [pvpOutcome, setPvpOutcome] = useState(null);
  const [battleCombatReport, setBattleCombatReport] = useState(null);
  const [battleTeamSnapshot, setBattleTeamSnapshot] = useState(null);
  const [soonModal, setSoonModal] = useState(null);
  const [showMail, setShowMail] = useState(false);
  const [showSeasonPass, setShowSeasonPass] = useState(false);
  const [wavesResult,  setWavesResult]  = useState(null);
  const [opponentName, setOpponentName] = useState('');
  const [starterPulls, setStarterPulls] = useState(null);
  const [offlineIncome, setOfflineIncome] = useState(null);
  const [showDaily, setShowDaily]     = useState(false);
  const [claimingQuestId, setClaimingQuestId] = useState(null);
  const [returningClaimingId, setReturningClaimingId] = useState(null);
  const [fightBusy, setFightBusy] = useState(false);
  const [dailyClaimBusy, setDailyClaimBusy] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [onboardingStep, setOnboardingStep] = useState(0);
  const onboardingStartedRef = useRef(false);
  const [craftReveal, setCraftReveal] = useState(null);

  // ---------- Снаряжение, профиль, отряд ----------
  const [equipped,    setEquipped]    = useState({ weapon:null, armor:null, helm:null, boots:null, ring:null, amulet:null });
  const [inventory,   setInventory]   = useState([]);
  const [equipmentCatalog, setEquipmentCatalog] = useState([]);
  const [craftConfig, setCraftConfig] = useState(() => {
    try {
      const cached = sessionStorage.getItem('aob_craft_config');
      return cached ? JSON.parse(cached) : null;
    } catch { return null; }
  });
  const [activeSquad, setActiveSquadRaw] = useState(() => loadSquadFromStorage(getUserId()));
  const clientUserId = useMemo(() => getUserId(), []);
  // A session token at boot means a real login exists — the initial resolve may swap
  // the cached guest id for the session's registered account, so show "checking".
  const bootHasSession = useMemo(() => !!getSessionToken(), []);
  const [retryState, setRetryState] = useState({ busy: false, attempt: 0 });
  const [errorId, setErrorId] = useState('');
  const loadOkRef = useRef(false);
  const teamSaveBusyRef = useRef(false);
  const initInFlightRef = useRef(null);
  const userRef = useRef(null);

  const persistBattleTeam = useCallback(async (heroIds) => {
    const uid = user?.id ?? clientUserId;
    if (!uid) return false;
    teamSaveBusyRef.current = true;
    const squad = squadFromBattleTeam(heroIds);
    try {
      let data;
      try {
        data = await api('/api/hero/team/update', { userId: uid, heroIds });
      } catch (e) {
        if (e.status === 404) {
          data = await api('/api/squad/set', { userId: uid, squad });
        } else {
          throw e;
        }
      }
      if (data?.user) setUser(data.user);
      return true;
    } catch (e) {
      setError(e.message || t('errors.saveSquad'));
      return false;
    } finally {
      teamSaveBusyRef.current = false;
    }
  }, [user?.id, clientUserId]);

  const toggleHeroTeam = useCallback((heroUid) => {
    setActiveSquadRaw((prev) => {
      const current = battleTeamFromSquad(prev);
      let nextTeam;
      if (current.includes(heroUid)) {
        nextTeam = current.filter((uid) => uid !== heroUid);
      } else if (current.length >= 3) {
        setError(t('errors.squadFull'));
        return prev;
      } else {
        nextTeam = [...current, heroUid];
      }
      const squad = squadFromBattleTeam(nextTeam);
      saveSquadToStorage(user?.id ?? clientUserId, squad);
      persistBattleTeam(nextTeam).then((ok) => {
        if (!ok) {
          setActiveSquadRaw((latest) => {
            const latestTeam = battleTeamFromSquad(latest).join(',');
            const nextTeamStr = nextTeam.join(',');
            if (latestTeam !== nextTeamStr) return latest;
            return squadFromBattleTeam(current);
          });
        }
      });
      return squad;
    });
  }, [persistBattleTeam]);

  const battleTeam = useMemo(() => battleTeamFromSquad(activeSquad), [activeSquad]);
  const [mapBattleResult, setMapBattleResult] = useState(null);
  const [mapBattleMeta, setMapBattleMeta] = useState(null);
  const [mapContext,      setMapContext]       = useState(null); // { worldIdx, stageIdx }
  const [territoryBattleResult, setTerritoryBattleResult] = useState(null);
  const [territoryBattleMeta, setTerritoryBattleMeta] = useState(null);
  const [territoryAttackBusy, setTerritoryAttackBusy] = useState(false);
  const [shardResult,     setShardResult]      = useState(null);
  const [battleMode,      setBattleMode]       = useState('monsters');
  const [towerResult,     setTowerResult]      = useState(null);
  const [towerFightError, setTowerFightError]  = useState(null);
  // ---------- Витрина замка ----------
  const [displaySlots, setDisplaySlots] = useState({});
  const [expedition, setExpedition] = useState({ active: false, readyAt: null, ready: false });
  const [expeditionTimeLeft, setExpeditionTimeLeft] = useState('');
  const [localBonus, setLocalBonus] = useState(() => {
    try {
      const saved = localStorage.getItem('eradon_local_bonus');
      if (saved) return JSON.parse(saved);
    } catch { /* ignore */ }
    return { gold: 0, crystals: 0 };
  });
  const [resourceFloats, setResourceFloats] = useState([]);
  const prevResourcesRef = useRef(null);

  const userId = user?.id ?? clientUserId;
  const { t, setLocale } = useI18n();
  const confirm = useConfirm();
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    if (user?.locale) setLocale(user.locale);
  }, [user?.locale, setLocale]);
  const mapProgress = user?.mapProgress ?? { forest: 0, desert: -1, winter: -1 };
  const lord = user?.lord ?? { level: 1, xp: 0, xpToNext: 100 };
  const winsDisplay = user?.wins ?? 0;
  const lossesDisplay = user?.losses ?? 0;
  const dailyQuests = user?.dailyQuests || [];

  const reportError = useCallback((e) => setError(normalizeAppError(e, tRef.current)), []);
  // Куда вернуть по «назад» из Магазина/Рынка (их открывают из Замка) — запоминаем
  // экран-источник, чтобы «назад» вело в него, а не всегда на главную.
  const navReturnRef = useRef('home');
  const navigate = useCallback((key) => {
    trackGameEvent(userId, 'screen_open', { screen: key });
    setActiveTab((prev) => {
      if ((key === 'shop' || key === 'market') && prev !== 'shop' && prev !== 'market') {
        navReturnRef.current = prev;
      }
      return key;
    });
    setCastleSubView(null);
  }, [userId]);
  const navigateTo = useCallback((key, subView = null) => {
    trackGameEvent(userId, 'screen_open', { screen: key, subView });
    setActiveTab(key);
    setCastleSubView(subView);
  }, [userId]);
  const goToCastleUpgrade = useCallback(() => { setActiveTab('castle'); setCastleSubView(null); }, []);
  // Route a completed shop purchase to where its reward landed.
  const handleShopNavigate = useCallback((area) => {
    switch (area) {
      case 'altar': navigateTo('castle', 'altar'); break;
      case 'backpack': navigateTo('backpack'); break;
      case 'heroes': navigateTo('heroes'); break;
      case 'battlepass': setShowSeasonPass(true); break;
      case 'collection': navigateTo('profile'); break;
      default: break; // balance / unknown — stay in the shop
    }
  }, [navigateTo]);

  const finishOnboarding = useCallback((completed = true) => {
    if (completed) trackGameEvent(userId, 'onboarding_complete', { step: onboardingStep });
    localStorage.setItem(ONBOARDING_STORAGE_KEY, 'done');
    setShowOnboarding(false);
    onboardingStartedRef.current = false;
  }, [onboardingStep, userId]);

  const advanceTutorialServer = useCallback(async () => {
    try {
      const data = await api('/api/tutorial/advance', { userId });
      if (data.user) setUser(data.user);
    } catch { /* onboarding must never block gameplay */ }
  }, [userId]);

  const handleOnboardingNext = useCallback(() => {
    if (onboardingStep !== 0) return;
    navigate('battle');
    setBattleMode('monsters');
    setOnboardingStep(1);
    advanceTutorialServer();
  }, [onboardingStep, navigate, advanceTutorialServer]);

  useEffect(() => {
    const critical = [];
    const avatarTid = resolveLordAvatarTemplateId(user, user?.heroes || []);
    if (avatarTid) {
      critical.push(heroCardThumbSrc(avatarTid));
      critical.push(heroCodexPortraitSrc(avatarTid));
    }
    const teamHeroes = (user?.heroes || []).filter((h) => battleTeam.includes(h.uid)).slice(0, 3);
    for (const hero of teamHeroes) {
      critical.push(heroCardThumbSrc(hero.templateId));
      critical.push(HERO_LOCAL[hero.templateId]?.battleStance || null);
    }
    const tabStyle = sceneBackgroundStyle(activeTab);
    critical.push(...extractBackgroundUrls(tabStyle));
    critical.push(
      '/images/ui/res/res-gold.webp',
      '/images/ui/res/res-wood.webp',
      '/images/ui/res/res-stone.webp',
      '/images/ui/res/res-crystal.webp',
    );
    const unique = [...new Set(critical.filter(Boolean))];
    unique.slice(0, 16).forEach(preloadImage);
  }, [activeTab, battleTeam, user]);

  const handleOnboardingSkip = useCallback(() => {
    trackGameEvent(userId, 'onboarding_skip', { step: onboardingStep });
    api('/api/tutorial/skip', { userId }).then((data) => data.user && setUser(data.user)).catch(() => {});
    finishOnboarding(false);
  }, [finishOnboarding, onboardingStep, userId]);

  const onboardingEligible = useMemo(() => {
    if (!user) return false;
    if (localStorage.getItem(ONBOARDING_STORAGE_KEY) === 'done') return false;
    if (user.tutorialStep === -1 || user.tutorialStep >= 4) return false;
    if (user.tutorialStep > 0 && user.tutorialStep < 4) return true;
    return (user.pveTier || 0) === 0 && (user.wins || 0) === 0;
  }, [user]);

  const progressGoals = useMemo(() => {
    if (!user) return null;
    return computeProgressGoals({ user, activeSquad, t });
  }, [user, activeSquad, t]);

  const loadGameConfig = useCallback(async () => {
    try {
      // Версию для notModified берём только если реально есть закэшированный конфиг,
      // иначе на свежей сессии сервер вернёт notModified и мы останемся без craftConfig.
      let cachedVer = '';
      try {
        const haveCache = !!sessionStorage.getItem('aob_craft_config');
        cachedVer = haveCache ? (sessionStorage.getItem('aob_config_version') || '') : '';
      } catch { /* ignore */ }
      const q = cachedVer ? `?v=${encodeURIComponent(cachedVer)}` : '';
      const data = await api(`/api/game-config${q}`);
      if (data.notModified) return;
      if (data.craftConfig) {
        setCraftConfig(data.craftConfig);
        try { sessionStorage.setItem('aob_craft_config', JSON.stringify(data.craftConfig)); } catch { /* ignore */ }
      }
      if (data.equipmentCatalog?.length) setEquipmentCatalog(data.equipmentCatalog);
      if (data.version) {
        try { sessionStorage.setItem('aob_config_version', data.version); } catch { /* ignore */ }
      }
    } catch { /* ignore — local fallbacks remain */ }
  }, []);

  const loadUser = useCallback(async () => {
    // Дедуп: параллельные вызовы (эффект + авто-ретрай гостевого ключа) конфликтуют
    // на /api/init и второй возвращает 403 (гонка device/secret). Возвращаем один промис.
    if (initInFlightRef.current) return initInFlightRef.current;
    const run = (async () => {
    try {
      const data = await api('/api/init', buildInitPayload(clientUserId));
      if (data.sessionToken) setSessionToken(data.sessionToken);
      if (data.guestSecret) setGuestSecret(data.guestSecret);
      if (data.user?.id) setCanonicalUserId(data.user.id);
      setUser(data.user);
      setError('');
      loadOkRef.current = true;
      // A purchase needs an on-chain lookup. /api/init deliberately does no RPC,
      // so kick the heavy recovery off in the BACKGROUND — the game stays fully
      // usable and the reward + notification appear on their own when found.
      if (data.shopRecoveryPending && data.user?.id) {
        const recoverUserId = data.user.id;
        setTimeout(() => {
          api('/api/real-shop/reconcile', { userId: recoverUserId })
            .then((r) => { if (r?.count > 0 && r.user) setUser(r.user); })
            .catch(() => { /* background best-effort; never blocks the player */ });
        }, 1500);
      }
      const serverNick = String(data.user?.firstName || '').trim();
      const localNick = (() => {
        try { return String(localStorage.getItem('eradon_nick') || '').trim(); } catch { return ''; }
      })();
      const placeholder = !serverNick || /^(герой|лорд|hero|lord|player|игрок)$/i.test(serverNick)
        || /^Лорд\s+[A-Z0-9]{2,4}$/i.test(serverNick);
      if (serverNick && !placeholder) {
        setLordNick(serverNick);
        try { localStorage.setItem('eradon_nick', serverNick); } catch { /* ignore */ }
      } else if (localNick && data.user?.id) {
        try {
          const nickRes = await api('/api/profile/nick', { userId: data.user.id, nick: localNick });
          if (nickRes?.user) setUser(nickRes.user);
          if (nickRes?.firstName) setLordNick(nickRes.firstName);
        } catch { /* init already tried; ignore */ }
      }
      if (data.user?.expedition) {
        const exp = data.user.expedition;
        setExpedition({
          active: !!exp.active,
          readyAt: exp.readyAt || null,
          ready: !!exp.ready,
        });
      }
      if (data.starterPulls) setStarterPulls(data.starterPulls);
      if (data.offline) setOfflineIncome(data.offline);
      if (data.user && canShowDailyLogin(data.user) && !data.starterPulls) {
        setShowDaily(true);
      }
      const scheduleConfig = () => loadGameConfig(data.configVersion);
      if (typeof requestIdleCallback !== 'undefined') {
        requestIdleCallback(scheduleConfig, { timeout: 3000 });
      } else {
        setTimeout(scheduleConfig, 200);
      }
    } catch (e) {
      // Гостевые гонки на init (device/secret) авто-восстанавливаются следующим
      // запросом — не показываем баннер, если профиль уже загружен.
      const guestRace = e?.code === 'GUEST_SECRET_REQUIRED'
        || e?.code === 'GUEST_SECRET_INVALID'
        || e?.code === 'GUEST_DEVICE_MISMATCH'
        || e?.code === 'GUEST_DEVICE_REQUIRED';
      if (!(guestRace && userRef.current)) reportError(e);
      loadOkRef.current = false;
    }
    })();
    initInFlightRef.current = run;
    try { await run; } finally { initInFlightRef.current = null; }
  }, [clientUserId, reportError, loadGameConfig]);

  const withUserRetry = useCallback(async (fn) => {
    try {
      return await fn();
    } catch (e) {
      if (e.code === 'USER_NOT_INITIALIZED' || e.meta?.code === 'USER_NOT_INITIALIZED') {
        await loadUser();
        return await fn();
      }
      throw e;
    }
  }, [loadUser]);

  useEffect(() => {
    setApiInitHandler(loadUser);
    return () => setApiInitHandler(null);
  }, [loadUser]);

  // A cold serverless start takes a few seconds and a mobile connection can drop
  // a single request. Retry the initial load on its own before telling the player
  // it failed. This NEVER creates a new profile — it re-runs /api/init for the
  // same canonical userId (loadUser reports failure via loadOkRef, it doesn't throw).
  const runLoadWithRetries = useCallback(async () => {
    for (let attempt = 1; attempt <= LOAD_RETRY_MAX; attempt += 1) {
      setRetryState({ busy: attempt > 1, attempt });
      loadOkRef.current = false;
      initInFlightRef.current = null; // let each attempt issue a fresh request
      await loadUser();
      if (loadOkRef.current) {
        setRetryState({ busy: false, attempt: 0 });
        setErrorId('');
        return true;
      }
      if (attempt < LOAD_RETRY_MAX) {
        await new Promise((r) => { setTimeout(r, LOAD_RETRY_DELAYS[attempt - 1] || 2000); });
      }
    }
    setRetryState({ busy: false, attempt: 0 });
    setErrorId(makeErrorId());
    return false;
  }, [loadUser]);

  const retryLoad = useCallback(() => {
    setError('');
    setErrorId('');
    runLoadWithRetries();
  }, [runLoadWithRetries]);

  useEffect(() => { runLoadWithRetries(); }, [runLoadWithRetries]);

  useEffect(() => {
    if (!onboardingEligible) {
      setShowOnboarding(false);
      return;
    }
    if (starterPulls || offlineIncome || showDaily) return;
    if (battleResult || wavesResult || towerResult || mapBattleResult || territoryBattleResult) return;

    if (!onboardingStartedRef.current) {
      onboardingStartedRef.current = true;
      const restoredStep = Math.max(0, Math.min(3, user?.tutorialStep || 0));
      setOnboardingStep(restoredStep);
      setActiveTab(restoredStep === 0 ? 'home' : restoredStep === 2 ? 'heroes' : 'battle');
      if (restoredStep === 1 || restoredStep === 3) setBattleMode('monsters');
      setCastleSubView(null);
    }
    setShowOnboarding(true);
  }, [
    onboardingEligible,
    starterPulls,
    offlineIncome,
    showDaily,
    battleResult,
    wavesResult,
    towerResult,
    mapBattleResult,
    territoryBattleResult,
    user?.tutorialStep,
  ]);

  const heroSquadKey = useMemo(() => {
    if (!user?.heroes?.length) return '';
    const uids = user.heroes.map((h) => h.uid).join(',');
    const team = Array.isArray(user.battleTeam) && user.battleTeam.length
      ? user.battleTeam.join(',')
      : (Array.isArray(user.activeSquad) ? user.activeSquad.filter(Boolean).join(',') : '');
    return `${user.id}|${uids}|${team}`;
  }, [user?.id, user?.heroes, user?.battleTeam, user?.activeSquad]);

  useEffect(() => {
    if (!user?.heroes?.length) return;
    if (teamSaveBusyRef.current) return;
    const valid = new Set(user.heroes.map((h) => h.uid));
    const serverTeam = Array.isArray(user.battleTeam) && user.battleTeam.length
      ? user.battleTeam.slice(0, 3)
      : battleTeamFromSquad(Array.isArray(user.activeSquad) ? user.activeSquad : []);
    const normalized = serverTeam.filter((uid) => valid.has(uid));

    setActiveSquadRaw((prev) => {
      const prevTeam = battleTeamFromSquad(prev.map((uid) => (uid && valid.has(uid) ? uid : null)));
      const prevStr = prevTeam.join(',');
      const serverStr = normalized.join(',');
      if (serverStr && serverStr === prevStr) return prev;
      const nextTeam = normalized.length > 0
        ? normalized
        : (prevTeam.length > 0 ? prevTeam : user.heroes.slice(0, 3).map((h) => h.uid));
      const next = squadFromBattleTeam(nextTeam);
      const same = prev.length === 3 && prev.every((uid, i) => uid === next[i]);
      if (same) return prev;
      saveSquadToStorage(user.id, next);
      return next;
    });
  }, [heroSquadKey]);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    const loadSecondary = () => {
      if (cancelled) return;
      api('/api/equipment/catalog').then((d) => {
        if (!cancelled) setEquipmentCatalog(d.recipes || []);
      }).catch(() => {});
      api('/api/craft/config').then((d) => {
        if (!cancelled) setCraftConfig(d);
      }).catch(() => {});
    };
    const delay = isMobileClient() ? 2500 : 600;
    let idleId;
    let timeoutId;
    if (typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(loadSecondary, { timeout: delay + 3000 });
    } else {
      timeoutId = window.setTimeout(loadSecondary, delay);
    }
    return () => {
      cancelled = true;
      if (idleId != null) window.cancelIdleCallback?.(idleId);
      if (timeoutId != null) clearTimeout(timeoutId);
    };
  }, [user?.id]);

  useEffect(() => {
    if (!user) return;
    const catalog = equipmentCatalog.length ? equipmentCatalog : EQUIPMENT_CATALOG_LOCAL;
    const resolved = resolveEquipmentFromUser(user, catalog);
    setEquipped(resolved.equipped);
    setInventory(resolved.inventory);
  }, [user, equipmentCatalog]);

  const activeEquipmentCatalog = equipmentCatalog.length ? equipmentCatalog : EQUIPMENT_CATALOG_LOCAL;

  useEffect(() => {
    if (!user?.id) return;
    const pollId = user.id;
    const intervalMs = userPollIntervalMs();
    let timer = null;

    const poll = () => {
      api(`/api/user/${pollId}`)
        .then((d) => setUser(d.user))
        .catch(() => {});
    };

    const startPoll = () => {
      if (timer) clearInterval(timer);
      if (document.visibilityState === 'hidden') return;
      timer = setInterval(poll, intervalMs);
    };

    startPoll();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        poll();
        startPoll();
      } else if (timer) {
        clearInterval(timer);
        timer = null;
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      if (timer) clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [user?.id]);

  // ---------- Таймер похода (Маяк героев) ----------
  useEffect(() => {
    if (!expedition.active || expedition.ready) return;
    const t = setInterval(() => {
      const msLeft = expedition.readyAt - Date.now();
      if (msLeft <= 0) {
        setExpedition(prev => ({ ...prev, ready: true }));
        setExpeditionTimeLeft('00:00:00');
        clearInterval(t);
        return;
      }
      const h = Math.floor(msLeft / 3_600_000);
      const m = Math.floor((msLeft % 3_600_000) / 60_000);
      const s = Math.floor((msLeft % 60_000) / 1000);
      setExpeditionTimeLeft(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`);
    }, 1000);
    return () => clearInterval(t);
  }, [expedition.active, expedition.ready, expedition.readyAt]);

  function startExpedition() {
    api('/api/expedition/start', { userId })
      .then((data) => {
        setUser(data.user);
        setExpedition({
          active: !!data.expedition?.active,
          readyAt: data.expedition?.readyAt || null,
          ready: !!data.expedition?.ready,
        });
      })
      .catch(reportError);
  }

  function claimExpedition() {
    api('/api/expedition/claim', { userId })
      .then((data) => {
        setUser(data.user);
        setExpedition({ active: false, readyAt: null, ready: false });
      })
      .catch(reportError);
  }

  // ---------- Опыт Лорда начисляется на сервере после боёв ----------

  useEffect(() => {
    try {
      localStorage.setItem('eradon_local_bonus', JSON.stringify(localBonus));
    } catch { /* ignore */ }
  }, [localBonus]);

  const displayResources = useMemo(() => {
    if (!user) return null;
    const res = user.resources || {};
    return {
      ...res,
      // Spendable resources must always come from the server profile.
      gold: res.gold || 0,
      crystals: res.crystals || 0,
      goldCap: user.goldCap || 0,
    };
  }, [user, localBonus.gold, localBonus.crystals]);

  useEffect(() => {
    if (!displayResources) return;
    if (!prevResourcesRef.current) {
      prevResourcesRef.current = displayResources;
      return;
    }
    const keys = ['gold', 'wood', 'stone', 'crystals'];
    const spawned = [];
    keys.forEach((key) => {
      const delta = (displayResources[key] || 0) - (prevResourcesRef.current[key] || 0);
      if (delta > 0.5) {
        spawned.push({
          id: `${key}-${Date.now()}-${Math.random()}`,
          key,
          amount: delta,
          x: 10 + Math.random() * 80,
          y: 14 + Math.random() * 10,
        });
      }
    });
    if (spawned.length) {
      setResourceFloats((prev) => [...prev, ...spawned]);
      spawned.forEach((entry) => {
        setTimeout(() => {
          setResourceFloats((prev) => prev.filter((x) => x.id !== entry.id));
        }, 1500);
      });
    }
    prevResourcesRef.current = displayResources;
  }, [displayResources]);

  async function claimQuest(questId) {
    if (claimingQuestId) return;
    setClaimingQuestId(questId);
    try {
      const data = await api('/api/quests/claim', { userId, questId });
      trackGameEvent(userId, 'daily_quest_claim', { questId });
      setUser(data.user);
      setError('');
    } catch (e) {
      const msg = normalizeAppError(e, t);
      const already = /награда уже получена|already.?claimed/i.test(msg);
      if (already) {
        // Синхронизируем с сервером — не помечаем claimed локально вслепую
        // (иначе кнопка «Забрать» снова появится после poll).
        try {
          const fresh = await api(`/api/user/${userId}`);
          if (fresh?.user) {
            setUser(fresh.user);
            const q = (fresh.user.dailyQuests || []).find((item) => item.id === questId);
            if (q?.claimed) {
              setError('');
              return;
            }
            if (q?.claimable) {
              setError(t('errors.claimRetry'));
              return;
            }
          }
        } catch {
          /* fall through */
        }
        setError(msg);
        return;
      }
      if (/слишком много запросов|too many/i.test(msg)) {
        setError(t('errors.tooManyRequests'));
        return;
      }
      setError(msg);
    } finally {
      setClaimingQuestId(null);
    }
  }

  async function claimReturningQuest(questId) {
    if (returningClaimingId) return;
    setReturningClaimingId(questId);
    try {
      const data = await api('/api/returning/claim', { userId, questId });
      trackGameEvent(userId, 'returning_quest_claim', { questId });
      setUser(data.user);
      setError('');
    } catch (e) {
      setError(normalizeAppError(e, t));
    } finally {
      setReturningClaimingId(null);
    }
  }

  // ---------- API-действия ----------
  async function handleSummon(count) {
    setError('');
    try {
      const data = await api('/api/summon', { userId, count });
      setUser(data.user);
      setLastPulls(data.pulls);
    } catch (e) {
      setError(normalizeAppError(e, t));
    }
  }

  async function handleGoldSummon(count) {
    setError('');
    try {
      const data = await api('/api/summon/gold', { userId, count });
      setUser(data.user);
      setLastPulls(data.pulls);
    } catch (e) {
      setError(normalizeAppError(e, t));
    }
  }

  async function handleLevelUp(heroUid) {
    try {
      const data = await api('/api/hero/levelup', { userId, heroUid });
      setUser(data.user);
      if (onboardingStep === 2) {
        trackGameEvent(userId, 'onboarding_action', { action: 'hero_levelup' });
        setOnboardingStep(3);
        advanceTutorialServer();
        navigate('battle');
        setBattleMode('monsters');
      }
    } catch (e) { setError(normalizeAppError(e, t)); }
  }

  async function handleSkillUp(heroUid, slot) {
    try {
      const data = await api('/api/hero/skill/upgrade', { userId, heroUid, slot });
      setUser(data.user);
    } catch (e) { setError(normalizeAppError(e, t)); }
  }

  async function handleAllocateExpertise(heroUid, stat) {
    const data = await api('/api/hero/expertise/allocate', { userId, heroUid, stat });
    setUser(data.user);
  }

  async function handleResetExpertise(heroUid) {
    try {
      const data = await api('/api/hero/expertise/reset', { userId, heroUid });
      setUser(data.user);
    } catch (e) { setError(normalizeAppError(e, t)); }
  }

  async function handleStarUp(heroUid) {
    try {
      const data = await api('/api/hero/star-up', { userId, heroUid });
      setUser(data.user);
    } catch (e) { setError(normalizeAppError(e, t)); }
  }

  async function handleFuse(heroUid) {
    if (!(await confirm({ title: t('confirm.fuseTitle'), message: t('confirm.fuseMsg'), confirmLabel: t('confirm.fuseOk') }))) return;
    try {
      const data = await api('/api/hero/fuse', { userId, heroUid });
      setUser(data.user);
    } catch (e) { setError(normalizeAppError(e, t)); }
  }

  async function handleDestroy(templateId, amount) {
    if (!(await confirm({ title: t('confirm.destroyTitle'), message: t('confirm.destroyMsg', { n: amount }), confirmLabel: t('confirm.destroyOk') }))) return;
    try {
      const data = await api('/api/backpack/destroy', { userId, templateId, amount });
      setUser(data.user);
    } catch (e) { setError(normalizeAppError(e, t)); }
  }

  async function handleExpandBackpack() {
    if (!(await confirm({ title: t('confirm.expandTitle'), message: t('confirm.expandMsg'), confirmLabel: t('confirm.expandOk') }))) return;
    try {
      const data = await api('/api/backpack/expand', { userId });
      setUser(data.user);
    } catch (e) { setError(normalizeAppError(e, t)); }
  }

  async function handlePve(focusTargetName, floor, battleId) {
    if (fightBusy) return;
    if (!battleTeam.length) { setError(t('errors.needBattleSquad')); return; }
    if (!battleId) { setError(t('errors.waitEnemy')); return; }
    setFightBusy(true);
    try {
      const data = await api('/api/battle/pve', { userId, focusTargetName, floor, battleId });
      trackGameEvent(userId, 'battle_complete', { mode: 'pve', floor, won: data.result?.winner === 'A' });
      setUser(data.user);
      setBattleResult(data.result);
      setBattleMeta(data.battleMeta || null);
      setBattleChestDrop(data.chestDrop || null);
      setBattleBossChestDrop(data.bossChestDrop || null);
      setBattleReward(data.reward || null);
      setBattleIsNewFloor(!!data.isNewFloor);
      setPvpOutcome(null);
      setBattleCombatReport(data.combatReport || null);
      setBattleTeamSnapshot(data.teamSnapshot || null);
      setOpponentName('');
      if (data.result?.winner === 'A' && onboardingStep === 1) {
        trackGameEvent(userId, 'onboarding_action', { action: 'first_battle_win' });
        setOnboardingStep(2);
        advanceTutorialServer();
      } else if (data.result?.winner === 'A' && onboardingStep === 3) {
        trackGameEvent(userId, 'onboarding_action', { action: 'second_battle_win' });
        advanceTutorialServer();
        finishOnboarding();
      }
    } catch (e) { setError(normalizeAppError(e, t)); }
    finally { setFightBusy(false); }
  }

  async function handlePvp(pvpSessionId) {
    if (fightBusy) return;
    if (!battleTeam.length) { setError(t('errors.needBattleSquad')); return; }
    if (!pvpSessionId) { setError(t('errors.waitOpponent')); return; }
    setFightBusy(true);
    try {
      const data = await api('/api/battle/pvp', { userId, pvpSessionId });
      trackGameEvent(userId, 'battle_complete', { mode: 'pvp', won: data.result?.winner === 'A' });
      setUser(data.user);
      setBattleResult(data.result);
      setBattleMeta(data.battleMeta || null);
      setBattleReward(data.reward || null);
      setPvpOutcome(data.pvpOutcome || null);
      setBattleIsNewFloor(false);
      setBattleChestDrop(null);
      setBattleBossChestDrop(null);
      setBattleCombatReport(data.combatReport || null);
      setBattleTeamSnapshot(data.teamSnapshot || null);
      setOpponentName(data.opponentName);
    } catch (e) { setError(normalizeAppError(e, t)); }
    finally { setFightBusy(false); }
  }

  async function handleWaves() {
    if (!user || fightBusy) return;
    if (!battleTeam.length) { setError(t('errors.needBattleSquad')); return; }
    setFightBusy(true);
    try {
      const preview = await withUserRetry(() => api('/api/battle/waves-preview', { userId }));
      const data = await withUserRetry(() => api('/api/battle/waves', { userId, battleId: preview.battleId }));
      setUser(data.user);
      setWavesResult(data);
    } catch (e) { setError(normalizeAppError(e, t)); }
    finally { setFightBusy(false); }
  }

  async function handleDailyClaim() {
    if (!user || dailyClaimBusy) return;
    setDailyClaimBusy(true);
    try {
      const data = await withUserRetry(() => api('/api/daily/claim', { userId }));
      setUser(data.user);
      setShowDaily(false);
    } catch (e) { setError(normalizeAppError(e, t)); }
    finally { setDailyClaimBusy(false); }
  }

  function handleIntroEnter(nick, gender) {
    localStorage.setItem('eradon_nick', nick);
    localStorage.setItem('eradon_gender', gender || 'male');
    setLordNick(nick);
    setIntroShown(true);
  }

  if (!introShown) {
    return <IntroScreen onEnter={handleIntroEnter} />;
  }

  if (!user) {
    return (
      <div className="loading-screen">
        <img className="loading-screen__bg" src="/images/ui/loading-background.webp" alt="" />
        <div className="loading-screen__panel">
          <div className="ls-sword">⚔️</div>
          {/* Before the account is resolved we must NOT render the hub of whatever
              guest id the browser cached (Rut). While a session token is present we
              are verifying which account it belongs to (Afina) — say so plainly. */}
          <p className="ls-text">
            {!error && bootHasSession
              ? t('loading.checkingSession')
              : t('loading.castle', { name: lordNick || t('loading.warriorFallback') })}
          </p>
          <p className="loading-screen__version">{t('loading.version', { version: APP_VERSION })}</p>
          {error && (
            <>
              {/* Production never sees the raw error or the dev hint: a player can do
                  nothing with "cd backend && node server.js". Show one plain message,
                  a retry, and an id they can quote to support. */}
              <p className="loading-screen__error">
                {import.meta.env.PROD
                  ? t('loading.errConnect')
                  : (typeof error === 'string' ? error : error?.message)}
              </p>
              {!import.meta.env.PROD && (
                <p className="loading-screen__hint">{t('loading.errHintPre')} <code>cd backend && node server.js</code></p>
              )}
              {retryState.busy ? (
                <p className="loading-screen__hint">
                  {t('loading.errRetrying', { n: retryState.attempt, total: LOAD_RETRY_MAX })}
                </p>
              ) : (
                <button type="button" className="btn btn-gold loading-screen__retry" onClick={retryLoad}>
                  {t('common.retry')}
                </button>
              )}
              {errorId && <p className="loading-screen__hint">{t('loading.errId', { id: errorId })}</p>}
            </>
          )}
          {!error && (
            <div className="ls-dots"><span /><span /><span /></div>
          )}
        </div>
      </div>
    );
  }

  const inBattle = !!(battleResult || wavesResult || towerResult || mapBattleResult || territoryBattleResult);
  const sceneKey = (() => {
    if (activeTab === 'castle' && castleSubView) {
      const castleScenes = { altar: 'altar', forge: 'forge', upgrades: 'upgrades', display: 'display', institute: 'institute' };
      return castleScenes[castleSubView] || 'castle';
    }
    if (activeTab === 'battle' && !inBattle) {
      if (battleMode === 'world') return 'map';
      if (battleMode === 'tower') return 'tower';
      return 'battle-lobby';
    }
    return activeTab;
  })();
  const scene = SCENE_META[sceneKey] || SCENE_META.castle;

  const contentAreaClass = [
    'content-area',
    sceneKey && `scene-${sceneKey}`,
    activeTab === 'home' && 'content-area--home',
    activeTab === 'heroes' && 'content-area--heroes',
    activeTab === 'castle' && castleSubView === 'altar' && 'content-area--altar',
    activeTab === 'backpack' && 'content-area--backpack',
    activeTab === 'mines' && 'content-area--mines',
    activeTab === 'chest' && 'content-area--chest',
    inBattle && 'content-area--battle',
    activeTab === 'battle' && !inBattle && 'content-area--arena-lobby',
    activeTab === 'castle' && castleSubView && 'content-area--castle-room',
    activeTab !== 'home' && activeTab !== 'heroes' && !inBattle && 'content-area--scene',
    sceneKey && `content-area--scene-${sceneKey}`,
  ].filter(Boolean).join(' ');

  async function handleMapBattle(worldIdx, stageIdx) {
    if (!battleTeam.length) { setError(t('errors.needBattleSquad')); return; }

    setMapContext({ worldIdx, stageIdx });
    try {
      const preview = await api('/api/battle/pve-preview', { userId, worldIdx, stageIdx });
      const data = await api('/api/battle/pve', { userId, worldIdx, stageIdx, battleId: preview.battleId });
      setUser(data.user);
      setMapBattleResult(data.result);
      setMapBattleMeta(data.battleMeta || null);

      if (data.result.winner === 'A' && stageIdx === 9) {
        try {
          const shardData = await api('/api/shards/claim-boss', {
            userId,
            worldIdx,
            battleId: preview.battleId,
          });
          setUser(shardData.user);
          setShardResult(shardData);
        } catch { /* shard already claimed or event missing */ }
      }
    } catch (e) { setError(normalizeAppError(e, t)); }
  }

  function resetMapBattle() {
    setMapBattleResult(null);
    setMapBattleMeta(null);
    setMapContext(null);
  }

  // ── Башня ──
  async function handleTowerFight(floor, focusTargetName, battleId) {
    if (fightBusy) return;
    if (!battleTeam.length) { setError(t('errors.needBattleSquad')); return; }
    if (!battleId) { setError(t('errors.waitEnemy')); return; }
    setTowerFightError(null);
    setFightBusy(true);
    try {
      const data = await api('/api/tower/fight', { userId, floor, focusTargetName, battleId });
      setUser(data.user);
      setTowerResult(data);
      setTowerFightError(null);
    } catch (e) {
      if (e?.code === 'BATTLE_SESSION_INVALID' || e?.code === 'BATTLE_SESSION_EXPIRED') {
        setTowerFightError({ code: e.code, message: e.message, meta: e.meta || null });
        return;
      }
      setError(normalizeAppError(e, t));
    }
    finally { setFightBusy(false); }
  }
  function resetTowerResult() {
    setTowerResult(null);
    setTowerFightError(null);
  }

  // ── Территория ──
  async function territoryAttack(slotKey, resType, slotIndex) {
    if (territoryAttackBusy) return;
    if (!battleTeam.length) { setError(t('errors.needBattleSquad')); return; }
    setTerritoryAttackBusy(true);
    setError('');
    try {
      const preview = await api('/api/territory/attack-preview', { userId, slotKey, resType, slotIndex });
      const data = await api('/api/territory/attack', {
        userId, slotKey, resType, slotIndex, battleId: preview.battleId,
      });
      setUser(data.user);
      setTerritoryBattleResult(data.result);
      setTerritoryBattleMeta(data.battleMeta || { mode: 'territory', resType, slotIndex, captured: data.captured });
    } catch (e) { setError(normalizeAppError(e, t)); }
    finally { setTerritoryAttackBusy(false); }
  }

  function resetTerritoryBattle() {
    setTerritoryBattleResult(null);
    setTerritoryBattleMeta(null);
  }

  async function territoryCollect(slotKey) {
    try {
      const data = await api('/api/territory/collect', { userId, slotKey });
      setUser(data.user);
    } catch (e) { setError(normalizeAppError(e, t)); }
  }

  async function territoryCollectAll() {
    try {
      const data = await api('/api/territory/collect-all', { userId });
      setUser(data.user);
    } catch (e) {
      const isMissingRoute = e?.status === 404
        && (e?.message?.includes('collect-all') || e?.meta?.error === 'API route not found');
      if (isMissingRoute && user?.territory) {
        const keys = Object.entries(user.territory)
          .filter(([, slot]) => slot?.claimed)
          .map(([key]) => key);
        for (const key of keys) {
          try {
            const data = await api('/api/territory/collect', { userId, slotKey: key });
            setUser(data.user);
          } catch (inner) {
            setError(normalizeAppError(inner, t));
            return;
          }
        }
        return;
      }
      setError(normalizeAppError(e, t));
    }
  }

  async function territoryRelease(slotKey) {
    try {
      const data = await api('/api/territory/release', { userId, slotKey });
      setUser(data.user);
    } catch(e) { setError(normalizeAppError(e, t)); }
  }

  async function territoryExpand(resType) {
    try {
      const data = await api('/api/territory/expand', { userId, resType });
      setUser(data.user);
    } catch(e) { setError(normalizeAppError(e, t)); }
  }

  // ── Магазин — все покупки через сервер ──
  async function handleShopBuy(pkg, dealId = null) {
    try {
      if (pkg.isCrystalPurchase) {
        const data = await api('/api/shop/buy-crystals', { userId, packId: pkg.id });
        setUser(data.user);
      } else {
        const data = await api('/api/shop/buy-pack', { userId, packId: pkg.id, dealId });
        setUser(data.user);
      }
    } catch (e) {
      setError(normalizeAppError(e, t));
    }
  }

  // ── Квест: проверяем героев 3+ ──
  // (перенесено выше, до раннего return)

  const equipBonus = calcEquipBonus(equipped);
  const equipSpecials = calcEquipSpecials(equipped);
  const power = user.power ?? (user.heroes || []).reduce(
    (sum, h) => sum + (h.stats?.str || 0) + (h.stats?.int || 0) + (h.stats?.sta || 0) + (h.stats?.agi || 0) + (h.stats?.acc || 0),
    0
  );
  const powerBreakdown = user.powerBreakdown;
  const lordAvatarSrc = resolveLordAvatar(user, user.heroes);

  async function handleMaterialCraft(recipe) {
    try {
      const data = await api('/api/craft/material', { userId, recipeId: recipe.id });
      setUser(data.user);
      setError('');
    } catch (e) {
      setError(normalizeAppError(e, t));
      throw e;
    }
  }

  async function handleUseCrafted(itemId) {
    try {
      const data = await api('/api/crafted/use', { userId, itemId });
      setUser(data.user);
      setError('');
    } catch (e) {
      setError(normalizeAppError(e, t));
      throw e;
    }
  }

  async function handleCraft(recipe) {
    try {
      const data = await api('/api/equipment/craft', { userId, recipeId: recipe.id });
      setUser(data.user);
      setError('');
      if (data.item) setCraftReveal(data.item);
      return data;
    } catch (e) {
      setError(normalizeAppError(e, t));
      throw e;
    }
  }

  async function handleSellEquip(item) {
    if (!(await confirm({ title: t('confirm.sellTitle'), message: t('confirm.sellMsg', { name: item?.name || '' }), confirmLabel: t('confirm.sellOk') }))) return;
    try {
      const data = await api('/api/equipment/sell', { userId, recipeId: item.id });
      setUser(data.user);
      setError('');
    } catch (e) {
      setError(normalizeAppError(e, t));
      throw e;
    }
  }

  async function handleEquip(item) {
    try {
      const data = await api('/api/equipment/equip', { userId, recipeId: item.id });
      setUser(data.user);
      setError('');
    } catch (e) {
      setError(normalizeAppError(e, t));
      throw e;
    }
  }

  async function handleUnequip(slot) {
    try {
      const data = await api('/api/equipment/unequip', { userId, slot });
      setUser(data.user);
      setError('');
    } catch (e) {
      setError(normalizeAppError(e, t));
      throw e;
    }
  }

  let content;
  if (activeTab === 'home') {
    content = (
      <CastleHubScreen
        onNavigate={navigate}
        onNavigateTo={navigateTo}
        progressGoals={progressGoals}
        onDailyClaimOpen={() => { if (canShowDailyLogin(user)) setShowDaily(true); }}
        onQuestClaim={claimQuest}
        claimingQuestId={claimingQuestId}
        lordLevel={lord.level}
        lordNick={lordNick}
        lord={lord}
        lordAvatarSrc={lordAvatarSrc}
        resources={displayResources}
        income={user.income}
        heroes={user.heroes}
        activeSquad={activeSquad}
        onOpenMail={() => setShowMail(true)}
        mailSummary={user.mail}
        socialSummary={user.social}
        onOpenSeasonPass={() => setShowSeasonPass(true)}
        seasonPass={user.seasonPass}
        userId={userId}
        solana={user.solana}
        onUserUpdate={setUser}
        power={user.power}
        vip={user.vip}
        vipNotify={canShowDailyLogin(user) && !user.dailyClaimedToday}
        pveTier={user.pveTier || 0}
      />
    );
  } else if (activeTab === 'castle') {
    const constructionDiscount = user.research?.construction ? user.research.construction * 0.05 : 0;
    const castleRoomBg = (key) => CASTLE_ROOMS.find((r) => r.key === key)?.bg || uiAsset('/images/backgrounds/home-hub-bg.png');
    const backToHub = () => setCastleSubView(null);

    if (castleSubView === 'altar') {
      content = (
        <AltarPanel
          onSummon={handleSummon}
          onGoldSummon={handleGoldSummon}
          onBack={backToHub}
          lastPulls={lastPulls}
          onDismissPulls={() => setLastPulls(null)}
          resources={displayResources}
          summonPity={user.summonPity || 0}
          heroes={user.heroes}
        />
      );
    } else if (castleSubView === 'forge') {
      content = (
        <CastleRoomShell
          titleImg={TAB_ICONS.forge}
          title={t('forge.title')}
          bg={castleRoomBg('forge')}
          roomKey="forge"
          onBack={backToHub}
          helpId="tabs.forge"
        >
          <p className="castle-room__hint">{t('castle.forgeHint')}</p>
          <ForgeTab
            embedded
            recipes={activeEquipmentCatalog}
            resources={displayResources}
            materials={user.materials}
            craftConfig={craftConfig}
            onCraft={handleCraft}
            onMaterialCraft={handleMaterialCraft}
            kuznitsaLevel={user.buildings.kuznitsa.level}
            userId={userId}
            onUserUpdate={setUser}
            lordLevel={lord.level}
            heroDust={user.heroDust || 0}
            craftBuffs={user.craftBuffs || []}
          />
        </CastleRoomShell>
      );
    } else if (castleSubView === 'upgrades') {
      content = (
        <CastleRoomShell titleImg={TAB_ICONS.upgrades} title={t('castle.roomUpgrades')} bg={castleRoomBg('upgrades')} roomKey="upgrades" onBack={backToHub} helpId="tabs.upgrades">
          <p className="castle-room__hint">{t('castle.upgradesHint')}</p>
          {user.constructionQueue?.type === 'castle' && (
            <QueueTimer finishAt={user.constructionQueue.finishAt} label={t('castle.castleUpgradeLabel')} onSpeedup={async () => {
              try { const data = await api('/api/building/speedup', { userId }); setUser(data.user); } catch (e) { reportError(e); }
            }} resources={displayResources} />
          )}
          <CastleUpgradesSection
            buildings={user.buildings}
            resources={displayResources}
            onUpgrade={async (building) => {
              try { const data = await api('/api/building/upgrade', { userId, building }); setUser(data.user); } catch (e) { reportError(e); }
            }}
            castleLevel={user.castleLevel}
            constructionDiscount={constructionDiscount}
            constructionQueue={user.constructionQueue}
            onSpeedupConstruction={async () => {
              try { const data = await api('/api/building/speedup', { userId }); setUser(data.user); } catch (e) { reportError(e); }
            }}
            onGoCastleUpgrade={goToCastleUpgrade}
          />
        </CastleRoomShell>
      );
    } else if (castleSubView === 'display') {
      content = (
        <CastleRoomShell titleImg={TAB_ICONS.display} title={t('castle.roomDisplay')} bg={castleRoomBg('display')} roomKey="display" onBack={backToHub} helpId="tabs.display">
          <CastleDisplaySection heroes={user.heroes} displaySlots={displaySlots} onAssign={(slotId, heroUid) => setDisplaySlots(prev => ({ ...prev, [slotId]: heroUid }))} castleLevel={user.castleLevel} />
        </CastleRoomShell>
      );
    } else if (castleSubView === 'institute') {
      content = (
        <CastleRoomShell titleImg={TAB_ICONS.institute} title={t('castle.roomInstitute')} bg={castleRoomBg('institute')} roomKey="institute" onBack={backToHub} helpId="tabs.institute">
          <InstituteSection userId={userId} resources={displayResources} onUserUpdate={setUser} researchQueue={user.researchQueue} onSpeedupResearch={async () => {
            try { const data = await api('/api/research/speedup', { userId }); setUser(data.user); } catch (e) { reportError(e); }
          }} onGoCastleUpgrade={goToCastleUpgrade} />
        </CastleRoomShell>
      );
    } else {
      content = (
        <CastleHubTab
          onOpenRoom={setCastleSubView}
          onNavigate={navigate}
          onStartExpedition={startExpedition}
          onClaimExpedition={claimExpedition}
          expedition={expedition}
          expeditionTimeLeft={expeditionTimeLeft}
          castleLevel={user.castleLevel}
          resources={displayResources}
          onCastleUpgrade={async () => {
            try { const data = await api('/api/castle/upgrade', { userId }); setUser(data.user); } catch (e) { reportError(e); }
          }}
          constructionQueue={user.constructionQueue}
        />
      );
    }
  } else if (activeTab === 'backpack') {
    content = (
      <BackpackTab
        backpackGrid={user.backpackGrid}
        backpackSlots={user.backpackSlots || 40}
        backpackUsed={user.backpackUsed}
        backpackItems={user.backpackItems}
        materials={user.materials}
        heroDust={user.heroDust}
        bloodRubies={user.bloodRubies}
        craftConfig={craftConfig}
        resources={displayResources}
        equipmentCatalog={activeEquipmentCatalog}
        equipmentRolls={user.equipmentRolls}
        equipped={equipped}
        userId={userId}
        onUserUpdate={setUser}
        onError={reportError}
        onExpand={handleExpandBackpack}
        onUseCrafted={handleUseCrafted}
        craftBuffs={user.craftBuffs || []}
        onEquip={handleEquip}
        onSell={handleSellEquip}
      />
    );
  } else if (activeTab === 'heroes') {
    content = (
      <Suspense fallback={<TabLoadingFallback />}>
        <LazyHeroesTab heroes={user.heroes} onLevelUp={handleLevelUp} onSkillUp={handleSkillUp}
                onAllocateExpertise={handleAllocateExpertise} onResetExpertise={handleResetExpertise}
                heroDust={user.heroDust || 0} onStarUp={handleStarUp}
                backpack={user.backpack} backpackItems={user.backpackItems}
                onFuse={handleFuse} onDestroy={handleDestroy}
                resources={displayResources}
                battleTeam={battleTeam}
                onTeamToggle={toggleHeroTeam} />
      </Suspense>
    );
  } else if (activeTab === 'battle') {
    content = (
      <Suspense fallback={<TabLoadingFallback />}>
      <LazyBattleTab
        heroes={user.heroes}
        userId={userId}
        pveTier={user.pveTier || 0}
        onPve={handlePve}
        onPvp={handlePvp}
        onWaves={handleWaves}
        battleResult={battleResult}
        battleMeta={battleMeta}
        battleChestDrop={battleChestDrop}
        battleBossChestDrop={battleBossChestDrop}
        battleReward={battleReward}
        battleIsNewFloor={battleIsNewFloor}
        pvpOutcome={pvpOutcome}
        battleCombatReport={battleCombatReport}
        battleTeamSnapshot={battleTeamSnapshot}
        wavesResult={wavesResult}
        opponentName={opponentName}
        onResetResult={() => {
          setBattleResult(null);
          setBattleMeta(null);
          setBattleChestDrop(null);
          setBattleBossChestDrop(null);
          setBattleReward(null);
          setBattleIsNewFloor(false);
          setPvpOutcome(null);
          setBattleCombatReport(null);
          setBattleTeamSnapshot(null);
          if (onboardingStep === 2) navigate('heroes');
        }}
        onResetWaves={() => setWavesResult(null)}
        arenaEnergy={user.arenaEnergy}
        arenaEnergyMax={user.arenaEnergyMax}
        msUntilNextArenaEnergy={user.msUntilNextArenaEnergy}
        battleTeam={battleTeam}
        season={user.season}
        seasonFinale={user.seasonFinale}
        onUserUpdate={setUser}
        mapProgress={mapProgress}
        mapDailyAttempts={user.mapDailyAttempts}
        onMapBattle={handleMapBattle}
        mapBattleResult={mapBattleResult}
        mapBattleMeta={mapBattleMeta}
        onResetMapBattle={resetMapBattle}
        towerFloor={user.towerFloor || 0}
        lordLevel={lord.level}
        onTowerFight={handleTowerFight}
        towerResult={towerResult}
        onResetTowerResult={resetTowerResult}
        towerFightError={towerFightError}
        onClearTowerFightError={() => setTowerFightError(null)}
        battleMode={battleMode}
        onBattleModeChange={setBattleMode}
        fightBusy={fightBusy}
      />
      </Suspense>
    );
  } else if (activeTab === 'expertise') {
    content = (
      <Suspense fallback={<TabLoadingFallback />}>
        <LazyExpertiseTab
          userId={userId}
          onUserUpdate={setUser}
        />
      </Suspense>
    );
  } else if (activeTab === 'wallet') {
    content = (
      <Suspense fallback={<TabLoadingFallback />}>
        <LazyWalletTab
          userId={userId}
          user={user}
          solana={user.solana}
          onUserUpdate={setUser}
        />
      </Suspense>
    );
  } else if (activeTab === 'profile') {
    content = (
      <Suspense fallback={<TabLoadingFallback />}>
      <LazyProfileTab
        userId={userId}
        user={user}
        lordNick={lordNick}
        lordLevel={lord.level}
        lord={lord}
        power={power}
        powerBreakdown={powerBreakdown}
        equipBonus={equipBonus}
        equipSpecials={equipSpecials}
        equipped={equipped}
        inventory={inventory}
        resources={displayResources}
        buildings={user.buildings}
        heroes={user.heroes}
        lordAvatarTemplateId={user.lordAvatarTemplateId}
        onNavigateForge={() => setActiveTab('forge')}
        onNavigateRating={() => setActiveTab('rating')}
        onNavigateGuild={() => setActiveTab('guild')}
        onNavigateExpertise={() => setActiveTab('expertise')}
        onNavigateShopArea={handleShopNavigate}
        onEquip={handleEquip}
        onUnequip={handleUnequip}
        bloodRubies={user.bloodRubies || 0}
        wins={winsDisplay}
        losses={lossesDisplay}
        referralCount={user.referralCount || 0}
        onLocalReward={(data) => data?.user && setUser(data.user)}
        onUserUpdate={setUser}
        onNickChanged={(name) => { setLordNick(name); try { localStorage.setItem('eradon_nick', name); } catch { /* ignore */ } }}
        onAvatarChanged={bumpAvatarRevision}
        vip={user.vip}
        solana={user.solana}
        ownedCosmetics={user.ownedCosmetics}
        founderBadge={user.founderBadge}
        season={user.season}
        backpackItems={user.backpackItems}
        craftBuffs={user.craftBuffs || []}
        craftConfig={craftConfig}
        onUseCrafted={handleUseCrafted}
      />
      </Suspense>
    );
  } else if (activeTab === 'forge') {
    content = (
      <ForgeTab
        resources={displayResources}
        materials={user.materials}
        craftConfig={craftConfig}
        recipes={activeEquipmentCatalog}
        onCraft={handleCraft}
        onMaterialCraft={handleMaterialCraft}
        kuznitsaLevel={user.buildings.kuznitsa.level}
        userId={userId}
        onUserUpdate={setUser}
        lordLevel={lord.level}
        heroDust={user.heroDust || 0}
        craftBuffs={user.craftBuffs || []}
      />
    );
  } else if (activeTab === 'events') {
    content = (
      <Suspense fallback={<TabLoadingFallback />}>
        <LazyEventsTab
          quests={dailyQuests}
          onClaim={claimQuest}
          claimingId={claimingQuestId}
          onNavigate={navigateTo}
          returningCampaign={user.returningCampaign}
          returningClaimingId={returningClaimingId}
          onReturningClaim={claimReturningQuest}
        />
      </Suspense>
    );
  } else if (activeTab === 'shop') {
    content = (
      <Suspense fallback={<TabLoadingFallback />}>
        <LazyShopTab userId={userId} resources={user.resources} onBuy={handleShopBuy} localBonus={localBonus} onUserUpdate={setUser} vip={user.vip} user={user} onNavigate={handleShopNavigate} />
      </Suspense>
    );
  } else if (activeTab === 'market') {
    content = (
      <Suspense fallback={<TabLoadingFallback />}>
        <LazyMarketTab />
      </Suspense>
    );
  } else if (activeTab === 'rating') {
    content = (
      <Suspense fallback={<TabLoadingFallback />}>
        <LazyRatingTab
          userId={userId}
          lordNick={lordNick}
          lord={lord}
          wins={winsDisplay}
          losses={lossesDisplay}
          power={power}
          heroes={user.heroes}
          mapProgress={mapProgress}
          season={user.season}
          guildId={user.guildId}
          towerFloor={user.towerFloor}
          pveTier={user.pveTier}
          lordAvatarTemplateId={user.lordAvatarTemplateId}
          avatarRevision={avatarRevision}
          onUserUpdate={setUser}
        />
      </Suspense>
    );
  } else if (activeTab === 'mines') {
    content = territoryBattleResult ? (
      <Suspense fallback={<TabLoadingFallback />}>
        <LazyBattleAnimationView
          battleResult={territoryBattleResult}
          battleMeta={territoryBattleMeta}
          onDone={resetTerritoryBattle}
          onBackToArena={resetTerritoryBattle}
          backLabel={t('territory.backToTerritory')}
          outcomeContext={{
            mode: 'territory',
            resType: territoryBattleMeta?.resType,
            guardName: territoryBattleMeta?.guardName,
            captured: territoryBattleMeta?.captured,
            lordXp: territoryBattleResult?.winner === 'A' ? 20 : 0,
            heroDust: territoryBattleResult?.winner === 'A' ? 2 : 0,
          }}
        />
      </Suspense>
    ) : (
      <TerritoryTab
        territory={user.territory}
        territorySlots={user.territorySlots}
        territoryStats={user.territoryStats}
        castleLevel={user.castleLevel}
        onAttack={territoryAttack}
        onCollect={territoryCollect}
        onCollectAll={territoryCollectAll}
        onRelease={territoryRelease}
        onExpand={territoryExpand}
        resources={displayResources}
        lordLevel={lord.level}
        bonusMult={territoryBonusMultClient(user)}
        attackBusy={territoryAttackBusy}
      />
    );
  } else if (activeTab === 'guild') {
    content = (
      <Suspense fallback={<div className="tab-content"><p className="empty-text">{t('common.loading')}</p></div>}>
        <LazyAllianceTab
          userId={userId}
          heroes={user.heroes}
          battleTeam={battleTeam}
          lordLevel={lord.level}
          allianceGlory={user.allianceGlory || 0}
          onUserUpdate={setUser}
        />
      </Suspense>
    );
  } else if (activeTab === 'chest') {
    content = <ChestTab backpackItems={user.backpackItems} userId={userId} onUserUpdate={setUser} onError={reportError} />;
  }

  // The standalone home-style TopPanel (lord strip + hub ResourceBar) used to
  // render on every sub-page, stacking on top of each tab's own header
  // (TabTitleRow / TabBackBar) and cluttering the view. The home hub already
  // renders its own header + resource bar internally via CastleHubScreen, so
  // this panel is not wanted on sub-pages. Flip to true to restore the old
  // behaviour of showing it on non-home tabs.
  const SHOW_SUBPAGE_TOP_PANEL = false;

  return (
    <div className={`app ${inBattle ? 'app--in-battle' : ''}`}>
      <div
        className={`scene-bg scene-${sceneKey} ${activeTab === 'home' ? 'scene-bg--hidden' : ''}`}
        style={activeTab === 'home' ? undefined : sceneBackgroundStyle(sceneKey)}
      >
        <Embers key={sceneKey} variant={scene.variant} count={isMobileClient() ? Math.min(scene.count, 8) : scene.count} />
        <TorchFlames preset={sceneKey} />
      </div>

      {starterPulls && (
        <WelcomeTicketsModal
          pulls={starterPulls}
          onDone={(leaderUid) => {
            const current = battleTeamFromSquad(activeSquad);
            const nextTeam = [leaderUid, ...current.filter((uid) => uid !== leaderUid)].filter(Boolean).slice(0, 3);
            const nextSquad = squadFromBattleTeam(nextTeam);
            setActiveSquadRaw(nextSquad);
            saveSquadToStorage(userId, nextSquad);
            persistBattleTeam(nextTeam);
            trackGameEvent(userId, 'starter_leader_selected', { leaderUid });
            setStarterPulls(null);
          }}
        />
      )}

      {!starterPulls && offlineIncome && (
        <OfflineIncomeModal offline={offlineIncome} onClose={() => setOfflineIncome(null)} />
      )}

      {!starterPulls && !offlineIncome && showDaily && user && canShowDailyLogin(user) && (
        <DailyLoginModal streak={user.loginStreak || 1} onClaim={handleDailyClaim} onClose={() => setShowDaily(false)} claiming={dailyClaimBusy} />
      )}

      {shardResult && (
        <ModalSheet title={t('shards.title')} onClose={() => setShardResult(null)}>
          <p className="sheet-desc">{t('shards.gained', { n: shardResult.gained })}</p>
          {shardResult.unlockedHero ? (
            <p className="sheet-desc" style={{color:'#6fcf97',fontWeight:700}}>
              {t('shards.unlocked', { name: shardResult.unlockedHero.name })}
            </p>
          ) : (
            <>
              <div className="profile-xp-bar" style={{marginTop:10}}>
                <div className="profile-xp-fill" style={{ width:`${Math.min(100,Math.round(shardResult.totalShards/shardResult.need*100))}%` }} />
              </div>
              <p className="sheet-desc" style={{marginTop:6}}>{t('shards.progress', { have: shardResult.totalShards, need: shardResult.need })}</p>
            </>
          )}
        </ModalSheet>
      )}

      {soonModal && <SoonModal title={soonModal} onClose={() => setSoonModal(null)} />}
      {showMail && <MailModal userId={userId} onClose={() => setShowMail(false)} onUserUpdate={setUser} />}
      {showSeasonPass && (
        <Suspense fallback={null}>
          <LazySeasonPassModal userId={userId} onClose={() => setShowSeasonPass(false)} onUserUpdate={setUser} />
        </Suspense>
      )}

      {craftReveal && (
        <EquipCraftReveal
          item={craftReveal}
          onClose={() => setCraftReveal(null)}
          onEquip={async (recipe) => {
            await handleEquip(recipe);
            setCraftReveal(null);
          }}
          onSell={async (recipe) => {
            await handleSellEquip(recipe);
            setCraftReveal(null);
          }}
          sellGold={EQUIP_SELL_GOLD[craftReveal.rarity] || 400}
        />
      )}

      {SHOW_SUBPAGE_TOP_PANEL && activeTab !== 'home' && displayResources && !inBattle && !(activeTab === 'castle' && castleSubView === 'altar') && (
        <TopPanel
          resources={displayResources}
          income={user.income}
          lord={lord}
          lordNick={lordNick}
          lordAvatarSrc={lordAvatarSrc}
          expedition={expedition}
          expeditionTimeLeft={expeditionTimeLeft}
          onClaimExpedition={claimExpedition}
          onProfile={() => navigate('profile')}
        />
      )}

      <ResourceFloatLayer floats={resourceFloats} />

      <div
        className={contentAreaClass}
        // The chest tab has fully transparent content, so let its scene-bg
        // (chest-vault-bg.webp) show through instead of the opaque
        // `.content-area--scene` fill that other tabs paint over.
        style={activeTab === 'chest' ? { backgroundColor: 'transparent' } : undefined}
      >
        {error && !inBattle && (
          <div className={`global-error-wrap${typeof error === 'object' && error.action ? ' global-error-wrap--actionable' : ''}`}>
            <p className="global-error">{typeof error === 'string' ? error : error.message}</p>
            {typeof error === 'object' && error.action === 'castle_upgrade' && (
              <button type="button" className="btn btn-tiny global-error-action" onClick={() => { setError(''); goToCastleUpgrade(); }}>
                {t('errors.goCastleUpgrade')}
              </button>
            )}
          </div>
        )}
        <TabTransition tabKey={activeTab}>
          {activeTab !== 'home' && !inBattle && !(activeTab === 'castle' && castleSubView) && (() => {
            // Магазин/Рынок открываются из Замка → «назад» ведёт в источник (обычно Замок).
            const shopLike = activeTab === 'shop' || activeTab === 'market';
            const backTo = shopLike ? (navReturnRef.current || 'home') : 'home';
            return (
              <TabBackBar
                onBack={() => navigate(backTo)}
                label={backTo === 'castle' ? t('castle.backToCastle').replace(/^‹\s*/, '') : t('common.backHome')}
              />
            );
          })()}
          {content}
        </TabTransition>
      </div>

      <BottomNav
        hidden={inBattle || activeTab !== 'home'}
        active={activeTab}
        lordLevel={lord.level}
        onChange={(key) => { setActiveTab(key); setCastleSubView(null); }}
        onSoon={(label) => setSoonModal(label)}
      />

      {showOnboarding && !inBattle && (
        <Suspense fallback={null}>
          <LazyOnboardingGuide
            step={onboardingStep}
            onNext={handleOnboardingNext}
            onSkip={handleOnboardingSkip}
          />
        </Suspense>
      )}
    </div>
  );
}

function AuthGatedApp() {
  // A stored session token means the player already registered/logged in — skip the gate.
  const [authed, setAuthed] = useState(() => !!getSessionToken());
  const [logoutReason, setLogoutReason] = useState('');

  useEffect(() => {
    // When the session becomes invalid (revoked / deleted / expired), drop to the
    // login gate — never silently continue as a guest or as another account.
    setApiAuthFailHandler((code) => {
      setSessionToken(null);
      setLogoutReason(code || 'AUTH_REQUIRED');
      setAuthed(false);
    });
    return () => setApiAuthFailHandler(null);
  }, []);

  if (!authed) {
    return (
      <AuthGate
        reason={logoutReason}
        onAuthed={() => {
          // AuthGate already persisted the session token + canonical id.
          setLogoutReason('');
          setAuthed(true);
        }}
      />
    );
  }

  return <GameApp />;
}

function App() {
  return ADMIN_PAGE ? <AdminGate /> : <AuthGatedApp />;
}

export default App;
