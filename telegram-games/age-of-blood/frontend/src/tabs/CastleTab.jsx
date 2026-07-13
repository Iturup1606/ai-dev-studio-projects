import React, { useState, useEffect, useCallback, useMemo, useRef, lazy, Suspense } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import { sceneBackgroundStyle } from '../constants/sceneBackgrounds';
import { assetUrl, uiAsset, buildingAsset, materialAsset, amuletAsset } from '../utils/imageAssets';
import { TAB_ICONS } from '../constants/tabIcons';
import NavIcon from '../components/NavIcon';
import ResourceIcon from '../components/ResourceIcon';
import ResourceRewardLine from '../components/ResourceRewardLine';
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
  altarSummonDisabledReason,
  altarGoldSummonDisabledReason,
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
import HubProfileCard from '../components/HubProfileCard';
import HubSquadCard from '../components/HubSquadCard';
import ResourceBar from '../components/ResourceBar';
import TabTitleRow from '../components/TabTitleRow';
import ProgressGoalsPanel from '../components/ProgressGoalsPanel';
import TorchFlames from '../components/TorchFlames';
import HeroCard from '../components/HeroCard';
import SummonReveal from '../components/SummonReveal';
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
  GOLD_SUMMON_COST,
  SUMMON_PITY_MAX,
  ALTAR_CRYSTAL_PORTRAIT, ALTAR_GOLD_PORTRAIT,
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
  RES_ICON_PATHS,
  HOME_LEFT_NAV,
  HOME_FLOAT_ACTIONS,
  requiredCastleLevelForBuilding,
  requiredCastleLevelForDisplaySlot,
} from '../app/gameUiShared';

const HeroCodex = lazy(() => import('./HeroesTab').then((mod) => ({ default: mod.HeroCodex })));

const BattleScene = lazy(() => import('../components/BattleScene'));
const LazyHomeHubAtmosphere = lazy(() => import('../components/HomeHubAtmosphere'));

export function CastleHubScreen({
  onNavigate,
  onNavigateTo,
  progressGoals,
  onDailyClaimOpen,
  onQuestClaim,
  claimingQuestId,
  lordLevel,
  lordNick,
  lord,
  lordAvatarSrc,
  resources,
  income,
  heroes,
  activeSquad,
  onOpenMail,
  mailSummary,
  onOpenSeasonPass,
  seasonPass,
  userId,
  solana,
  onUserUpdate,
  power = 0,
  vip,
  vipNotify = false,
  pveTier = 0,
}) {
  const { t } = useI18n();
  const squadHeroes = activeSquad.map((uid) => heroes.find((h) => h.uid === uid) || null);

  function heroStatus(hero) {
    if (activeSquad.includes(hero.uid)) return t('hub.heroInSquad');
    return t('hub.heroInCastle');
  }

  return (
    <div className="castle-hub">
      <div className="castle-hub__bg" aria-hidden>
        <img
          className="castle-hub__bg-img"
          src="/images/backgrounds/home-hub-bg.webp"
          alt=""
          draggable={false}
          decoding="async"
        />
      </div>
      <Suspense fallback={null}>
        <LazyHomeHubAtmosphere />
      </Suspense>
      <div className="castle-hub__bg-city" aria-hidden />
      <div className="castle-hub__vignette" aria-hidden />

      <header className="castle-hub__top">
        <div className="castle-hub__profile-col">
          <HubProfileCard
            lord={lord}
            lordNick={lordNick}
            lordAvatarSrc={lordAvatarSrc}
            power={power}
            vip={vip}
            vipNotify={vipNotify}
            onProfileClick={() => onNavigate('profile')}
          />
        </div>

        <div className="castle-hub__resources-wrap">
          <ResourceBar resources={resources} income={income} variant="hub" />
        </div>

        {progressGoals && (
          <div className="castle-hub__progress-panel">
            <ProgressGoalsPanel
              primary={progressGoals.primary}
              stats={progressGoals.stats}
              onNavigate={(tab, subView) => onNavigateTo(tab, subView)}
              onDailyClaim={onDailyClaimOpen}
              onQuestClaim={onQuestClaim}
              claimingQuestId={claimingQuestId}
              collapsible
              compact
              narrow
            />
          </div>
        )}
      </header>

      <div className="castle-hub__right-col">
        <aside className="castle-hub__squad-panel" data-testid="hub-squad-panel">
          <p className="castle-hub__squad-title">{t('hub.squad')}</p>
          <div className="castle-hub__squad-slots">
            {[0, 1, 2].map((i) => {
              const hero = squadHeroes[i];
              return (
                <HubSquadCard
                  key={i}
                  hero={hero}
                  status={hero ? heroStatus(hero) : null}
                  onClick={() => onNavigate('heroes')}
                />
              );
            })}
          </div>
        </aside>

        {onOpenSeasonPass && (
          <button
            type="button"
            className="castle-hub__season-pass"
            onClick={onOpenSeasonPass}
            aria-label="Season Pass"
          >
            <img className="castle-hub__season-pass-ticket" src="/images/season-pass/season-pass-banner.webp" alt="" aria-hidden />
            <span className="castle-hub__season-pass-body">
              <span className="castle-hub__season-pass-title">Season Pass</span>
              <span className="castle-hub__season-pass-day">
                {seasonPass ? `День ${seasonPass.currentDay}/${seasonPass.totalDays}` : 'Награды сезона'}
              </span>
            </span>
            {seasonPass?.unclaimedCount > 0 && (
              <span className="castle-hub__season-pass-badge">{seasonPass.unclaimedCount}</span>
            )}
          </button>
        )}
      </div>

      <nav className="castle-hub__side-left">
        {HOME_LEFT_NAV.map((b) => (
          <button
            key={b.key}
            type="button"
            className="castle-hub__side-btn"
            onClick={() => onNavigate(b.key)}
          >
            <span className="castle-hub__side-icon-wrap">
              <NavIcon src={b.img} alt="" />
            </span>
            <span className="castle-hub__side-label">{t(`hub.${b.key}`)}</span>
          </button>
        ))}
        {/* Кошелёк — на месте бывшей «Арены» */}
        <button
          type="button"
          className="castle-hub__side-btn"
          onClick={() => onNavigate('wallet')}
          data-testid="hub-wallet-btn"
        >
          <span className="castle-hub__side-icon-wrap castle-hub__side-icon-wrap--wallet">
            <span className="castle-hub__side-emoji" aria-hidden>⛓️</span>
          </span>
          <span className="castle-hub__side-label">{t('hub.wallet')}</span>
        </button>
      </nav>

      <button
        type="button"
        className="castle-hub__battle-cta"
        onClick={() => onNavigate('battle')}
        data-testid="hub-battle-cta"
      >
        <span className="castle-hub__battle-cta-icon" aria-hidden>
          <NavIcon src={TAB_ICONS.battle} alt="" />
        </span>
        <span className="castle-hub__battle-cta-body">
          <span className="castle-hub__battle-cta-label">{t('hub.toBattle')}</span>
          <span className="castle-hub__battle-cta-floor">{t('hub.floor', { n: pveTier + 1 })}</span>
        </span>
      </button>

      <div className="castle-hub__float-actions">
        {HOME_FLOAT_ACTIONS.map((action) => (
          <div key={action.key} className="castle-hub__float-wrap">
            <button
              type="button"
              className="castle-hub__float-btn"
              onClick={() => (action.key === 'mail' ? onOpenMail() : onNavigate(action.key))}
              title={action.label}
              aria-label={action.label}
            >
              <span className="castle-hub__float-icon">
                {action.img ? <NavIcon src={action.img} alt="" /> : action.icon}
              </span>
              {action.key === 'mail' && (mailSummary?.unreadCount || mailSummary?.claimableCount) > 0 && (
                <span className="castle-hub__mail-badge">{Math.min(99, mailSummary.unreadCount || mailSummary.claimableCount)}</span>
              )}
            </button>
            <span className="castle-hub__float-caption">{t(`hub.${action.key}`)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
export function CastleMapBuilding({ building, onClick, expeditionReady }) {
  const [pressed, setPressed] = useState(false);
  const isBeacon = building.id === 'beacon';

  return (
    <button
      className={`map-building ${pressed ? 'map-building-pressed' : ''} ${isBeacon && expeditionReady ? 'map-building-ready' : ''}`}
      style={{
        left: building.x, top: building.y,
        width: building.w, height: building.h,
        '--bld-glow': building.glow,
      }}
      onPointerDown={() => setPressed(true)}
      onPointerUp={() => { setPressed(false); onClick(building); }}
      onPointerLeave={() => setPressed(false)}
    >
      {/* Тень под зданием */}
      <div className="map-bld-shadow" />

      {/* Изображение здания */}
      <div className="map-bld-img">
        <img
          src={building.img}
          alt={building.name}
          onError={e => { e.target.style.display = 'none'; e.target.nextSibling.style.display = 'flex'; }}
        />
        {/* Fallback если нет картинки */}
        <div className="map-bld-fallback" style={{ display: 'none' }}>
          <span>{building.icon}</span>
        </div>
      </div>

      {/* Бейдж действия */}
      {building.badge && (
        <div className="map-bld-badge">{building.badge}</div>
      )}

      {/* Надпись */}
      <div className="map-bld-label">
        <span className="map-bld-name">{building.name}</span>
      </div>

      {/* Пульс если экспедиция готова */}
      {isBeacon && expeditionReady && (
        <div className="map-bld-pulse" />
      )}
    </button>
  );
}

// ============================================================
//  ЗАМОК — Улучшения зданий + Витрина существ
// ============================================================

export function QueueTimer({ finishAt, label, onSpeedup, resources }) {
  const [secLeft, setSecLeft] = useState(Math.max(0, Math.round((finishAt - Date.now())/1000)));

  useEffect(() => {
    const t = setInterval(() => {
      setSecLeft(Math.max(0, Math.round((finishAt - Date.now())/1000)));
    }, 1000);
    return () => clearInterval(t);
  }, [finishAt]);

  const h = Math.floor(secLeft / 3600);
  const m = Math.floor((secLeft % 3600) / 60);
  const s = secLeft % 60;
  const timeLabel = h > 0 ? `${h}ч ${m}м` : m > 0 ? `${m}м ${s}с` : `${s}с`;
  const speedupCost = Math.max(5, Math.ceil(secLeft / 60) * 2);

  return (
    <div className="queue-timer">
      <div className="queue-timer-info">
        <span className="queue-timer-label">⏳ {label}</span>
        <span className="queue-timer-time">{secLeft > 0 ? timeLabel : 'Готово!'}</span>
      </div>
      {secLeft > 0 && (
        <button className="queue-speedup-btn" disabled={(resources.crystals||0) < speedupCost} onClick={onSpeedup}>
          ⚡ Ускорить за {speedupCost} <ResourceIcon type="crystals" size="xs" />
        </button>
      )}
    </div>
  );
}

export function CastleUpgradesSection({ buildings, resources, onUpgrade, castleLevel, constructionDiscount, constructionQueue, onSpeedupConstruction, onGoCastleUpgrade }) {
  const castleCap = (castleLevel || 1) * 4;

  return (
    <div className="cu-list">
      {constructionQueue?.type === 'building' && (
        <QueueTimer
          finishAt={constructionQueue.finishAt}
          label={`Стройка: ${CASTLE_UPGRADES.find(u=>u.id===constructionQueue.key)?.name || constructionQueue.key}`}
          onSpeedup={onSpeedupConstruction}
          resources={resources}
        />
      )}
      {constructionQueue?.type === 'castle' && (
        <p className="cds-hint">🏰 Замок сейчас прокачивается — стройка зданий недоступна</p>
      )}
      {CASTLE_UPGRADES.map(upg => {
        const lvl  = buildings[upg.id]?.level || 1;
        const rawCost = buildingUpgradeCostDisplay(lvl, upg.id);
        const cost = Math.round(rawCost * (1 - (constructionDiscount || 0)));
        const maxed = lvl >= 20;
        const gated = lvl >= castleCap;
        const busy  = !!constructionQueue;
        const canAfford = !gated && !busy && (resources[upg.resource] || 0) >= cost;

        return (
          <div key={upg.id} className="cu-card" style={{ '--cu-color': upg.color }}>
            <div className="cu-card-left">
              <div className="cu-icon-wrap">
                {upg.img ? (
                  <img className="cu-icon cu-icon--image" src={upg.img} alt="" />
                ) : (
                  <span className="cu-icon">{upg.icon}</span>
                )}
                <span className="cu-lvl-badge">Ур.{lvl}</span>
              </div>
              <div className="cu-info">
                <p className="cu-name">{upg.name}</p>
                <p className="cu-desc">{upg.desc}</p>
                <p className="cu-bonus">{upg.bonus(lvl)}</p>
              </div>
            </div>
            <div className="cu-right">
              {/* Прогресс-бар уровня */}
              <div className="cu-progress">
                <div className="cu-progress-fill" style={{ width:`${(lvl/20)*100}%`, background: upg.color }} />
              </div>
              {maxed ? (
                <span className="cu-maxed">МАКС</span>
              ) : gated ? (
                <button
                  type="button"
                  className="cu-gated cu-gated-btn"
                  onClick={() => onGoCastleUpgrade?.(requiredCastleLevelForBuilding(lvl))}
                >
                  🔒 Замок {requiredCastleLevelForBuilding(lvl)} ур. →
                </button>
              ) : (
                <button
                  className={`cu-btn ${canAfford ? 'cu-btn-active' : 'cu-btn-locked'}`}
                  onClick={() => canAfford && onUpgrade(upg.id)}
                  disabled={!canAfford}
                >
                  <NavIcon src={RES_ICON_PATHS[upg.resource]} alt="" className="cu-btn__res-icon" />
                  {fmt(cost)}
                  {constructionDiscount > 0 && rawCost !== cost && (
                    <s className="cu-cost-orig"> {fmt(rawCost)}</s>
                  )}
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function CastleDisplaySection({ heroes, displaySlots, onAssign, castleLevel }) {
  const [pickingSlot, setPickingSlot] = useState(null);
  const unlockedCount = Math.min(DISPLAY_SLOTS.length, 2 + (castleLevel - 1) * 2); // 2 слота за уровень замка

  function getBoostValue(slotDef, heroUid) {
    if (!heroUid) return 0;
    const hero = heroes.find(h => h.uid === heroUid);
    if (!hero) return 0;
    const stat = (hero.stats || {})[slotDef.boost] || 0;
    return Math.floor(stat / 3); // усилено — раньше было /8, слоты теперь ощутимо мощнее
  }

  return (
    <div className="cds-wrap">
      <p className="cds-hint">Поставь героев в слоты — они дадут постоянные бонусы всему замку</p>

      <div className="cds-grid">
        {DISPLAY_SLOTS.map((slot, idx) => {
          const isLocked     = idx >= unlockedCount;
          const assignedUid  = displaySlots[slot.id] || null;
          const assignedHero = heroes.find(h => h.uid === assignedUid);
          const boostVal     = getBoostValue(slot, assignedUid);
          const local        = assignedHero ? (HERO_LOCAL[assignedHero.templateId] || {}) : null;
          const portrait     = local?.portrait || null;

          if (isLocked) {
            return (
              <div key={slot.id} className="cds-slot cds-slot-locked">
                <span className="cds-slot-lock-icon">🔒</span>
                <p className="cds-slot-name">Замок {requiredCastleLevelForDisplaySlot(idx)} ур.</p>
              </div>
            );
          }

          return (
            <button
              key={slot.id}
              className={`cds-slot ${assignedHero ? 'cds-slot-filled' : 'cds-slot-empty'}`}
              style={{ '--slot-color': slot.color }}
              onClick={() => setPickingSlot(slot.id)}
            >
              {/* Иконка типа буста */}
              <div className="cds-slot-type">
                <span>{slot.icon}</span>
              </div>

              {/* Портрет или пустое */}
              <div className="cds-slot-portrait">
                {assignedHero ? (
                  portrait
                    ? <img src={portrait} alt={assignedHero.name} />
                    : <span className="cds-slot-emoji">{local?.element || '⚔️'}</span>
                ) : (
                  <span className="cds-slot-plus">＋</span>
                )}
              </div>

              {/* Инфо */}
              <p className="cds-slot-name">
                {assignedHero ? assignedHero.name.split(' ')[0] : slot.name}
              </p>
              <p className="cds-slot-desc">
                {assignedHero
                  ? <span style={{color: slot.color}}>+{boostVal}% {slot.desc}</span>
                  : <span style={{opacity:0.5}}>{slot.desc}</span>
                }
              </p>
            </button>
          );
        })}
      </div>

      {/* Итоговые бонусы */}
      {Object.values(displaySlots).some(Boolean) && (
        <div className="cds-total">
          <p className="cds-total-title"><ResourceIcon type="power" size="sm" /> Активные бонусы замка</p>
          {DISPLAY_SLOTS.map(slot => {
            const val = getBoostValue(slot, displaySlots[slot.id]);
            if (!val) return null;
            return (
              <div key={slot.id} className="cds-total-row">
                <span>{slot.icon} {slot.name}</span>
                <span style={{color:slot.color}}>+{val}% {slot.desc}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* Пикер героя */}
      {pickingSlot !== null && (
        <div className="sheet-overlay" onClick={() => setPickingSlot(null)}>
          <div className="sheet" onClick={e => e.stopPropagation()}>
            <div className="sheet-handle" />
            <h3 style={{fontFamily:'Cinzel',color:'var(--gold-bright)',margin:'0 0 6px'}}>
              {DISPLAY_SLOTS.find(s=>s.id===pickingSlot)?.icon} Выбери героя для витрины
            </h3>
            <p style={{fontSize:11,color:'var(--text-dim)',margin:'0 0 12px'}}>
              {DISPLAY_SLOTS.find(s=>s.id===pickingSlot)?.desc}
            </p>
            <div className="heroes-grid" style={{maxHeight:'55vh',overflowY:'auto'}}>
              <button className="hero-card" style={{justifyContent:'center',alignItems:'center',minHeight:70}}
                onClick={() => { onAssign(pickingSlot, null); setPickingSlot(null); }}>
                <span style={{fontSize:20}}>✕ Убрать</span>
              </button>
              {[...heroes].sort((a,b) => {
                const slot = DISPLAY_SLOTS.find(s=>s.id===pickingSlot);
                return (b.stats?.[slot?.boost]||0) - (a.stats?.[slot?.boost]||0);
              }).map(h => {
                const slot  = DISPLAY_SLOTS.find(s=>s.id===pickingSlot);
                const boost = Math.floor(((h.stats?.[slot?.boost]||0)/8));
                return (
                  <HeroCard key={h.uid} hero={h}
                    selected={Object.values(displaySlots).includes(h.uid)}
                    onClick={() => { onAssign(pickingSlot, h.uid); setPickingSlot(null); }}
                  />
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
//  ИССЛЕДОВАТЕЛЬСКИЙ ИНСТИТУТ
// ============================================================
export function AmuletsSection({ userId, resources, onUserUpdate, lordLevel }) {
  const [data, setData] = useState(null);
  const [msg, setMsg]   = useState('');

  const load = useCallback(async () => {
    try {
      const d = await api(`/api/amulets/list/${userId}`);
      setData(d);
    } catch (e) { setMsg(e.message); }
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  async function handleUpgrade(amuletId) {
    try {
      const res = await api('/api/amulets/upgrade', { userId, amuletId, lordLevel });
      onUserUpdate(res.user);
      setMsg('✅ Амулет усилен!');
      setTimeout(() => setMsg(''), 1500);
      load();
    } catch (e) { setMsg(e.message); setTimeout(() => setMsg(''), 2500); }
  }

  if (!data) return <p className="empty-text">Загрузка…</p>;

  return (
    <div className="relics-wrap">
      <p className="cds-hint">Амулеты не дают статы — только боевые способности. Занимают общий пул из {data.maxSlots} мест.</p>
      <p className="amulet-slots-count">Занято мест: {data.slotsUsed} / {data.maxSlots}</p>
      {msg && <p className="forge-msg">{msg}</p>}
      <div className="relics-list">
        {(data.amulets || []).map(a => {
          const locked = a.level === 0 && lordLevel < a.unlockLordLevel;
          const noSlots = a.level === 0 && (data.slotsUsed + a.slots > data.maxSlots);
          return (
            <div key={a.id} className={`relic-card ${locked || noSlots ? 'relic-card-locked' : ''}`}>
              <span className="relic-icon">
                <img src={amuletAsset(a.id)} alt="" className="relic-icon__img" onError={(e) => { e.target.style.display = 'none'; }} />
              </span>
              <div className="relic-info">
                <p className="relic-name">
                  {a.name} <span className="institute-tier">Ур.{a.level}/{a.maxLevel}</span>
                  <span className="relic-slot-tag"> · {a.slots} {a.slots===1?'место':'места'}</span>
                </p>
                <p className="relic-desc">{a.level > 0 ? a.desc : 'Ещё не куплен'}</p>
                {a.level >= a.maxLevel && <p className="relic-bonus100">{a.bonusAtMax}</p>}
                {locked && <p className="relic-locked-msg">🔒 Нужен Лорд {a.unlockLordLevel} уровня</p>}
                {!locked && noSlots && <p className="relic-locked-msg">🔒 Не хватает мест ({a.slots} нужно)</p>}
              </div>
              {a.maxed ? (
                <span className="cu-maxed">МАКС</span>
              ) : (
                <button className="btn-tiny" disabled={locked || noSlots || (resources[a.costRes]||0) < a.nextCost}
                  onClick={() => handleUpgrade(a.id)}>
                  <ResourceIcon type={a.costRes} size="xs" /> {fmt(a.nextCost)}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function InstituteSection({ userId, resources, onUserUpdate, researchQueue, onSpeedupResearch, onGoCastleUpgrade }) {
  const [data, setData] = useState(null);
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    try {
      const d = await api(`/api/research/list/${userId}`);
      setData(d);
    } catch (e) { setMsg(e.message); }
  }, [userId]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!researchQueue) load(); }, [researchQueue]); // после завершения — обновить список

  async function handleUpgrade(nodeId) {
    try {
      const res = await api('/api/research/upgrade', { userId, nodeId });
      onUserUpdate(res.user);
      setMsg('✅ Исследование начато!');
      setTimeout(() => setMsg(''), 1500);
      load();
    } catch (e) { setMsg(e.message); setTimeout(() => setMsg(''), 2000); }
  }

  if (!data) return <p className="empty-text">Загрузка…</p>;

  if (!data.unlocked) {
    return (
      <div className="institute-locked">
        <span className="institute-locked-icon">🔬</span>
        <p>Институт откроется на {data.unlockCastleLevel} уровне Замка</p>
        <p className="cds-hint">Улучшайте Замок на главном экране раздела «Замок»</p>
        {onGoCastleUpgrade && (
          <button type="button" className="btn btn-gold institute-locked-btn" onClick={onGoCastleUpgrade}>
            🏰 Улучшить Замок
          </button>
        )}
      </div>
    );
  }


  return (
    <div className="institute-wrap">
      <p className="cds-hint">Постоянные улучшения на всю игру — качаются один раз, работают всегда</p>
      {msg && <p className="forge-msg">{msg}</p>}
      {researchQueue && (
        <QueueTimer
          finishAt={researchQueue.finishAt}
          label={`Исследование: ${data.nodes.find(n=>n.id===researchQueue.nodeId)?.name || researchQueue.nodeId}`}
          onSpeedup={onSpeedupResearch}
          resources={resources}
        />
      )}
      {(data.categories || []).map(cat => {
        const nodesInCat = (data.nodes || []).filter(n => n.category === cat.id);
        if (!nodesInCat.length) return null;
        return (
          <div key={cat.id} className="institute-category">
            <h4 className="institute-category-title">{cat.icon} {cat.name}</h4>
            <div className="institute-list">
              {nodesInCat.map(node => (
                <div key={node.id} className="institute-card">
                  <span className="institute-icon">{node.icon}</span>
                  <div className="institute-info">
                    <p className="institute-name">{node.name} <span className="institute-tier">{node.tier}/{node.maxTier}</span></p>
                    <p className="institute-desc">{node.desc}</p>
                    <p className="institute-effect">Сейчас: +{Math.round(node.currentEffect*100)}%</p>
                  </div>
                  {node.maxed ? (
                    <span className="cu-maxed">МАКС</span>
                  ) : (
                    <button
                      className="btn-tiny"
                      disabled={!!researchQueue || (resources[node.costRes]||0) < node.nextCost}
                      onClick={() => handleUpgrade(node.id)}
                    >
                      <ResourceIcon type={node.costRes} size="xs" /> {fmt(node.nextCost)}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function CastleRoomShell({ titleImg, title, bg, roomKey, onBack, helpId, helpTitle, helpChildren, children }) {
  return (
    <div className={`castle-room${roomKey ? ` castle-room--${roomKey}` : ''}`}>
      <div className="castle-room__bg" style={layeredSceneBgStyle(bg)} aria-hidden />
      {roomKey && <TorchFlames preset={roomKey} className="torch-flames--room" />}
      <div className="castle-room__overlay" aria-hidden />
      <div className="castle-room__content">
        <button type="button" className="castle-room__back" onClick={onBack}>‹ Назад в замок</button>
        {title && (
          <TabTitleRow titleImg={titleImg} title={title} helpId={helpId} helpTitle={helpTitle || title}>
            {helpChildren}
          </TabTitleRow>
        )}
        <div className="castle-room__panel">{children}</div>
      </div>
    </div>
  );
}

export function CastleTreasuryPanel({ treasury, resources, userId, onUserUpdate, onError, castleInvestment }) {
  const [busy, setBusy] = useState(false);
  const [batch, setBatch] = useState(2000);

  if (!treasury) return null;

  async function donate(resType) {
    if (busy) return;
    const amount = Math.floor(batch);
    const have = resources?.[resType] || 0;
    if (amount < treasury.minBatch || have < amount) return;
    setBusy(true);
    try {
      const data = await api('/api/castle/donate', { userId, resType, amount });
      onUserUpdate(data.user);
    } catch (e) {
      onError?.(e);
    }
    setBusy(false);
  }

  async function claimMilestone(milestoneId) {
    if (busy) return;
    setBusy(true);
    try {
      const data = await api('/api/castle/treasury/claim', { userId, milestoneId });
      onUserUpdate(data.user);
    } catch (e) {
      onError?.(e);
    }
    setBusy(false);
  }

  return (
    <div className="castle-treasury-card">
      <div className="castle-treasury-card__head">
        <h3 className="castle-treasury-card__title">🏛️ Казна альянса</h3>
        <span className="castle-treasury-card__pts">{treasury.points} очк. / нед.</span>
      </div>
      <p className="castle-treasury-card__hint">
        Пожертвуй излишки дерева и камня — очки казны, опыт лорда и недельные награды. При переполнении склада часть пассивного дохода автоматически уходит в казну. Лимит {fmt(treasury.dailyCap)} в день на ресурс.
      </p>
      <div className="castle-treasury-card__batch">
        <label className="castle-treasury-card__batch-label">Партия</label>
        <input
          type="range"
          min={treasury.minBatch}
          max={10000}
          step={500}
          value={Math.min(batch, 10000)}
          onChange={(e) => setBatch(Number(e.target.value))}
        />
        <span>{fmt(batch)}</span>
      </div>
      <div className="castle-treasury-card__actions">
        <button type="button" className="btn-tiny" disabled={busy || (resources?.wood || 0) < batch} onClick={() => donate('wood')}>
          <ResourceIcon type="wood" size="xs" /> {fmt(batch)}
        </button>
        <button type="button" className="btn-tiny" disabled={busy || (resources?.stone || 0) < batch} onClick={() => donate('stone')}>
          <ResourceIcon type="stone" size="xs" /> {fmt(batch)}
        </button>
      </div>
      {castleInvestment && (
        <div className="castle-treasury-card__invest">
          {castleInvestment.active ? (
            <span>📈 Инвестиция: +{Math.round((castleInvestment.bonus || 0) * 1000) / 10}% дохода · {Math.ceil((castleInvestment.msRemaining || 0) / 3600000)}ч</span>
          ) : (
            <button type="button" className="btn-tiny" disabled={busy || (resources?.gold || 0) < (castleInvestment.costGold || 4000)}
              onClick={async () => {
                setBusy(true);
                try {
                  const data = await api('/api/castle/invest', { userId });
                  onUserUpdate(data.user);
                } catch (e) { onError?.(e); }
                setBusy(false);
              }}>
              Инвестировать {fmt(castleInvestment.costGold || 4000)}<ResourceIcon type="gold" size="xs" /> → +{Math.round((castleInvestment.bonus || 0.0125) * 1000) / 10}% дохода на 24ч
            </button>
          )}
        </div>
      )}
      <div className="castle-treasury-card__milestones">
        {treasury.milestones?.map((m) => (
          <div key={m.id} className={`castle-treasury-milestone ${m.claimed ? 'castle-treasury-milestone--claimed' : ''}`}>
            <span className="castle-treasury-milestone__pts">{m.points} очк.</span>
            <span className="castle-treasury-milestone__reward">
              <ResourceRewardLine reward={m.reward} fmt={fmt} iconSize="xs" />
              {m.reward.heroDust ? `${m.reward.heroDust} пыли` : ''}
            </span>
            {m.claimable && (
              <button type="button" className="btn-tiny castle-treasury-milestone__claim" disabled={busy} onClick={() => claimMilestone(m.id)}>
                Забрать
              </button>
            )}
            {m.claimed && <span className="castle-treasury-milestone__done">✓</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

export function CastleHubTab({
  onOpenRoom,
  onNavigate,
  onStartExpedition,
  onClaimExpedition,
  expedition,
  expeditionTimeLeft,
  castleLevel,
  resources,
  onCastleUpgrade,
  constructionQueue,
}) {
  const castleUpgradeCost = castleUpgradeCostDisplay(castleLevel);
  const castleMaxed = (castleLevel || 1) >= 5;

  function openRoom(room) {
    if (room.navigate) {
      onNavigate(room.navigate);
      return;
    }
    onOpenRoom(room.key);
  }

  return (
    <div className="castle-hub-tab">
      <div className="castle-hub-tab__bg" aria-hidden />
      <Suspense fallback={null}>
        <LazyHomeHubAtmosphere className="home-hub-atmosphere--tab" />
      </Suspense>
      <div className="castle-hub-tab__overlay" aria-hidden />
      <div className="castle-hub-tab__content">
        <TabTitleRow titleImg={TAB_ICONS.castle} title="Замок" helpId="tabs.castle" />

        <div className="castle-level-card">
          <div className="castle-level-left">
            <span className="castle-level-icon-wrap">
              <NavIcon src={TAB_ICONS.castle} alt="" className="castle-level-icon-img" />
            </span>
            <div>
              <p className="castle-level-title">Замок {castleLevel || 1} уровня</p>
              <p className="castle-level-sub">Открывает новые улучшения зданий и Витрины</p>
            </div>
          </div>
          {castleMaxed ? (
            <span className="cu-maxed">МАКС</span>
          ) : constructionQueue?.type === 'castle' ? null : (
            <button
              className="btn-tiny castle-level-upgrade-btn"
              disabled={!!constructionQueue || (resources.gold || 0) < castleUpgradeCost}
              onClick={onCastleUpgrade}
            >
              Улучшить · <ResourceIcon type="gold" size="xs" /> {fmt(castleUpgradeCost)}
            </button>
          )}
        </div>

        {expedition.active ? (
          <div className={`castle-expedition-bar ${expedition.ready ? 'ced-ready' : ''}`}>
            <span>🚩 Поход героев</span>
            {expedition.ready
              ? <button className="btn-tiny expedition-claim-btn" type="button" onClick={onClaimExpedition}>
                  <img src="/images/ui/hub/hub-claim-rewards.webp" alt="" />
                  Забрать награду
                </button>
              : <span className="ced-timer">⏱ {expeditionTimeLeft}</span>}
          </div>
        ) : (
          <button type="button" className="castle-expedition-start" onClick={onStartExpedition}>
            🚩 Отправить героев в поход
          </button>
        )}

        <div className="castle-rooms-grid">
          {CASTLE_ROOMS.map((room) => {
            const locked = (room.unlockCastleLevel || 1) > (castleLevel || 1);
            return (
            <button
              key={room.key}
              type="button"
              className={`castle-room-card ${locked ? 'castle-room-card--locked' : ''}`}
              onClick={() => !locked && openRoom(room)}
              disabled={locked}
            >
              <span className="castle-room-card__icon-wrap">
                <NavIcon src={room.img} alt="" className="castle-room-card__icon" />
              </span>
              <span className="castle-room-card__label">
                {locked ? `🔒 ${room.label} · Замок ${room.unlockCastleLevel}` : room.label}
              </span>
            </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function AltarSummonButton({ count, resources, onSummon, busy }) {
  const costs = count === 10 ? SUMMON_COST.multi : SUMMON_COST.single;
  const cards = resources?.summonCards || 0;
  const crystals = resources?.crystals || 0;
  const useCards = cards >= costs.cards;
  const canAfford = useCards ? true : crystals >= costs.crystals;
  const label = count === 10 ? 'Призвать ×10' : 'Призвать';
  const disabled = busy || !canAfford;
  const hint = disabled ? altarSummonDisabledReason({ busy, canAfford, count }) : null;

  return (
    <div className="altar-summon-btn-wrap">
      <GameButton
        type="button"
        className={`altar-summon-btn ${count === 10 ? 'altar-summon-btn--multi' : ''} ${!canAfford ? 'altar-summon-btn--disabled' : ''}`}
        disabled={disabled}
        loading={busy}
        debounceMs={600}
        onClick={() => onSummon(count)}
      >
        <span className="altar-summon-btn__label">{label}</span>
        <span className="altar-summon-btn__cost">
          {useCards ? (
            <>
              <img src={RES_ICON_PATHS.summonCards} alt="" className="altar-summon-btn__icon" />
              <span>{cards}/{costs.cards}</span>
            </>
          ) : (
            <>
              <ResourceIcon type="crystals" size="sm" className="altar-summon-btn__gem" />
              <span>{crystals}/{costs.crystals}</span>
            </>
          )}
        </span>
      </GameButton>
      <DisabledCtaHint reason={hint} />
    </div>
  );
}

export function AltarGoldSummonButton({ count, resources, onSummon, busy }) {
  const cost = count === 10 ? GOLD_SUMMON_COST.multi : GOLD_SUMMON_COST.single;
  const gold = resources?.gold || 0;
  const canAfford = gold >= cost;
  const label = count === 10 ? 'Призвать ×10' : 'Призвать';
  const disabled = busy || !canAfford;
  const hint = disabled ? altarGoldSummonDisabledReason({ busy, canAfford, count }) : null;

  return (
    <div className="altar-summon-btn-wrap">
      <GameButton
        type="button"
        className={`altar-summon-btn altar-summon-btn--gold ${count === 10 ? 'altar-summon-btn--multi' : ''} ${!canAfford ? 'altar-summon-btn--disabled' : ''}`}
        disabled={disabled}
        loading={busy}
        debounceMs={600}
        onClick={() => onSummon(count)}
      >
        <span className="altar-summon-btn__label">{label}</span>
        <span className="altar-summon-btn__cost">
          <NavIcon src={RES_ICON_PATHS.gold} alt="" className="altar-summon-btn__icon" />
          <span>{fmt(gold)}/{fmt(cost)}</span>
        </span>
      </GameButton>
      <DisabledCtaHint reason={hint} />
    </div>
  );
}

const ALTAR_BANNERS = ['crystal', 'gold'];

export function AltarPanel({ onSummon, onGoldSummon, onBack, lastPulls, onDismissPulls, resources, summonPity = 0, heroes = [] }) {
  const [altarTab, setAltarTab] = useState('summon');
  const [summonBanner, setSummonBanner] = useState('crystal');
  const [busy, setBusy] = useState(false);
  const [summonError, setSummonError] = useState('');
  const touchStartX = useRef(null);
  const bannerIdx = ALTAR_BANNERS.indexOf(summonBanner);

  function goToBanner(idx) {
    if (idx < 0 || idx >= ALTAR_BANNERS.length) return;
    setSummonBanner(ALTAR_BANNERS[idx]);
  }
  function handleTouchStart(e) { touchStartX.current = e.touches[0].clientX; }
  function handleTouchEnd(e) {
    if (touchStartX.current == null) return;
    const dx = e.changedTouches[0].clientX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(dx) < 40) return;
    goToBanner(dx < 0 ? bannerIdx + 1 : bannerIdx - 1);
  }
  const ownedTemplateIds = useMemo(() => new Set((heroes || []).map((h) => h.templateId)), [heroes]);
  const pityLeft = Math.max(0, SUMMON_PITY_MAX - (summonPity % SUMMON_PITY_MAX));
  const pityPct = Math.min(100, Math.round(((summonPity % SUMMON_PITY_MAX) / SUMMON_PITY_MAX) * 100));

  async function handleSummon(count) {
    setBusy(true);
    setSummonError('');
    try {
      await onSummon(count);
    } catch (e) {
      setSummonError(e?.message || 'Не удалось выполнить призыв.');
    } finally {
      setBusy(false);
    }
  }

  async function handleGoldSummon(count) {
    setBusy(true);
    setSummonError('');
    try {
      await onGoldSummon(count);
    } catch (e) {
      setSummonError(e?.message || 'Не удалось выполнить призыв.');
    } finally {
      setBusy(false);
    }
  }

  if (lastPulls && lastPulls.length > 0) {
    return (
      <div className="altar-screen altar-screen--reveal" data-testid="altar-panel">
        <SummonReveal pulls={lastPulls} title="Результат призыва" onDone={onDismissPulls}
          onAgain={() => (summonBanner === 'gold' ? handleGoldSummon(lastPulls.length) : handleSummon(lastPulls.length))} />
      </div>
    );
  }

  return (
    <div className="altar-screen" data-testid="altar-panel">
      <div className="altar-screen__backdrop" aria-hidden="true">
        <TorchFlames preset="altar" />
      </div>

      <div className="altar-screen__content">
        <div className="altar-screen__header">
          <button type="button" className="altar-screen__back" onClick={onBack}>‹</button>
          <h2 className="altar-screen__title">Призыв</h2>
          <div className="altar-screen__wallet">
            <div className="altar-wallet-chip" title="Карты призыва">
              <img src={RES_ICON_PATHS.summonCards} alt="" />
              <span>{resources?.summonCards || 0}</span>
            </div>
            <div className="altar-wallet-chip" title="Алмазы">
              <img src={RES_ICON_PATHS.crystals} alt="" onError={(e) => { e.target.outerHTML = '💎'; }} />
              <span>{resources?.crystals || 0}</span>
            </div>
          </div>
          <HelpButton helpId="tabs.altar" title="Алтарь — призыв героев" className="help-btn--on-dark" />
        </div>

        <div className="altar-tabs altar-tabs--compact">
          <button type="button" className={`altar-tab-btn altar-tab-btn--img ${altarTab === 'summon' ? 'altar-tab-active' : ''}`}
            onClick={() => setAltarTab('summon')}>
            <NavIcon src={TAB_ICONS.altar} alt="" className="altar-tab-btn__icon" />
            <span>Призыв</span>
          </button>
          <button type="button" className={`altar-tab-btn altar-tab-btn--img ${altarTab === 'codex' ? 'altar-tab-active' : ''}`}
            onClick={() => setAltarTab('codex')}>
            <NavIcon src={uiAsset('/images/ui/heroes-codex-book.png')} alt="" className="altar-tab-btn__icon" />
            <span>Сборник</span>
          </button>
        </div>

        {altarTab === 'summon' ? (
          <div className="altar-banner" onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd}>
            <div className="altar-banner-pager">
              <button type="button" className="altar-banner-pager__arrow" disabled={bannerIdx === 0} onClick={() => goToBanner(bannerIdx - 1)} aria-label="Предыдущий баннер">‹</button>
              <div className="altar-banner-pager__title">
                <span>{summonBanner === 'gold' ? 'Золотой алтарь' : 'Алтарь кристаллов'}</span>
                <div className="altar-banner-pager__dots">
                  {ALTAR_BANNERS.map((b, i) => (
                    <span key={b} className={`altar-banner-pager__dot ${i === bannerIdx ? 'altar-banner-pager__dot--active' : ''}`} />
                  ))}
                </div>
              </div>
              <button type="button" className="altar-banner-pager__arrow" disabled={bannerIdx === ALTAR_BANNERS.length - 1} onClick={() => goToBanner(bannerIdx + 1)} aria-label="Следующий баннер">›</button>
            </div>

            {summonBanner === 'crystal' ? (
              <>
                <div className="altar-portrait">
                  <div className="altar-portrait__frame">
                    <img src={ALTAR_CRYSTAL_PORTRAIT} alt="Widow Matriarch, Abyssal Crown Leviathan и First Blood Matriarch у кристального алтаря" className="altar-portrait__img" draggable={false} />
                    <div className="altar-portrait__shine" aria-hidden="true" />
                  </div>
                </div>

                <div className="altar-pity">
                  <div className="altar-pity__bar">
                    <div className="altar-pity__fill" style={{ width: `${Math.max(pityPct, pityPct > 0 ? 3 : 0)}%` }} />
                    <span className="altar-pity__chest">🎁</span>
                  </div>
                  <span className="altar-pity__label">{summonPity % SUMMON_PITY_MAX}/{SUMMON_PITY_MAX}</span>
                </div>

                <div className="altar-guarantee">
                  <p className="altar-guarantee__main">
                    {pityLeft <= 1
                      ? 'Следующий призыв — гарантированный легендарный герой!'
                      : <>Накоплено <b>{SUMMON_PITY_MAX}</b> призывов — гарантированный легендарный герой</>}
                  </p>
                  {pityLeft > 1 && (
                    <p className="altar-guarantee__sub">
                      Ещё {pityLeft} {pityLeft < 5 ? 'призыва' : 'призывов'} до гарантии
                    </p>
                  )}
                </div>

                <div className="altar-summon-row">
                  <AltarSummonButton count={1} resources={resources} onSummon={handleSummon} busy={busy} />
                  <AltarSummonButton count={10} resources={resources} onSummon={handleSummon} busy={busy} />
                </div>
              </>
            ) : (
              <>
                <div className="altar-portrait altar-portrait--gold">
                  <div className="altar-portrait__frame altar-portrait__frame--gold">
                    <img src={ALTAR_GOLD_PORTRAIT} alt="Герои золотого алтаря" className="altar-portrait__img" draggable={false} />
                    <div className="altar-portrait__shine" aria-hidden="true" />
                  </div>
                </div>

                <div className="altar-guarantee">
                  <p className="altar-guarantee__main">
                    Призыв за золото — макс. редкость <b>Эпик</b>
                  </p>
                  <p className="altar-guarantee__sub">Шанс эпического героя: 3%</p>
                </div>

                <div className="altar-summon-row">
                  <AltarGoldSummonButton count={1} resources={resources} onSummon={handleGoldSummon} busy={busy} />
                  <AltarGoldSummonButton count={10} resources={resources} onSummon={handleGoldSummon} busy={busy} />
                </div>
              </>
            )}
            {summonError && <p className="forge-msg">{summonError}</p>}
          </div>
        ) : (
          <div className="altar-codex-wrap">
            <Suspense fallback={<p className="empty-text">Загружаем сборник…</p>}>
              <HeroCodex ownedTemplateIds={ownedTemplateIds} />
            </Suspense>
          </div>
        )}
      </div>
    </div>
  );
}

