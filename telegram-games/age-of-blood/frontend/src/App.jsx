import React, { useState, useEffect, useCallback, useMemo, useRef, lazy, Suspense } from 'react';
import { createPortal } from 'react-dom';
import { getUserId, setCanonicalUserId, setGuestSecret, openTelegramGroupInviteLink, TELEGRAM_FRIENDS_INVITE_LINK } from './platform';
import { buildInitPayload } from './app/buildInitPayload';
import { useI18n, LOCALES } from './i18n';
import { api, setSessionToken, getSessionToken, setApiInitHandler, setApiAuthFailHandler } from './utils/api.js';
import AuthGate from './components/AuthGate';
import { computeProgressGoals } from './utils/progressGoals';
import { trackGameEvent } from './utils/gameAnalytics';
import { loadSquadFromStorage, saveSquadToStorage } from './utils/squadStorage';
import { preloadImage, extractBackgroundUrls } from './utils/imagePreload';
import { APP_VERSION, SCENE_META, canShowDailyLogin } from './app/appConstants';
import Embers from './components/Embers';
import ResourceFloatLayer from './components/ResourceFloatLayer';
import TabTransition from './components/TabTransition';
import TabBackBar from './components/TabBackBar';
import SoonModal from './components/SoonModal';
import ModalSheet from './components/ModalSheet';
import TopPanel from './components/TopPanel';
import BottomNav from './components/BottomNav';
import MailModal from './components/MailModal';
import IntroScreen from './components/IntroScreen';
import DailyLoginModal from './components/DailyLoginModal';
import OfflineIncomeModal from './components/OfflineIncomeModal';
import WelcomeTicketsModal from './components/WelcomeTicketsModal';
import { useGameActions } from './hooks/useGameActions';
import GameTabContent from './app/GameTabContent';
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
  CASTLE_INFO,
} from './constants/appChrome';
import { legacyBackpackFromItems, EQUIP_SELL_GOLD } from './utils/backpackItems';
import { EquipCraftReveal } from './components/EquipCraftReveal';
import { assetUrl, toWebp, buildingAsset, amuletAsset } from './utils/imageAssets';
import AdminGate from './components/AdminLogin';

// Real path, not ?admin= — a query string lands in logs, Referer and history.
// The vercel.json catch-all already rewrites /admin/* to index.html.
const ADMIN_PAGE = window.location.pathname.startsWith('/admin');

import EQUIPMENT_CATALOG_LOCAL from './data/equipment.json';
import {
  HERO_LOCAL, heroThumbSrc, heroCodexPortraitSrc, heroCardThumbSrc, heroArenaStanceSrc, heroMissingAssetWarning, heroCodexPortraitStyle, heroCodexFrameClass,
  catalogCodexFrameClass, normalizeHeroRarity, CLASS_SYNERGY, resolveLordAvatar, resolveLordAvatarTemplateId,
} from './data/heroesCatalog';
import HubProfileCard from './components/HubProfileCard';
import SkillIcon from './components/SkillIcon';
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
import ProgressGoalsPanel from './components/ProgressGoalsPanel';
import TorchFlames from './components/TorchFlames';
import { useInfo } from './components/InfoTooltip';
import { useConfirm } from './components/ConfirmDialog';
import BattleTeamPowerPanel from './components/BattleTeamPowerPanel';
import LazyImg from './components/LazyImg';
import { ONBOARDING_STORAGE_KEY } from './constants/onboarding';
import {
  CastleTreasuryPanel, CastleMapBuilding,
} from './tabs/CastleTab';


import {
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
  PVE_FLOOR_VISIBLE,
  BOSS_FLOOR_IMAGES,
  WORLDS,
  PATH_POSITIONS,
  TOWER_VISIBLE_RANGE,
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
  requiredCastleLevelForBuilding,
  requiredCastleLevelForDisplaySlot,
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
  SPECIAL_LABELS,
  RARITY_STARS,
} from './app/gameUiShared';

// Initial /api/init is retried a few times before the player sees a failure: a
// serverless cold start can take seconds and mobile links drop single requests.
const LOAD_RETRY_MAX = 3;
const LOAD_RETRY_DELAYS = [1200, 2500];

/** Short, non-identifying code the player can quote to support. */
function makeErrorId() {
  return `E-${Date.now().toString(36).slice(-5).toUpperCase()}`;
}

// ============================================================
//  АЛЬЯНС — см. tabs/AllianceTab.jsx
// ============================================================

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



  function handleIntroEnter(nick, gender) {
    localStorage.setItem('eradon_nick', nick);
    localStorage.setItem('eradon_gender', gender || 'male');
    setLordNick(nick);
    setIntroShown(true);
  }

  const {
    startExpedition,
    claimExpedition,
    claimQuest,
    claimReturningQuest,
    handleSummon,
    handleGoldSummon,
    handleLevelUp,
    handleSkillUp,
    handleAllocateExpertise,
    handleResetExpertise,
    handleStarUp,
    handleFuse,
    handleDestroy,
    handleExpandBackpack,
    handlePve,
    handlePvp,
    handleWaves,
    handleDailyClaim,
    handleMapBattle,
    resetMapBattle,
    handleTowerFight,
    resetTowerResult,
    territoryAttack,
    resetTerritoryBattle,
    territoryCollect,
    territoryCollectAll,
    territoryRelease,
    territoryExpand,
    handleShopBuy,
    handleMaterialCraft,
    handleUseCrafted,
    handleCraft,
    handleSellEquip,
    handleEquip,
    handleUnequip,
  } = useGameActions({
    advanceTutorialServer,
    battleTeam,
    claimingQuestId,
    confirm,
    dailyClaimBusy,
    fightBusy,
    finishOnboarding,
    navigate,
    onboardingStep,
    reportError,
    returningClaimingId,
    setBattleBossChestDrop,
    setBattleChestDrop,
    setBattleCombatReport,
    setBattleIsNewFloor,
    setBattleMeta,
    setBattleMode,
    setBattleResult,
    setBattleReward,
    setBattleTeamSnapshot,
    setClaimingQuestId,
    setCraftReveal,
    setDailyClaimBusy,
    setError,
    setExpedition,
    setFightBusy,
    setLastPulls,
    setMapBattleMeta,
    setMapBattleResult,
    setMapContext,
    setOnboardingStep,
    setOpponentName,
    setPvpOutcome,
    setReturningClaimingId,
    setShardResult,
    setShowDaily,
    setTerritoryAttackBusy,
    setTerritoryBattleMeta,
    setTerritoryBattleResult,
    setTowerFightError,
    setTowerResult,
    setUser,
    setWavesResult,
    t,
    territoryAttackBusy,
    user,
    userId,
    withUserRetry,
  });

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


  const content = (
    <GameTabContent
      {...{
        activeEquipmentCatalog,
        activeSquad,
        activeTab,
        avatarRevision,
        battleBossChestDrop,
        battleChestDrop,
        battleCombatReport,
        battleIsNewFloor,
        battleMeta,
        battleMode,
        battleResult,
        battleReward,
        battleTeam,
        battleTeamSnapshot,
        bumpAvatarRevision,
        castleSubView,
        claimExpedition,
        claimQuest,
        claimReturningQuest,
        claimingQuestId,
        craftConfig,
        dailyQuests,
        displayResources,
        displaySlots,
        equipBonus,
        equipSpecials,
        equipmentCatalog,
        equipped,
        expedition,
        expeditionTimeLeft,
        fightBusy,
        goToCastleUpgrade,
        handleAllocateExpertise,
        handleCraft,
        handleDestroy,
        handleEquip,
        handleExpandBackpack,
        handleFuse,
        handleGoldSummon,
        handleLevelUp,
        handleMapBattle,
        handleMaterialCraft,
        handlePve,
        handlePvp,
        handleResetExpertise,
        handleSellEquip,
        handleShopBuy,
        handleShopNavigate,
        handleSkillUp,
        handleStarUp,
        handleSummon,
        handleTowerFight,
        handleUnequip,
        handleUseCrafted,
        handleWaves,
        inventory,
        lastPulls,
        localBonus,
        lord,
        lordAvatarSrc,
        lordNick,
        lossesDisplay,
        mapBattleMeta,
        mapBattleResult,
        mapProgress,
        navigate,
        navigateTo,
        onboardingStep,
        opponentName,
        power,
        powerBreakdown,
        progressGoals,
        pvpOutcome,
        reportError,
        resetMapBattle,
        resetTerritoryBattle,
        resetTowerResult,
        returningClaimingId,
        setActiveTab,
        setBattleBossChestDrop,
        setBattleChestDrop,
        setBattleCombatReport,
        setBattleIsNewFloor,
        setBattleMeta,
        setBattleMode,
        setBattleResult,
        setBattleReward,
        setBattleTeamSnapshot,
        setCastleSubView,
        setDisplaySlots,
        setLastPulls,
        setLordNick,
        setPvpOutcome,
        setShowDaily,
        setShowMail,
        setShowSeasonPass,
        setTowerFightError,
        setUser,
        setWavesResult,
        startExpedition,
        t,
        territoryAttack,
        territoryAttackBusy,
        territoryBattleMeta,
        territoryBattleResult,
        territoryCollect,
        territoryCollectAll,
        territoryExpand,
        territoryRelease,
        toggleHeroTeam,
        towerFightError,
        towerResult,
        user,
        userId,
        wavesResult,
        winsDisplay,
      }}
    />
  );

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
