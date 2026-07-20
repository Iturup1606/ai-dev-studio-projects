import React, { useState, useEffect, useCallback, useMemo, useRef, lazy } from 'react';
import { createPortal } from 'react-dom';
import { getUserId, openTelegramGroupInviteLink, TELEGRAM_FRIENDS_INVITE_LINK } from './platform';
import { useI18n, LOCALES } from './i18n';
import { api, setSessionToken, getSessionToken, setApiAuthFailHandler } from './utils/api.js';
import AuthGate from './components/AuthGate';
import { trackGameEvent } from './utils/gameAnalytics';
import { loadSquadFromStorage, saveSquadToStorage } from './utils/squadStorage';
import { extractBackgroundUrls } from './utils/imagePreload';
import { SCENE_META } from './app/appConstants';
import IntroScreen from './components/IntroScreen';
import { useGameActions } from './hooks/useGameActions';
import GameTabContent from './app/GameTabContent';
import { useOnboarding } from './hooks/useOnboarding';
import { useGameLoader } from './hooks/useGameLoader';
import { useGameSync } from './hooks/useGameSync';
import LoadingScreen from './components/LoadingScreen';
import GameLayout from './app/GameLayout';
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
import {
  RARITY_CRAFT,
  HERO_STATUS_IN_SQUAD,
  HERO_STATUS_CASTLE,
  CASTLE_INFO,
} from './constants/appChrome';
import { legacyBackpackFromItems } from './utils/backpackItems';
import { assetUrl, toWebp, buildingAsset, amuletAsset } from './utils/imageAssets';
import AdminGate from './components/AdminLogin';

// Real path, not ?admin= — a query string lands in logs, Referer and history.
// The vercel.json catch-all already rewrites /admin/* to index.html.
const ADMIN_PAGE = window.location.pathname.startsWith('/admin');

import {
  heroThumbSrc, heroArenaStanceSrc, heroMissingAssetWarning, heroCodexPortraitStyle, heroCodexFrameClass,
  catalogCodexFrameClass, normalizeHeroRarity, CLASS_SYNERGY, resolveLordAvatar,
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
import { useInfo } from './components/InfoTooltip';
import { useConfirm } from './components/ConfirmDialog';
import BattleTeamPowerPanel from './components/BattleTeamPowerPanel';
import LazyImg from './components/LazyImg';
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

  const { finishOnboarding, advanceTutorialServer, handleOnboardingNext, handleOnboardingSkip, onboardingEligible, progressGoals } = useOnboarding({
    activeSquad,
    navigate,
    onboardingStartedRef,
    onboardingStep,
    setBattleMode,
    setOnboardingStep,
    setShowOnboarding,
    setUser,
    t,
    user,
    userId,
  });



  const { withUserRetry, retryLoad } = useGameLoader({
    clientUserId,
    craftConfig,
    initInFlightRef,
    loadOkRef,
    lord,
    reportError,
    setCraftConfig,
    setEquipmentCatalog,
    setError,
    setErrorId,
    setExpedition,
    setLordNick,
    setOfflineIncome,
    setRetryState,
    setShowDaily,
    setStarterPulls,
    setUser,
    userId,
    userRef,
  });
  const { displayResources, activeEquipmentCatalog } = useGameSync({
    activeTab,
    battleResult,
    battleTeam,
    equipmentCatalog,
    expedition,
    localBonus,
    mapBattleResult,
    offlineIncome,
    onboardingStartedRef,
    prevResourcesRef,
    setActiveSquadRaw,
    setActiveTab,
    setBattleMode,
    setCastleSubView,
    setCraftConfig,
    setEquipmentCatalog,
    setEquipped,
    setExpedition,
    setExpeditionTimeLeft,
    setInventory,
    setOnboardingStep,
    setResourceFloats,
    setShowOnboarding,
    setUser,
    showDaily,
    starterPulls,
    t,
    teamSaveBusyRef,
    territoryBattleResult,
    towerResult,
    user,
    wavesResult,
    onboardingEligible,
  });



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
      <LoadingScreen
        {...{
          bootHasSession,
          error,
          errorId,
          lordNick,
          retryLoad,
          retryState,
        }}
      />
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

  return (
    <GameLayout
      {...{
        activeSquad,
        activeTab,
        castleSubView,
        claimExpedition,
        content,
        contentAreaClass,
        craftReveal,
        dailyClaimBusy,
        displayResources,
        error,
        expedition,
        expeditionTimeLeft,
        goToCastleUpgrade,
        handleDailyClaim,
        handleEquip,
        handleOnboardingNext,
        handleOnboardingSkip,
        handleSellEquip,
        inBattle,
        lord,
        lordAvatarSrc,
        lordNick,
        navReturnRef,
        navigate,
        offlineIncome,
        onboardingStep,
        persistBattleTeam,
        resourceFloats,
        scene,
        sceneKey,
        setActiveSquadRaw,
        setActiveTab,
        setCastleSubView,
        setCraftReveal,
        setError,
        setOfflineIncome,
        setShardResult,
        setShowDaily,
        setShowMail,
        setShowSeasonPass,
        setSoonModal,
        setStarterPulls,
        setUser,
        shardResult,
        showDaily,
        showMail,
        showOnboarding,
        showSeasonPass,
        soonModal,
        starterPulls,
        user,
        userId,
      }}
    />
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
