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
import { territoryBonusMultClient } from './utils/territory';
import { APP_VERSION, SCENE_META, DAILY_REWARDS_UI, canShowDailyLogin } from './app/appConstants';
import Embers from './components/Embers';
import ResourceFloatLayer from './components/ResourceFloatLayer';
import TabTransition from './components/TabTransition';
import TabBackBar from './components/TabBackBar';
import SoonModal from './components/SoonModal';
import ModalSheet from './components/ModalSheet';
import TopPanel from './components/TopPanel';
import BottomNav from './components/BottomNav';
import MailModal from './components/MailModal';
import ForgeTab from './tabs/ForgeTab';
import BackpackTab from './tabs/BackpackTab';
import ChestTab from './tabs/ChestTab';
import TerritoryTab from './tabs/TerritoryTab';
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
import { assetUrl, toWebp, uiAsset, buildingAsset, amuletAsset } from './utils/imageAssets';
import { TAB_ICONS } from './constants/tabIcons';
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
import ResourceIcon from './components/ResourceIcon';
import ResourceRewardLine from './components/ResourceRewardLine';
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
const LazyWalletTab = lazy(() => import('./tabs/WalletTab'));
const LazyAllianceTab = lazy(() => import('./tabs/AllianceTab'));
const LazyExpertiseTab = lazy(() => import('./tabs/ExpertiseTab'));
import ProgressGoalsPanel from './components/ProgressGoalsPanel';
import TorchFlames from './components/TorchFlames';
import { useInfo } from './components/InfoTooltip';
import { useConfirm } from './components/ConfirmDialog';
import GameButton, { useBodyScrollLock } from './components/GameButton';
import BattleTeamPowerPanel from './components/BattleTeamPowerPanel';
import LazyImg from './components/LazyImg';
import { ONBOARDING_STORAGE_KEY } from './constants/onboarding';
import {
  CastleHubScreen, CastleHubTab, AltarPanel, CastleRoomShell,
  CastleUpgradesSection, CastleDisplaySection, InstituteSection,
  CastleTreasuryPanel, CastleMapBuilding, QueueTimer,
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
  sortedResourceEntries,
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

function TabLoadingFallback() {
  const { t } = useI18n();
  return <div className="tab-content"><p className="empty-text">{t('common.loading')}</p></div>;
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
