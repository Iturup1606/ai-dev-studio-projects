import React, { Suspense, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { guardedUserSetter } from './utils/applyUserUpdate';
import { getUserId, isTG, setCanonicalUserId } from './platform';
import { useI18n } from './i18n';
import { api, setSessionToken, getSessionToken, setApiAuthFailHandler, setApiMaintenanceHandler, API_URL } from './utils/api.js';
import MaintenanceScreen from './components/MaintenanceScreen';
import AuthGate from './components/AuthGate';
import { trackGameEvent } from './utils/gameAnalytics';
import { loadSquadFromStorage, saveSquadToStorage } from './utils/squadStorage';
import { SCENE_META } from './app/appConstants';
import IntroScreen from './components/IntroScreen';
import { useIntroGate } from './hooks/useIntroGate';
import { useGameActions } from './hooks/useGameActions';
import GameTabContent from './app/GameTabContent';
import { useOnboarding } from './hooks/useOnboarding';
import { useGameLoader } from './hooks/useGameLoader';
import { useGameSync } from './hooks/useGameSync';
import LoadingScreen from './components/LoadingScreen';
import GameLayout from './app/GameLayout';
import { adminGet } from './utils/adminApi';
import { setViewerSnapshot } from './utils/api';
import { lazyTab } from './app/lazyWithRetry';

// Админка (AdminLogin + AdminEconomyPanel, ~150 КБ) нужна только на /admin/* —
// отдельный чанк, чтобы игроки этот код не скачивали вовсе.
const AdminGate = lazyTab(() => import('./components/AdminLogin'), 'admin');

// Real path, not ?admin= — a query string lands in logs, Referer and history.
// The vercel.json catch-all already rewrites /admin/* to index.html.
const ADMIN_PAGE = window.location.pathname.startsWith('/admin');
/**
 * /admin/view/<userId> — просмотр аккаунта игрока ГЛАЗАМИ ИГРОКА, только чтение.
 * Состояние приходит одним снимком с админского роута, действия отключены на
 * уровне api() (см. setViewerSnapshot). Полного входа в аккаунт нет намеренно:
 * там любое нажатие уходило бы в чужой профиль.
 */
const ADMIN_VIEW_ID = (window.location.pathname.match(/^\/admin\/view\/([^/?]+)/) || [])[1] || null;

import { resolveLordAvatar } from './data/heroesCatalog';
import { useConfirm } from './components/ConfirmDialog';


import { normalizeAppError, calcEquipBonus, squadFromBattleTeam, battleTeamFromSquad } from './app/gameUiShared';
import { buildInitPayload } from './app/buildInitPayload';

// Модульные константы-фолбэки: литералы в теле компонента создавали бы новую
// ссылку на каждый рендер и сводили на нет мемоизацию дочерних пропсов.
const DEFAULT_MAP_PROGRESS = { forest: 0, desert: -1, winter: -1 };
const DEFAULT_LORD = { level: 1, xp: 0, xpToNext: 100 };
const EMPTY_LIST = [];


// ============================================================
//  АЛЬЯНС — см. tabs/AllianceTab.jsx
// ============================================================

function GameApp() {
  // setUser обёрнут защитой от отката: ответ сервера, снятый РАНЬШЕ уже
  // применённого, в состояние не попадает. Иначе поллинг /api/user/:id,
  // ушедший до действия игрока, возвращался после него и затирал свежие
  // данные старыми — отсюда «этаж башни недоступен» и прыгающий таймер боёв.
  // См. utils/applyUserUpdate.js.
  const [user, setUserRaw]          = useState(null);
  const setUser = useMemo(() => guardedUserSetter(setUserRaw), []);
  useEffect(() => { userRef.current = user; }, [user]);
  const [avatarRevision, setAvatarRevision] = useState(0);
  const bumpAvatarRevision = useCallback(() => setAvatarRevision((n) => n + 1), []);
  // Приватный режим / disabled storage: читаем как будто ключа нет.
  const [lordNick, setLordNick]     = useState(() => {
    try { return localStorage.getItem('eradon_nick') || ''; } catch { return ''; }
  });
  // Гейт интро: вне TG — localStorage как раньше, в TG — серверный ник
  // из /api/init (WebView Telegram может сбрасывать localStorage).
  const { introShown, handleIntroEnter } = useIntroGate({ user, setUser, setLordNick });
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

  // Три отряда по 3: отряд 1 — боевой. Сервер проверяет эксклюзивность,
  // локально синхронизируем боевой состав (activeSquad) с отрядом 1.
  const updateHeroSquads = useCallback(async (squads) => {
    const uid = user?.id ?? clientUserId;
    if (!uid) return false;
    try {
      const data = await api('/api/hero/squads/update', { userId: uid, squads });
      if (data?.user) setUser(data.user);
      const squad = squadFromBattleTeam(data?.squads?.[0] || []);
      setActiveSquadRaw(squad);
      saveSquadToStorage(uid, squad);
      return true;
    } catch (e) {
      setError(e.message || t('errors.saveSquad'));
      return false;
    }
  }, [user?.id, clientUserId]);

  // Витрина замка: поставить/снять героя — сохраняем на сервер (1.5.8), иначе слетает.
  const handleDisplayAssign = useCallback(async (slotId, heroUid) => {
    const uid = user?.id ?? clientUserId;
    if (!uid) return;
    try {
      const data = await api('/api/castle/display', { userId: uid, slotId, heroUid: heroUid ?? null });
      if (data?.user) setUser(data.user);
    } catch (e) {
      setError(e.message || t('common.error'));
    }
  }, [user?.id, clientUserId]);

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
  const mapProgress = user?.mapProgress ?? DEFAULT_MAP_PROGRESS;
  // Замки карт считает сервер (уровень героя, а не прохождение предыдущей).
  const mapWorldUnlock = user?.mapWorldUnlock ?? null;
  const lord = user?.lord ?? DEFAULT_LORD;
  const winsDisplay = user?.wins ?? 0;
  const lossesDisplay = user?.losses ?? 0;
  const dailyQuests = user?.dailyQuests || EMPTY_LIST;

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
    onboardingEligible,
  });

  const {
    startExpedition,
    claimExpedition,
    claimQuest,
    claimReturningQuest,
    handleSummon,
    handleGoldSummon,
    handleLevelUp,
    handleSkillUp,
    handleStatUpgrade,
    handleHeroReset,
    handlePromoFreeReset,
    handleStarUp,
    handleBuyBattles,
    handleFuse,
    handleDestroy,
    handleExpandBackpack,
    handlePve,
    handlePvp,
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
    handleMaterialCraft,
    handleUseCrafted,
    handleCraftRandom,
    revealCraftedItem,
    handleSellEquip,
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

  const inBattle = !!(battleResult || towerResult || mapBattleResult || territoryBattleResult);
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
    // Альянс — полноэкранная сцена по фонам пакета: отступы области контента
    // оставляли бы поля по краям, чего пакет прямо запрещает.
    activeTab === 'guild' && 'content-area--alliance',
    inBattle && 'content-area--battle',
    activeTab === 'battle' && !inBattle && 'content-area--arena-lobby',
    activeTab === 'castle' && castleSubView && 'content-area--castle-room',
    // Шахты, как и главная, — полноэкранная карта без рамки сцены.
    activeTab !== 'home' && activeTab !== 'heroes' && activeTab !== 'mines' && !inBattle && 'content-area--scene',
    sceneKey && `content-area--scene-${sceneKey}`,
  ].filter(Boolean).join(' ');

  // ── Квест: проверяем героев 3+ ──
  // (перенесено выше, до раннего return)

  const equipBonus = calcEquipBonus(equipped);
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
        handleDisplayAssign,
        equipBonus,
        equipmentCatalog,
        equipped,
        expedition,
        expeditionTimeLeft,
        fightBusy,
        goToCastleUpgrade,
        handleStatUpgrade,
            handleCraftRandom,
        revealCraftedItem,
        handleDestroy,
        handleExpandBackpack,
        handleFuse,
        handleGoldSummon,
        handleLevelUp,
        handleMapBattle,
        handleMaterialCraft,
        handlePve,
        handlePvp,
        handleSellEquip,
        handleShopNavigate,
        handleSkillUp,
        handleHeroReset,
        handlePromoFreeReset,
        handleStarUp,
        handleBuyBattles,
        handleSummon,
        handleTowerFight,
        handleUseCrafted,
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
        mapWorldUnlock,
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
        setSoonModal,
        setTowerFightError,
        setUser,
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
        updateHeroSquads,
        towerFightError,
        towerResult,
        user,
        userId,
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
  // Режим обслуживания: пока он включён, в игру не пускаем совсем — даже до входа.
  const [maintenance, setMaintenance] = useState(null);
  // Telegram auto-login: внутри TG бэкенд авторизует по initData на /api/init
  // (server.js, ветка mode='telegram'), поэтому вместо формы входа сначала молча
  // пробуем получить сессию. AuthGate — только при неудаче.
  const [tgLogin, setTgLogin] = useState(() => (!getSessionToken() && isTG() ? 'pending' : 'skip'));
  const tgLoginStartedRef = useRef(false);

  useEffect(() => {
    if (tgLogin !== 'pending' || tgLoginStartedRef.current) return;
    tgLoginStartedRef.current = true; // StrictMode в dev вызывает эффект дважды
    let cancelled = false;
    (async () => {
      try {
        const data = await api('/api/init', buildInitPayload(getUserId()));
        if (cancelled) return;
        if (data?.sessionToken) {
          setSessionToken(data.sessionToken);
          if (data.user?.id) setCanonicalUserId(data.user.id);
          setAuthed(true);
          return;
        }
      } catch { /* ниже покажем обычную форму входа */ }
      if (!cancelled) setTgLogin('failed');
    })();
    return () => { cancelled = true; };
  }, [tgLogin]);

  useEffect(() => {
    setApiMaintenanceHandler((state) => setMaintenance(state || { active: true }));
    let cancelled = false;
    fetch(`${API_URL}/api/maintenance`)
      .then((r) => r.json())
      .then((data) => { if (!cancelled && data?.active) setMaintenance(data); })
      .catch(() => { /* нет связи — обычный поток загрузки сам сообщит об ошибке */ });
    return () => { cancelled = true; setApiMaintenanceHandler(null); };
  }, []);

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

  if (maintenance?.active) {
    return <MaintenanceScreen state={maintenance} onCleared={() => window.location.reload()} />;
  }

  if (!authed) {
    // TG auto-login ещё идёт — показываем экран проверки сессии, а не форму.
    if (tgLogin === 'pending') {
      return (
        <LoadingScreen
          bootHasSession
          error=""
          errorId=""
          lordNick=""
          retryLoad={() => {}}
          retryState={{ busy: false, attempt: 0 }}
        />
      );
    }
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

function AdminViewerApp() {
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const [who, setWho] = useState(null);

  useEffect(() => {
    let cancelled = false;
    adminGet(`/api/admin/players/${encodeURIComponent(ADMIN_VIEW_ID)}/view`)
      .then((data) => {
        if (cancelled) return;
        setViewerSnapshot(data.state, data.mail);
        setWho({ id: data.userId, lordName: data.lordName });
        setReady(true);
      })
      .catch((e) => { if (!cancelled) setError(e?.message || 'Не удалось открыть аккаунт'); });
    // Снимок живёт ровно столько, сколько открыт просмотр: иначе он «прилип»
    // бы к обычной игре в той же вкладке и подменил бы собственный профиль.
    return () => { cancelled = true; setViewerSnapshot(null); };
  }, []);

  if (error) {
    return (
      <div style={{ padding: 24, color: '#ff8c98', fontFamily: 'Manrope, sans-serif' }}>
        <p>{error}</p>
        <a href="/admin" style={{ color: '#f0cf8a' }}>← вернуться в панель</a>
      </div>
    );
  }
  if (!ready) {
    return <div style={{ padding: 24, color: '#aeb9ce', fontFamily: 'Manrope, sans-serif' }}>Открываю аккаунт…</div>;
  }

  return (
    <>
      {/* Плашка поверх игры: без неё через минуту забываешь, что смотришь
          чужой аккаунт, а не свой — и удивляешься чужим ресурсам. */}
      <div className="admin-viewer-bar">
        <span>👁 Просмотр аккаунта <b>{who?.lordName || who?.id}</b> — только чтение, действия отключены</span>
        <a href="/admin">Выйти в панель</a>
      </div>
      <GameApp />
    </>
  );
}

const ArenaEmbed = lazyTab(() => import('./components/ArenaEmbed'), 'arena');
const ArenaCardsPreview = lazyTab(() => import('./components/ArenaCardsPreview'), 'cards');

function App() {
  try {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('cards')) {
      return (
        <Suspense fallback={<div style={{ padding: 24, color: '#aeb9ce' }}>Карточки…</div>}>
          <ArenaCardsPreview />
        </Suspense>
      );
    }
  } catch (_) { /* no-op */ }
  // ?arena=1 — точь-в-точь боевой движок battle-arena (самодостаточный embed),
  // в обход основной навигации/авторизации. Не влияет на обычный игровой поток.
  try {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('arena')) {
      return (
        <Suspense fallback={<div style={{ padding: 24, color: '#aeb9ce' }}>Загрузка арены…</div>}>
          <ArenaEmbed />
        </Suspense>
      );
    }
  } catch (_) { /* no-op */ }
  if (ADMIN_VIEW_ID) return <AdminViewerApp />;
  if (ADMIN_PAGE) {
    return (
      <Suspense fallback={<div style={{ padding: 24, color: '#aeb9ce', fontFamily: 'Manrope, sans-serif' }}>Загрузка…</div>}>
        <AdminGate />
      </Suspense>
    );
  }
  return <AuthGatedApp />;
}

export default App;
