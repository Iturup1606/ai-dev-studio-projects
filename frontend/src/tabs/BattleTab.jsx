import React, { useState, useEffect, useCallback, useMemo, useRef, lazy, Suspense } from 'react';
import { heroStarsText } from '../utils/heroStars';
import { createPortal } from 'react-dom';
import { ElementBadge } from '../components/ElementIcon';
import { useI18n } from '../i18n';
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
import ResourceRewardLine from '../components/ResourceRewardLine';
import BattleEnergyBadge, { formatLeft, useCountdown } from '../components/BattleEnergyBadge';
import PvpSeasonPanel from '../components/PvpSeasonPanel';
import ArenaBattleView, { canRenderInArena, warmArenaEngine, prefersArenaEngine, useArenaEngineReady } from '../components/ArenaBattleView';
import PvpOpponentList from '../components/PvpOpponentList';
import DisabledCtaHint, {
  pveFightDisabledReason,
  towerFightDisabledReason,
  squadMiningReason,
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
import { heroDisplayName } from '../utils/heroName';
import ArenaHeroCard from '../components/ArenaHeroCard';
import { skillStatChips, formatSkillStatsLine } from '../utils/skillStats';
import {
  EXPERTISE_MAX_PER_STAT, EXPERTISE_STAT_ORDER, expertiseCostFor,
  expertiseStatMeta, formatExpertiseCost, expertiseResetCrystalCost,
} from '../utils/expertiseConfig';
import WalletConnectChip from '../components/WalletConnectChip';
import TabTitleRow from '../components/TabTitleRow';
import {
  fmt,
  fmtIncPerSec,
  ECON_SCALE as ECON_SCALE_UI,
  buildResourceRows,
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
  squadFromBattleTeam,
  battleTeamFromSquad,
} from '../app/gameUiShared';

const GUILD_BOSS_ART = '/images/alliance/boss/varkhan-battle.webp';

const BattleScene = lazy(() => import('../components/BattleScene'));

/** Локализованное имя сундука по id (бэкенд шлёт name на RU как запасной вариант). */
function chestLabel(t, drop) {
  if (!drop) return '';
  const key = drop.id ? `chest.name.${drop.id}` : null;
  return key && t(key) !== key ? t(key) : (drop.name || '');
}

/** Enemy preview line with rarity (API may send rarity from buildEnemyHeroTeam). */
function formatEnemyPreviewName(enemy, t = null) {
  if (!enemy) return '';
  // nameKey приезжает с бэка (1.8.2) — локализуем, name остаётся фолбэком.
  const displayName = (t && enemy.nameKey) ? t(enemy.nameKey) : enemy.name;
  if (!enemy.rarity) return displayName;
  const rarityKey = normalizeHeroRarity(enemy.rarity);
  const label = t ? t(`ui.rarity.${rarityKey}`) : (RARITY_LABEL[rarityKey] || rarityKey);
  return `${displayName} · ${label}`;
}

function formatEnemyPreviewList(enemies, t = null) {
  return (enemies || []).map((e) => formatEnemyPreviewName(e, t)).join(', ');
}

export function BattleAnimationView(props) {
  const { t } = useI18n();
  // Единый рендер на движке battle-arena (точь-в-точь) — ПО УМОЛЧАНИЮ.
  // Опт-аут (нативный рендер): ?arenaEngine=0 или localStorage aob_arena_engine='0'.
  // Бои с монстрами/боссами без пары в battle-arena сами уходят в фолбэк
  // (canRenderInArena === false).
  if (prefersArenaEngine() && canRenderInArena(props.battleResult)) {
    return (
      <Suspense fallback={<div className="battle-scene battle-scene--loading" aria-busy="true" />}>
        <ArenaBattleView {...props} fmt={fmt} />
      </Suspense>
    );
  }
  return (
    <Suspense fallback={
      <div className="battle-scene battle-scene--loading" aria-busy="true">
        <p className="battle-scene__loading-msg">{t('battle.preparing')}</p>
      </div>
    }>
      <BattleScene
        {...props}
        heroesCatalog={HEROES_CATALOG}
        heroAssets={HERO_LOCAL}
        fmt={fmt}
      />
    </Suspense>
  );
}

export function BattleTeamPanel({ heroes, battleTeam, territorySquads, freeSquads }) {
  const { t } = useI18n();
  const teamHeroes = (battleTeam || []).map((uid) => heroes.find((h) => h.uid === uid) || null).filter(Boolean);
  const slots = squadFromBattleTeam(battleTeam);

  return (
    <div className="arena-hero-picker battle-team-panel">
      <div className="arena-hero-picker__head">
        <span className="arena-hero-picker__title">{t('battle.team.title')}</span>
        <span className="arena-hero-picker__count">{teamHeroes.length}/3</span>
      </div>
      <div className="arena-hero-picker__squad-frame">
        <div className="arena-hero-picker__slots">
          {[0, 1, 2].map((i) => {
            const h = slots[i] ? heroes.find((hero) => hero.uid === slots[i]) : null;
            const local = h ? (HERO_LOCAL[h.templateId] || {}) : {};
            const portrait = h ? heroCodexPortraitSrc(h) : null;
            const portraitStyle = h ? heroCodexPortraitStyle(h.templateId) : undefined;
            const frameClass = h ? heroCodexFrameClass(h) : null;
            return (
              <div
                key={i}
                className={`arena-hero-picker__slot arena-hero-picker__slot--readonly ${h ? `arena-hero-picker__slot--filled arena-hero-picker__slot--${frameClass || 'common'}` : ''}`}
                aria-label={h ? t('battle.team.slotHeroAria', { name: heroDisplayName(t, h), n: i + 1 }) : t('battle.team.slotEmptyAria', { n: i + 1 })}
              >
                {h ? (
                  <>
                    <div className={`arena-hero-picker__portrait${frameClass ? ` arena-hero-picker__portrait--${frameClass}` : ''}`}>
                      {/* 1.9.50: на арене показывалась ЛОРНАЯ пометка (⛰️, 💧,
                          🌑) — она осталась от четырёх стихий и к бою больше
                          не относится. Нужна механическая: именно она даёт
                          синергию отряда из трёх героев одной стихии. */}
                      <ElementBadge element={local.elementKey || h.elementKey} size={11} className="arena-hero-picker__elem-badge" />
                      <img
                        src={portrait}
                        alt={heroDisplayName(t, h)}
                        style={portraitStyle}
                        onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }}
                      />
                    </div>
                    <span className="arena-hero-picker__slot-lvl">{t('common.lvlShort', { n: h.level })}</span>
                  </>
                ) : (
                  <span className="arena-hero-picker__slot-empty">—</span>
                )}
              </div>
            );
          })}
        </div>
      </div>
      {/* Отряд на шахте в бой не идёт — писать «готов к бою» нельзя (1.9.43). */}
      {(territorySquads?.[0] ?? territorySquads?.['0']) ? (
        <p className="arena-hero-picker__hint arena-hero-picker__hint--warn">{squadMiningReason({ territorySquads, freeSquads, t })}</p>
      ) : teamHeroes.length === 0 ? (
        <p className="arena-hero-picker__hint">{t('battle.team.needSquad')}</p>
      ) : teamHeroes.length < 3 ? (
        <p className="arena-hero-picker__hint">{t('battle.team.partialSquad', { n: teamHeroes.length })}</p>
      ) : (
        <p className="arena-hero-picker__hint">{t('battle.team.ready')}</p>
      )}
    </div>
  );
}

// ============================================================
//  АРЕНА — этажи монстров + выбор отряда
// ============================================================

export function MonstersFloorList({ pveTier, energy, onBuyEnergy, selectedFloor, onSelectFloor, renderFloorDetail }) {
  const { t } = useI18n();
  const listRef = useRef(null);
  const [passedExpanded, setPassedExpanded] = useState(false);
  const passedFloor = pveTier || 0;
  const maxUnlocked = passedFloor + 1;
  const listStart = passedExpanded ? 1 : Math.max(1, maxUnlocked - 8);
  const listEnd = Math.max(listStart + PVE_FLOOR_VISIBLE - 1, maxUnlocked + 12);
  const floors = Array.from({ length: listEnd - listStart + 1 }, (_, i) => listStart + i);
  const hasPassedBlock = passedFloor > 0 && !passedExpanded && listStart > 1;

  useEffect(() => {
    if (selectedFloor) return;
    const root = listRef.current;
    if (!root) return;
    const row = root.querySelector(`[data-floor="${maxUnlocked}"]`);
    row?.scrollIntoView({ block: 'nearest', behavior: 'auto' });
  }, [maxUnlocked, passedExpanded, listStart, selectedFloor]);

  function renderFloorRow(floor) {
    const isDone = floor <= passedFloor;
    const isCurrent = floor === maxUnlocked;
    const isLocked = floor > maxUnlocked;
    const isBoss = floor % 10 === 0;
    const preview = floorPreviewImage(floor);
    return (
      <button
        key={floor}
        type="button"
        data-floor={floor}
        className={[
          'tower-floor-row',
          'monsters-floor-row',
          isDone ? 'tower-floor-done' : '',
          isCurrent ? 'tower-floor-next' : '',
          isLocked ? 'tower-floor-locked' : '',
          isBoss ? 'tower-floor-boss' : '',
          selectedFloor === floor ? 'tower-floor-selected' : '',
        ].filter(Boolean).join(' ')}
        disabled={isLocked}
        onClick={() => onSelectFloor(floor)}
      >
        <span className="monsters-floor-row__left">
          <span className="monsters-floor-row__thumb">
            <img src={preview} alt="" onError={(e) => { e.target.src = TAB_ICONS.monsters; }} />
            {isBoss && <span className="monsters-floor-row__boss-badge">{t('battle.bossBadge')}</span>}
          </span>
          <span className="tower-floor-num">
            {t('hub.floor', { n: floor })}
          </span>
        </span>
        <span className="monsters-floor-row__status">
          {isDone && <span className="tower-floor-tag">{t('battle.floorPassed')}</span>}
          {isCurrent && <span className="tower-floor-tag tower-floor-tag-next">{t('battle.floorCurrent')}</span>}
          {isLocked && <span className="tower-floor-tag">🔒</span>}
        </span>
      </button>
    );
  }

  return (
    <div className={`monsters-floor-panel${selectedFloor ? ' monsters-floor-panel--fight-open' : ''}`}>
      <div className="battle-floor-banner battle-floor-banner--monsters">
        <span className="battle-floor-banner__icon-wrap">
          <img className="dungeon-boss-tab-art" src={GUILD_BOSS_ART} alt={t('battle.varkhanAlt')} />
        </span>
        <div className="battle-floor-banner__body">
          <p className="battle-floor-banner__title">{t('battle.dungeon.progress', { n: passedFloor })}</p>
          <p className="battle-floor-banner__sub">
            {t('battle.dungeon.next', { n: maxUnlocked })}{maxUnlocked % 10 === 0 ? t('battle.bossSuffix') : ''}
          </p>
        </div>
        <BattleEnergyBadge energy={energy} onBuy={onBuyEnergy} />
      </div>

      <div
        className={`tower-floor-list monsters-floor-list${selectedFloor ? ' tower-floor-list--docked' : ''}`}
        ref={listRef}
      >
        {hasPassedBlock && (
          <button
            type="button"
            className="monsters-floor-collapsed"
            onClick={() => setPassedExpanded(true)}
          >
            <span className="monsters-floor-collapsed__label">{t('battle.floorsCollapsed', { n: passedFloor })}</span>
            <span className="monsters-floor-collapsed__hint">{t('battle.showPassed')}</span>
          </button>
        )}
        {passedExpanded && passedFloor > 0 && (
          <button
            type="button"
            className="monsters-floor-collapsed monsters-floor-collapsed--open"
            onClick={() => setPassedExpanded(false)}
          >
            <span className="monsters-floor-collapsed__label">{t('battle.collapseFloors', { n: passedFloor })}</span>
          </button>
        )}
        {floors.map(renderFloorRow)}
      </div>

      {selectedFloor && typeof document !== 'undefined' && createPortal(
        <div className="floor-fight-dock" role="region" aria-label={t('battle.fightFloorAria', { n: selectedFloor })}>
          {renderFloorDetail?.(selectedFloor)}
        </div>,
        document.body,
      )}
    </div>
  );
}

export function BattleModeSwitcher({ battleMode, onChange, towerFloor = 0, pveTier = 0, lordLevel = 1, compact = false }) {
  const { t } = useI18n();
  const towerLordLocked = (lordLevel || 1) < 2;
  const pvpLordLocked = (lordLevel || 1) < 6;
  return (
    <div className={`battle-mode-tabs battle-mode-tabs--scroll${compact ? ' battle-mode-tabs--compact' : ''}`}>
      <button type="button" className={`battle-mode-tab ${battleMode === 'monsters' ? 'battle-mode-tab--active' : ''}`} onClick={() => onChange('monsters')}>
        <span className="battle-mode-tab__icon-wrap"><img className="dungeon-boss-tab-art" src={GUILD_BOSS_ART} alt={t('battle.varkhanAlt')} /></span>
        <span className="battle-mode-tab__label">{t('battle.mode.dungeon')}</span>
        {!compact && <span className="battle-mode-tab__sub">{t('battle.mode.floorShort', { n: (pveTier || 0) + 1 })}</span>}
      </button>
      <button type="button" className={`battle-mode-tab ${battleMode === 'pvp' ? 'battle-mode-tab--active' : ''}${pvpLordLocked ? ' battle-mode-tab--locked' : ''}`} onClick={() => { if (!pvpLordLocked) onChange('pvp'); }}>
        <span className="battle-mode-tab__icon-wrap"><NavIcon src={TAB_ICONS.battle} alt="" /></span>
        <span className="battle-mode-tab__label">{t('battle.mode.pvp')}</span>
        {!compact && pvpLordLocked && (
          <span className="battle-mode-tab__sub">🔒 {t('battle.pvp.lordLockedShort', { level: 6 })}</span>
        )}
      </button>
      <button type="button" className={`battle-mode-tab ${battleMode === 'world' ? 'battle-mode-tab--active' : ''}`} onClick={() => onChange('world')}>
        <span className="battle-mode-tab__icon-wrap"><NavIcon src={TAB_ICONS.map} alt="" /></span>
        <span className="battle-mode-tab__label">{t('battle.mode.map')}</span>
      </button>
      <button type="button" className={`battle-mode-tab ${battleMode === 'tower' ? 'battle-mode-tab--active' : ''}`} onClick={() => onChange('tower')}>
        <span className="battle-mode-tab__icon-wrap"><NavIcon src={TAB_ICONS.tower} alt="" /></span>
        <span className="battle-mode-tab__label">{t('battle.mode.tower')}</span>
        {!compact && (
          <span className="battle-mode-tab__sub">
            {towerLordLocked ? `🔒 ${t('battle.tower.lordLockedShort', { level: 2 })}` : t('battle.mode.floorShort', { n: towerFloor + 1 })}
          </span>
        )}
      </button>
    </div>
  );
}

// История боёв арены: кого атаковал / кто атаковал меня.
//
// 2.0.2: вместо строки «победил X» — карточка отчёта: составы обеих сторон с
// портретами, звёздами и силой, исход между ними. Сервер кладёт в запись снимок
// команд на момент боя (pvp-history.js), поэтому отчёт остаётся отчётом о ТОМ
// бою, даже если состав с тех пор поменялся.

/** Портрет бойца в карточке отчёта: рамка по редкости, звёзды, сила снизу. */
function ReportHero({ hero, t }) {
  if (!hero) return <span className="pvp-report__hero pvp-report__hero--empty" aria-hidden />;
  const name = heroDisplayName(t, hero);
  const rarity = (hero.rarity || 'common').toLowerCase();
  return (
    <span className={`pvp-report__hero pvp-report__hero--${rarity}`} title={name}>
      <img
        className="pvp-report__portrait"
        src={heroThumbSrc(hero.templateId)}
        alt=""
        loading="lazy"
        onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }}
      />
      {hero.stars > 0 && (
        <span className="pvp-report__stars">{heroStarsText(hero.stars)}</span>
      )}
      {hero.power > 0 && <span className="pvp-report__power">{fmt(hero.power)}</span>}
    </span>
  );
}

/** Сумма силы отряда — фолбэк для записей, сделанных до появления myPower. */
function teamPowerOf(team) {
  return (team || []).reduce((sum, h) => sum + (Number(h?.power) || 0), 0);
}

/** Состав стороны построчно — раскрывается по нажатию на запись. */
function ReportRoster({ title, team, t }) {
  const members = (team || []).filter(Boolean);
  if (!members.length) return null;
  return (
    <div className="pvp-report__roster">
      <p className="pvp-report__roster-title">{title}</p>
      {members.map((h, i) => (
        <span key={i} className="pvp-report__member">
          <span className="pvp-report__member-name">{heroDisplayName(t, h)}</span>
          {h.stars > 0 && (
            <span className="pvp-report__member-stars">{heroStarsText(h.stars)}</span>
          )}
          {h.power > 0 && <span className="pvp-report__member-power">{fmt(h.power)}</span>}
        </span>
      ))}
    </div>
  );
}

export function PvpHistoryPanel({ pvpLog, t }) {
  const [tab, setTab] = useState('attack'); // 'attack' | 'defense'
  // Раскрыта одна запись за раз: список длинный, а развёрнутых подряд читать
  // невозможно — они перестают отличаться друг от друга.
  const [openKey, setOpenKey] = useState(null);
  const log = Array.isArray(pvpLog) ? pvpLog : [];
  const rows = log.filter((e) => e.dir === tab);

  const fmtAgo = (ts) => {
    const s = Math.max(0, Math.floor((Date.now() - (ts || 0)) / 1000));
    if (s < 60) return t('pvpHistory.now');
    const m = Math.floor(s / 60);
    if (m < 60) return t('pvpHistory.minAgo', { n: m });
    const h = Math.floor(m / 60);
    if (h < 24) return t('pvpHistory.hourAgo', { n: h });
    return t('pvpHistory.dayAgo', { n: Math.floor(h / 24) });
  };

  return (
    <div className="pvp-history">
      <div className="pvp-history__tabs">
        <button type="button" className={`pvp-history__tab ${tab === 'attack' ? 'pvp-history__tab--active' : ''}`} onClick={() => setTab('attack')}>
          {t('pvpHistory.attacks')}
        </button>
        <button type="button" className={`pvp-history__tab ${tab === 'defense' ? 'pvp-history__tab--active' : ''}`} onClick={() => setTab('defense')}>
          {t('pvpHistory.defenses')}
        </button>
      </div>
      {rows.length === 0 ? (
        <p className="pvp-history__empty">{t('pvpHistory.empty')}</p>
      ) : (
        <ul className="pvp-report-list">
          {rows.map((e, i) => {
            const my = Array.isArray(e.myTeam) ? e.myTeam : [];
            const foe = Array.isArray(e.foeTeam) ? e.foeTeam : [];
            // Старые записи (до 2.0.2) составов не знают — для них остаётся
            // прежняя строка, иначе история обрывалась бы на дате обновления.
            const hasTeams = my.length > 0 || foe.length > 0;
            const key = `${e.ts}-${i}`;
            const isOpen = openKey === key;
            const meFirst = tab === 'attack';
            return (
              <li key={i} className={`pvp-report ${e.won ? 'pvp-report--win' : 'pvp-report--loss'}`}>
                <button
                  type="button"
                  className="pvp-report__open"
                  aria-expanded={isOpen}
                  onClick={() => setOpenKey(isOpen ? null : key)}
                >
                  <div className="pvp-report__head">
                    <span className="pvp-report__who">
                      {meFirst ? t('pvpHistory.you') : e.name}
                    </span>
                    <span className="pvp-report__vs" aria-hidden>⚔</span>
                    <span className="pvp-report__who pvp-report__who--foe">
                      {meFirst ? e.name : t('pvpHistory.you')}
                    </span>
                    <span className="pvp-report__ago">{fmtAgo(e.ts)}</span>
                    <span className="pvp-report__chevron" aria-hidden>{isOpen ? '▲' : '▼'}</span>
                  </div>

                  {hasTeams ? (
                    <div className="pvp-report__body">
                      <div className="pvp-report__side">
                        {[0, 1, 2].map((n) => <ReportHero key={n} hero={my[n]} t={t} />)}
                      </div>
                      <div className="pvp-report__verdict">
                        <b>{e.won ? t('pvpHistory.win') : t('pvpHistory.lose')}</b>
                        {typeof e.ratingDelta === 'number' && e.ratingDelta !== 0 && (
                          <span className={`pvp-report__rt ${e.ratingDelta > 0 ? 'is-up' : 'is-down'}`}>
                            {e.ratingDelta > 0 ? '+' : ''}{e.ratingDelta}
                          </span>
                        )}
                      </div>
                      <div className="pvp-report__side pvp-report__side--foe">
                        {[0, 1, 2].map((n) => <ReportHero key={n} hero={foe[n]} t={t} />)}
                      </div>
                    </div>
                  ) : (
                    <p className="pvp-report__legacy">
                      {meFirst
                        ? t(e.won ? 'pvpHistory.attackWin' : 'pvpHistory.attackLoss', { name: e.name })
                        : t(e.won ? 'pvpHistory.defenseWin' : 'pvpHistory.defenseLoss', { name: e.name })}
                    </p>
                  )}
                </button>

                {isOpen && hasTeams && (
                  <div className="pvp-report__details">
                    <div className="pvp-report__totals">
                      <span>{t('pvpHistory.yourPower', { n: fmt(e.myPower || teamPowerOf(my)) })}</span>
                      <span className="pvp-report__totals-mid">{t('pvpHistory.vs')}</span>
                      <span>{t('pvpHistory.foePower', { n: fmt(e.foePower || teamPowerOf(foe)) })}</span>
                    </div>
                    <ReportRoster title={t('pvpHistory.yourSquad')} team={my} t={t} />
                    <ReportRoster title={t('pvpHistory.foeSquad', { name: e.name })} team={foe} t={t} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export default function BattleTab({
  heroes, userId, pveTier, onPve, onPvp, myPower,
  battleResult, battleMeta, battleChestDrop, battleBossChestDrop, battleReward, battleIsNewFloor, pvpOutcome,
  battleCombatReport, battleTeamSnapshot,
  opponentName,
  onResetResult,
  arenaEnergy, arenaEnergyMax, msUntilNextArenaEnergy, pvpLog,
  dungeonEnergy, towerEnergy, onBuyBattles,
  battleTeam, season, seasonFinale, onUserUpdate, squads, squadPowers, defenseSquad, territorySquads, freeSquads,
  mapProgress, mapWorldUnlock, mapDailyAttempts, onMapBattle, mapBattleResult, mapBattleMeta, onResetMapBattle,
  towerFloor, onTowerFight, towerResult, onResetTowerResult,
  towerFightError, onClearTowerFightError,
  battleMode, onBattleModeChange,
  // Уход к героям с экрана поражения: «усилить отряд» — единственное действие,
  // которое меняет исход следующей попытки.
  onNavigateHeroes,
  lordLevel = 1,
  fightBusy = false,
}) {
  const { t } = useI18n();
  const selected = battleTeam || [];
  const setBattleMode = onBattleModeChange;
  const [focusTarget, setFocusTarget] = useState(null);
  const [pvePreview, setPvePreview] = useState(null);
  const [pvePreviewError, setPvePreviewError] = useState('');
  const [pvePreviewRetry, setPvePreviewRetry] = useState(0);
  const passedFloor = pveTier || 0;
  const maxUnlocked = passedFloor + 1;
  const [selectedFloor, setSelectedFloor] = useState(null);
  // Авто-переход к следующему бою по кнопке «дальше»: не возвращаемся к экрану
  // выбора этажа, а сразу запускаем следующий этаж, как только подгрузился его
  // preview. Пока идёт подготовка — показываем лоадер, а не список этажей.
  const [autoAdvance, setAutoAdvance] = useState(false);

  useEffect(() => {
    if (battleMode !== 'monsters') {
      setSelectedFloor(null);
    }
  }, [battleMode]);

  const handleSelectFloor = useCallback((floor) => {
    setSelectedFloor(floor);
  }, []);

  useEffect(() => {
    if (!userId || battleResult || battleMode !== 'monsters' || !selectedFloor) return;
    let ignore = false;
    setPvePreview(null);
    setPvePreviewError('');
    api('/api/battle/pve-preview', { userId, floor: selectedFloor })
      .then((preview) => { if (!ignore) setPvePreview(preview); })
      .catch((error) => {
        if (ignore) return;
        setPvePreview(null);
        setPvePreviewError(error?.message || t('battle.err.enemyLoad'));
      });
    return () => { ignore = true; };
  }, [userId, battleResult, battleMode, selectedFloor, pvePreviewRetry, t]);


  const handleBackToArena = useCallback(() => {
    // 'back' — игрок уходит из боя; только здесь уместна подсказка обучения.
    setAutoAdvance(false);
    onResetResult('back');
    setSelectedFloor(null);
  }, [onResetResult]);

  const handleNextFloor = useCallback(() => {
    const floor = battleMeta?.floor;
    setFocusTarget(null); // фокус со старого боя не переносим на новых врагов
    setPvePreview(null);  // сбрасываем старый preview: авто-старт ждёт битву нового этажа
    onResetResult('next');
    if (floor) {
      setSelectedFloor(floor + 1);
      setAutoAdvance(true); // сразу в следующий бой, без экрана выбора
    }
  }, [battleMeta, onResetResult]);

  // 1.9.40: повтор ТОГО ЖЕ этажа. Рефарм пройденных этажей разрешён с 1.7.0,
  // но игрок каждый раз возвращался в список и выбирал этаж заново.
  const handleRepeatFloor = useCallback(() => {
    const floor = battleMeta?.floor;
    setFocusTarget(null);
    setPvePreview(null); // сбрасываем старый preview: авто-старт ждёт свежую битву
    onResetResult('repeat');
    if (floor) {
      setSelectedFloor(floor);
      setAutoAdvance(true); // повтор сразу, без экрана выбора
    }
  }, [battleMeta, onResetResult]);

  const enemyPreview = pvePreview?.enemies || [];

  // Прогрев спрайтов боя. Состав этажа известен уже здесь — пока игрок читает
  // список врагов и целится в «В бой», движок арены успевает скачать и
  // декодировать листы участников (6 героев ≈ 3.8 МБ). К моменту старта они в
  // кэше, и бой открывается без паузы. Ключ строкой — чтобы эффект не срабатывал
  // на каждый рендер из-за новых массивов.
  const warmKey = useMemo(() => [
    ...selected.map((h) => (typeof h === 'string' ? h : h?.templateId)),
    ...enemyPreview.map((e) => e?.templateId),
  ].filter(Boolean).join(','), [selected, enemyPreview]);
  useEffect(() => {
    if (warmKey) warmArenaEngine(warmKey.split(','));
  }, [warmKey]);

  const isBossFloor = selectedFloor && selectedFloor % 10 === 0;
  const dungeonEmpty = !!dungeonEnergy && dungeonEnergy.current <= 0;
  // Рефарм (1.7.0): бой доступен на любом этаже до maxUnlocked включительно.
  const pveFightDisabled = selected.length === 0 || selectedFloor == null || selectedFloor > maxUnlocked || !pvePreview?.battleId || dungeonEmpty;
  const pveFightHint = pveFightDisabled
    ? (dungeonEmpty ? t('battle.energyEmpty') : pveFightDisabledReason({
      selectedCount: selected.length,
      selectedFloor,
      maxUnlocked,
      battleId: pvePreview?.battleId,
      t,
    }))
    : null;
  // 1.9.39: таймер восполнения нужен во ВСЕХ вкладках арены, а не только в PvP.
  // Хуки живут здесь, потому что вызывать их внутри условной разметки нельзя.
  const arenaEnergyLeft = useCountdown(
    Number(msUntilNextArenaEnergy) || 0, arenaEnergy, arenaEnergy >= arenaEnergyMax,
  );

  // Авто-старт следующего боя после «дальше»/«повтор»: как только preview этажа
  // готов — запускаем бой, минуя экран выбора. Если бой недоступен (нет энергии,
  // этаж заблокирован, ошибка загрузки) — снимаем флаг и показываем экран выбора.
  //
  // Авто-старт ждёт готовности движка (ba:ready): бой, начатый до поднятия
  // iframe-движка, на медленной сети давал чёрный экран — реплей тонул в ещё не
  // зарегистрированном слушателе. Ждём не дольше 10с: дальше запускаем, цикл
  // переотправок в ArenaBattleView догонит движок сам. Ручная кнопка «В бой»
  // не гейтится — рукопожатие покрывает и ранний ответ.
  const arenaEngineReady = useArenaEngineReady();
  const engineWaitStartRef = useRef(0);
  useEffect(() => {
    if (!autoAdvance || battleResult || battleMode !== 'monsters') { engineWaitStartRef.current = 0; return; }
    if (pvePreviewError) { setAutoAdvance(false); return; }
    if (!pvePreview) return; // preview ещё грузится — ждём
    if (pveFightDisabled) { setAutoAdvance(false); return; }
    if (prefersArenaEngine() && !arenaEngineReady) {
      if (!engineWaitStartRef.current) engineWaitStartRef.current = Date.now();
      if (Date.now() - engineWaitStartRef.current < 10000) return; // движок ещё не поднялся — ждём сигнал
    }
    engineWaitStartRef.current = 0;
    setAutoAdvance(false);
    onPve(null, selectedFloor, pvePreview.battleId);
  }, [autoAdvance, battleResult, battleMode, pvePreview, pvePreviewError,
    pveFightDisabled, selectedFloor, onPve, arenaEngineReady]);

  if (battleMode === 'world') {
    return (
      <WorldMapTab
        userId={userId}
        mapProgress={mapProgress}
        mapWorldUnlock={mapWorldUnlock}
        mapDailyAttempts={mapDailyAttempts}
        onBattle={onMapBattle}
        mapBattleResult={mapBattleResult}
        mapBattleMeta={mapBattleMeta}
        onResetMapBattle={onResetMapBattle}
        battleMode={battleMode}
        onBattleModeChange={setBattleMode}
        towerFloor={towerFloor}
        pveTier={pveTier}
        lordLevel={lordLevel}
        onNavigateHeroes={onNavigateHeroes}
      />
    );
  }

  if (battleMode === 'tower') {
    return (
      <TowerTab
        heroes={heroes}
        userId={userId}
        myPower={myPower}
        towerFloor={towerFloor}
        lordLevel={lordLevel}
        pveTier={pveTier}
        energy={towerEnergy}
        onBuyEnergy={onBuyBattles ? () => onBuyBattles('tower') : undefined}
        battleTeam={battleTeam}
        onFight={onTowerFight}
        towerResult={towerResult}
        onResetResult={onResetTowerResult}
        fightError={towerFightError}
        onClearFightError={onClearTowerFightError}
        battleMode={battleMode}
        onBattleModeChange={setBattleMode}
        fightBusy={fightBusy}
        territorySquads={territorySquads}
        freeSquads={freeSquads}
        onNavigateHeroes={onNavigateHeroes}
      />
    );
  }

  return (
    <div className="tab-content tab-content--arena">
      <TabTitleRow titleImg={TAB_ICONS.battle} title={t('battle.arena.title')} helpId="tabs.arena" />



      {autoAdvance && !battleResult ? (
        // Авто-переход к следующему бою: не мигаем экраном выбора этажа.
        <div className="battle-scene battle-scene--loading" aria-busy="true">
          <p className="battle-scene__loading-msg">{t('battle.preparing')}</p>
        </div>
      ) : !battleResult ? (
        <>
          <BattleModeSwitcher battleMode={battleMode} onChange={setBattleMode} towerFloor={towerFloor} pveTier={pveTier} lordLevel={lordLevel} />

          {/* 1.9.40: переключение отряда там, где оно нужно — перед боем.
              Раньше три отряда были хранилищем, а сменить состав можно было
              только уходом во вкладку «Герои» и перекладыванием героев. */}
          <SquadSwitcher
            squads={squads}
            squadPowers={squadPowers}
            userId={userId}
            onUserUpdate={onUserUpdate}
            t={t}
          />

          <BattleTeamPanel heroes={heroes} battleTeam={selected} territorySquads={territorySquads} freeSquads={freeSquads} />

          <BattleTeamPowerPanel
            userId={userId}
            battleMode={battleMode}
            battleTeam={selected}
            fmt={fmt}
          />

          {battleMode === 'monsters' && (
            <>
              <MonstersFloorList
                pveTier={pveTier}
                energy={dungeonEnergy}
                onBuyEnergy={onBuyBattles ? () => onBuyBattles('dungeon') : undefined}
                selectedFloor={selectedFloor}
                onSelectFloor={handleSelectFloor}
                renderFloorDetail={() => (
                  <div className="monsters-floor-detail monsters-floor-detail--dock" style={{ '--world-color': isBossFloor ? '#c0392b' : '#e8b94d', '--world-glow': 'rgba(232,185,77,0.3)' }}>
                    <button
                      type="button"
                      className="monsters-floor-detail__close"
                      onClick={() => setSelectedFloor(null)}
                      aria-label={t('common.close')}
                    >
                      ✕
                    </button>
                    <div className="stage-card-header">
                      <h3 className="stage-card-name">
                        {t('battle.dungeon.floorTitle', { n: selectedFloor })}{isBossFloor ? t('battle.superMonsterSuffix') : ''}
                      </h3>
                      {isBossFloor && (() => {
                        const boss = enemyPreview.find((e) => e.featured) || enemyPreview[0];
                        if (!boss) return null;
                        // Враг-герой: карточка сборника, а не картинка врага. Его
                        // image — battleSide, а это теперь лист кадров анимации
                        // (баг 13.09: в окне этажа висела сетка 5×5 спрайтов).
                        const heroId = boss.templateId || boss.monsterId;
                        const cat = heroId ? HEROES_CATALOG.find((c) => c.templateId === heroId) : null;
                        if (cat) {
                          return (
                            <div className="monsters-floor-detail__boss-card">
                              <ArenaHeroCard
                                name={heroDisplayName(t, cat)}
                                rarity={boss.rarity || cat.rarity}
                                portrait={`/images/battle-arena/heroes/${cat.templateId}/card.webp`}
                                fallbackPortrait={cat.portrait}
                                level={boss.level}
                              />
                            </div>
                          );
                        }
                        if (!boss.image || /\/idle\.webp$/.test(boss.image)) return null;
                        return (
                          <div className="monsters-floor-detail__boss-preview">
                            <img src={boss.image} alt={boss.name} />
                          </div>
                        );
                      })()}
                      <p className="stage-card-sub">
                        {isLockedFloor(selectedFloor, maxUnlocked)
                          ? t('battle.dungeon.passPrev')
                          : enemyPreview.length > 0
                            ? t('battle.enemyLabel', { list: formatEnemyPreviewList(enemyPreview, t) })
                            : t('battle.pickSquadStart')}
                      </p>
                      {pvePreview?.floorReward && (
                        <p className="monsters-floor-reward">
                          {(pvePreview.floorReward.chance ?? 1) >= 1
                            ? t('battle.firstClearReward', { name: chestLabel(t, pvePreview.floorReward) })
                            : t('battle.chestDropChance', { pct: Math.round((pvePreview.floorReward.chance || 0) * 100), name: chestLabel(t, pvePreview.floorReward) })}
                        </p>
                      )}
                    </div>

                    {selected.length > 0 && enemyPreview.length > 0 && (
                      <div className="focus-target-row">
                        <span className="focus-target-label">{t('battle.focusTarget')}</span>
                        <div className="focus-target-chips">
                          <button className={`focus-chip ${focusTarget===null?'focus-chip-active':''}`} onClick={()=>setFocusTarget(null)}>{t('battle.noFocus')}</button>
                          {enemyPreview.map((e) => (
                            <button key={e.templateId} className={`focus-chip ${focusTarget===e.name?'focus-chip-active':''}`}
                              onClick={()=>setFocusTarget(e.name)}>{formatEnemyPreviewName(e, t)}</button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="summon-buttons">
                      <GameButton
                        type="button"
                        data-testid="pve-fight"
                        className="btn btn-gold"
                        disabled={pveFightDisabled}
                        loading={fightBusy}
                        debounceMs={800}
                        onClick={() => onPve(focusTarget, selectedFloor, pvePreview.battleId)}
                      >
                        {isBossFloor ? t('battle.fightBossFloor', { n: selectedFloor }) : t('battle.fightFloor', { n: selectedFloor })}
                      </GameButton>
                      <DisabledCtaHint reason={pvePreviewError || pveFightHint} />
                      {pvePreviewError && (
                        <GameButton
                          type="button"
                          className="btn btn-ghost"
                          style={{ marginTop: 8 }}
                          disabled={fightBusy}
                          onClick={() => setPvePreviewRetry((value) => value + 1)}
                        >
                          {t('battle.retryLoad')}
                        </GameButton>
                      )}
                    </div>
                  </div>
                )}
              />
            </>
          )}

          {battleMode === 'pvp' && (
            <>
              <PvpSeasonPanel season={season} userId={userId} fmt={fmt} onUserUpdate={onUserUpdate} compact />

              {/* 1.9.40: отдельный состав для обороны. Раньше город защищал
                  боевой отряд, и перестановка под подземелье молча меняла
                  защиту на всю ночь. */}
              <DefenseSquadPicker
                state={defenseSquad}
                battleTeam={battleTeam}
                heroes={heroes}
                userId={userId}
                onUserUpdate={onUserUpdate}
                t={t}
              />

              <PvpOpponentList
                userId={userId}
                fmt={fmt}
                onPvp={onPvp}
                fightBusy={fightBusy}
                arenaEnergy={arenaEnergy}
                arenaEnergyMax={arenaEnergyMax}
                squadReady={selected.length > 0}
                territorySquads={territorySquads}
                freeSquads={freeSquads}
              />

              {arenaEnergy !== undefined && (
                <div className="arena-energy-row">
                  <span className="arena-energy-label">
                    {t('battle.pvp.energy', { n: arenaEnergy, max: arenaEnergyMax })}
                    {onBuyBattles && (
                      <button type="button" className="battle-energy-badge__plus" onClick={() => onBuyBattles('pvp')} aria-label={t('battle.buyBattles')}>+</button>
                    )}
                  </span>
                  <InfoTip helpId="resources.energy" title={t('battle.pvp.energyTitle')} />
                  {arenaEnergy < arenaEnergyMax && msUntilNextArenaEnergy > 0 && (
                    <span className="arena-energy-timer">
                      {t('battle.pvp.energyResetIn', { time: formatLeft(arenaEnergyLeft) })}
                    </span>
                  )}
                </div>
              )}

              <PvpHistoryPanel pvpLog={pvpLog} t={t} />
            </>
          )}
        </>
      ) : (
        <BattleAnimationView
          battleResult={battleResult}
          battleMeta={battleMeta}
          opponentName={opponentName}
          onDone={handleBackToArena}
          onBackToArena={handleBackToArena}
          onNext={battleResult?.winner === 'A' && !opponentName ? handleNextFloor : undefined}
          onRepeat={battleResult?.winner === 'A' && !opponentName ? handleRepeatFloor : undefined}
          onUpgradeTeam={onNavigateHeroes}
          outcomeContext={{
            mode: opponentName ? 'pvp' : 'pve',
            myPower,
            floor: battleMeta?.floor,
            isBoss: battleMeta?.isBoss,
            rewards: battleReward,
            isNewFloor: battleIsNewFloor,
            chestDrop: battleBossChestDrop || battleChestDrop,
            pvpOutcome,
            lordXp: battleResult?.winner === 'A' ? 25 : 0,
            combatReport: battleCombatReport,
            teamSnapshot: battleTeamSnapshot,
          }}
        />
      )}
    </div>
  );
}

// ============================================================
//  КАРТА МИРА
// ============================================================

/**
 * Кто обороняет город при нападении. Пусто — обороняет боевой отряд.
 *
 * 1.9.41: было плоское поле аватарок с галочкой, порядок задавался неявно —
 * очерёдностью нажатий, а позиция в строю показывалась крошечной пометкой на
 * уже выбранном герое. Расстановка при этом решает исход боя (передний
 * получает +25% защиты и держит удар), и игрок про это просто не догадывался.
 *
 * Разбор PvP-обороны у соседей по жанру (Summoners War, Epic Seven, Hero Wars,
 * AFK Arena) даёт один и тот же порядок: сначала СТРОЙ — пустые слоты с
 * подписью «передний/тыл», и только по тапу на слот открывается ростер. Плюс
 * рядом всегда видна сила обороны, иначе выбор вслепую.
 *
 * Здесь повторена схема вкладки героев (squads-panel__row + squad-card), чтобы
 * расстановка обороны выглядела и работала ровно как расстановка боевого
 * отряда — второму способу собрать строй взяться неоткуда.
 */
function DefenseSquadPicker({ state, battleTeam, heroes, userId, onUserUpdate, t }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [pickerSlot, setPickerSlot] = useState(null);
  const squad = state?.squad || [];
  const max = state?.max || 3;
  const byUid = useMemo(() => new Map((heroes || []).map((h) => [h.uid, h])), [heroes]);

  // Сколько героев реально выйдет в оборону: свой состав либо боевой отряд.
  // Силу здесь намеренно НЕ показываем — на клиенте нет её честного источника
  // (power приходит снимком с сервера на аккаунт, а не на героя), а рисовать
  // рядом со строем правдоподобный, но выдуманный вес — ровно тот случай,
  // когда интерфейс начинает врать.
  const defenderCount = (state?.custom ? squad : (battleTeam || [])).filter(Boolean).length;

  async function save(next) {
    setBusy(true);
    setErr('');
    try {
      const data = await api('/api/battle/defense-squad', { userId, heroIds: next });
      if (data?.user) onUserUpdate?.(data.user);
    } catch (e) {
      setErr(e?.message || t('battle.defense.error'));
    }
    setBusy(false);
  }

  /** Ставит героя в конкретный слот, освобождая его прежнее место в строю. */
  function assignTo(uid, slot) {
    if (busy) return;
    const next = squad.filter((x) => x !== uid);
    while (next.length < slot) next.push(null);
    next[slot] = uid;
    save(next.filter(Boolean).slice(0, max));
  }

  function removeFrom(slot) {
    if (busy) return;
    save(squad.filter((_, i) => i !== slot));
  }

  return (
    <div className="defense-squad">
      <button type="button" className="defense-squad__head" onClick={() => setOpen((v) => !v)}>
        <span className="defense-squad__title">🛡 {t('battle.defense.title')}</span>
        <span className="defense-squad__state">
          {state?.custom
            ? squad.map((uid) => byUid.get(uid)?.name?.split(' ')[0] || '—').join(', ')
            : t('battle.defense.usingBattleSquad')}
        </span>
        <span className="defense-squad__chev" aria-hidden>{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <>
          <p className="defense-squad__hint">{t('battle.defense.hint', { n: max })}</p>
          {err && <p className="defense-squad__err">{err}</p>}

          <div className="squads-panel__row squads-panel__row--active defense-squad__row">
            <span className="squads-panel__row-side">
              <b>🛡</b>
              <em>{defenderCount}/{max}</em>
            </span>
            {Array.from({ length: max }, (_, slot) => {
              const h = byUid.get(squad[slot]);
              // Строй [ПЕРЕДНИЙ] [КОМАНДИР] [ОПОРА] — как в отрядах героев.
              const slotBadge = (
                <span className={`squad-card__line squad-card__line--${slot === 0 ? 'front' : slot === 1 ? 'commander' : 'pillar'}`}>
                  {t(slot === 0 ? 'heroes.line.front' : slot === 1 ? 'heroes.line.commander' : 'heroes.line.back')}
                </span>
              );
              if (!h) {
                return (
                  <button key={slot} type="button" className="squad-card squad-card--empty"
                    disabled={busy} onClick={() => setPickerSlot(slot)}>
                    {slotBadge}
                    <span className="squad-card__q">?</span>
                    <span className="squad-card__unknown">{t('heroes.emptySlot')}</span>
                  </button>
                );
              }
              return (
                <span key={slot} className={`squad-card squad-card--${slot === 0 ? 'front' : 'back'}`}
                  role="button" tabIndex={0} onClick={() => setPickerSlot(slot)}>
                  {slotBadge}
                  <button type="button" className="squad-card__remove" title={t('heroes.removeFromSquad')}
                    onClick={(e) => { e.stopPropagation(); removeFrom(slot); }}>✕</button>
                  <img className="squad-card__img" src={heroCardThumbSrc(h) || heroCodexPortraitSrc(h)} alt={heroDisplayName(t, h)} loading="lazy" decoding="async"
                    onError={(e) => {
                      // полный рост может отсутствовать — падаем на портрет, затем на заглушку
                      if (!e.target.dataset.fb) { e.target.dataset.fb = '1'; e.target.src = heroCodexPortraitSrc(h); }
                      else e.target.src = '/images/heroes/placeholder.png';
                    }} />
                  <span className="squad-card__lvl">{h.level}</span>
                  <span className="squad-card__stars">{heroStarsText(h.stars)}</span>
                </span>
              );
            })}
          </div>

          {/* Без обороны город защищает боевой отряд — кнопка возвращает это
              состояние, иначе «очистить» пришлось бы делать по одному слоту. */}
          {state?.custom && (
            <button type="button" className="defense-squad__reset" disabled={busy} onClick={() => save([])}>
              {t('battle.defense.useBattleSquad')}
            </button>
          )}
        </>
      )}

      {pickerSlot != null && createPortal(
        <div className="squad-picker-backdrop" onClick={() => setPickerSlot(null)}>
          <div className="squad-picker" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <p className="squad-picker__title">
              {t(pickerSlot === 0 ? 'battle.defense.pickFront' : pickerSlot === 1 ? 'battle.defense.pickCommander' : 'battle.defense.pickBack')}
            </p>
            <div className="squad-picker__grid">
              {(heroes || []).map((h) => {
                const at = squad.indexOf(h.uid);
                const busySlot = at >= 0 && at !== pickerSlot;
                return (
                  <button key={h.uid} type="button"
                    className={`squad-picker__hero${busySlot ? ' squad-picker__hero--busy' : ''}`}
                    disabled={busySlot}
                    onClick={() => { assignTo(h.uid, pickerSlot); setPickerSlot(null); }}>
                    <img src={heroCardThumbSrc(h) || heroCodexPortraitSrc(h)} alt={heroDisplayName(t, h)} loading="lazy" decoding="async"
                      onError={(e) => {
                        if (!e.target.dataset.fb) { e.target.dataset.fb = '1'; e.target.src = heroCodexPortraitSrc(h); }
                        else e.target.src = '/images/heroes/placeholder.png';
                      }} />
                    <span className="squad-picker__name">{heroDisplayName(t, h)}</span>
                    <span className="squad-picker__lvl">{t('common.lvlShort', { n: h.level })}</span>
                    {busySlot && <span className="squad-picker__busy">{t('battle.defense.inDefense')}</span>}
                  </button>
                );
              })}
            </div>
            <button type="button" className="squad-picker__close" onClick={() => setPickerSlot(null)}>
              {t('common.close')}
            </button>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}

/**
 * Итог боя на карте: нанесённый урон и добыча (1.9.39).
 *
 * Раньше экран победы показывал только слово «Победа!»: карта брала из ответа
 * сервера лишь result, а reward/дропы выбрасывала. Игрок не понимал, что
 * вообще получил.
 */

function SquadSwitcher({ squads, squadPowers, userId, onUserUpdate, t }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const list = Array.isArray(squads) ? squads : [];
  // Отряд хранится слотами (1.9.88): пустое место — null, считаем только героев.
  const size = (sq) => (Array.isArray(sq) ? sq.filter(Boolean).length : 0);
  // Показываем, только если игроку есть между чем выбирать.
  const filled = list.filter((sq) => size(sq) > 0).length;
  if (filled < 2) return null;

  async function pick(index) {
    if (busy || index === 0) return;
    setBusy(true);
    setErr('');
    try {
      const data = await api('/api/hero/squads/activate', { userId, index });
      if (data?.user) onUserUpdate?.(data.user);
    } catch (e) {
      // Самая частая причина — отряд на шахте; сервер объясняет её текстом.
      setErr(e?.message || t('heroes.activateError'));
    }
    setBusy(false);
  }

  return (
    <div className="squad-switch">
      <span className="squad-switch__label">{t('battle.squadSwitch')}</span>
      <div className="squad-switch__row">
        {list.map((sq, i) => {
          if (!size(sq)) return null;
          return (
            <button
              key={i}
              type="button"
              disabled={busy}
              className={`squad-switch__btn${i === 0 ? ' is-on' : ''}`}
              onClick={() => pick(i)}
            >
              <b>{t('heroes.squadTab', { n: i + 1 })}</b>
              <em>⚔{fmt(squadPowers?.[i] || 0)}</em>
            </button>
          );
        })}
      </div>
      {err && <p className="squad-switch__err">{err}</p>}
    </div>
  );
}




function MapBattleRewardInfo({ battleResult, meta, t }) {
  if (!meta) return null;
  const win = battleResult?.winner === 'A';
  const dmg = Math.round(Number(battleResult?.stats?.damageDealt) || 0);
  const rubies = Number(meta.bloodRubiesDrop) || 0;
  const hasReward = meta.reward && Object.values(meta.reward).some((v) => Number(v) > 0);
  if (!win && !dmg) return null;
  return (
    <div className="map-battle-outcome">
      {dmg > 0 && (
        <strong className="map-battle-outcome__dmg">
          {t('battleReport.damageDealt', { n: fmt(dmg) })}
        </strong>
      )}
      {win && hasReward && (
        <span className="map-battle-outcome__reward">
          <ResourceRewardLine reward={meta.reward} fmt={fmt} iconSize="xs" showPlus />
        </span>
      )}
      {win && rubies > 0 && (
        <span className="map-battle-outcome__extra">🩸 +{fmt(rubies)}</span>
      )}
      {win && meta.temperCoreDrop > 0 && (
        <span className="map-battle-outcome__extra">
          <img src={materialAsset('temper_core')} alt="" className="map-battle-outcome__core" />
          +{meta.temperCoreDrop}
        </span>
      )}
      {/* Руны перековки — вторая карта (1.9.71). Игрок должен видеть, за что
          именно он туда ходит, а не находить прибавку в рюкзаке задним числом. */}
      {win && meta.reforgeRuneDrop > 0 && (
        <span className="map-battle-outcome__extra">
          <img src={materialAsset('reforge_rune')} alt="" className="map-battle-outcome__core" />
          +{meta.reforgeRuneDrop}
        </span>
      )}
      {win && meta.chestDrop && (
        <span className="map-battle-outcome__extra">🎁 {meta.chestDrop.name || ''}</span>
      )}
    </div>
  );
}

export function WorldDetail({ world, worldIdx, userId, progress, mapDailyAttempts, onBattle, onBack, battleResult, battleMeta, onResetBattle, onNavigateHeroes }) {
  const { t } = useI18n();
  const [selected, setSelected] = useState(null);
  const [stagePreview, setStagePreview] = useState(null);
  const [stagePreviewError, setStagePreviewError] = useState('');
  const [stagePreviewRetry, setStagePreviewRetry] = useState(0);

  useEffect(() => {
    if (!userId || selected == null || battleResult) {
      setStagePreview(null);
      setStagePreviewError('');
      return;
    }
    let ignore = false;
    setStagePreview(null);
    setStagePreviewError('');
    api('/api/battle/pve-preview', { userId, worldIdx, stageIdx: selected })
      .then((preview) => { if (!ignore) setStagePreview(preview); })
      .catch((error) => {
        if (ignore) return;
        setStagePreview(null);
        setStagePreviewError(error?.message || t('battle.err.enemyLoad'));
      });
    return () => { ignore = true; };
  }, [userId, worldIdx, selected, battleResult, stagePreviewRetry, t]);

  const enemyPreview = stagePreview?.enemies || [];

  // Прогрев спрайтов боя (2.1.x). Раньше он стоял ТОЛЬКО в подземелье, и башня,
  // карта мира и PvP уходили в бой с холодным движком — 3.2 МБ листов после
  // нажатия «В бой». Состав известен уже здесь, из превью этажа/этапа.
  const mapWarmKey = useMemo(
    () => enemyPreview.map((e) => e?.templateId).filter(Boolean).join(','),
    [enemyPreview],
  );
  useEffect(() => { if (mapWarmKey) warmArenaEngine(mapWarmKey.split(',')); }, [mapWarmKey]);

  // 1.9.39: карты независимы, у каждой свои 1–10. Старые снапшоты приходят с
  // -1 у второй и третьей карты (наследие цепочки «пройди предыдущую») —
  // приводим к 0, иначе открытая по уровню героя карта выглядит запертой.
  const unlocked = Math.max(0, Number(progress[world.id] ?? 0));
  // 1.9.71: этап закрыт, когда ИЗРАСХОДОВАНЫ все попытки, а не когда есть хоть
  // одна запись. У владельца Elite-пропуска попыток две, и Set съедал вторую —
  // этап помечался пройденным после первого боя.
  const attemptsAllowed = Math.max(1, Number(mapDailyAttempts?.allowed) || 1);
  const attemptsUsed = (mapDailyAttempts?.completed || []).reduce((acc, key) => {
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});
  // unlocked = индекс последнего ОТКРЫТОГО уровня (0 = только 1й открыт, 9 = все)

  const stageLabel = (i) => {
    if (i === 9) return t('battle.world.bossShort');
    // Нумерация СВОЯ у каждой карты. Была сквозной (worldIdx*10 + i + 1), и на
    // второй карте этапы показывались как 11–20, хотя это её же 1–10.
    return `${i + 1}`;
  };

  return createPortal(
    <div
      className="world-screen"
      style={{
        backgroundImage: "url('/images/backgrounds/territory-map-bg.webp'), url('/images/backgrounds/territory-map-bg.png')",
      }}
    >
      <div className="world-overlay" />

      {/* Кнопка назад */}
      <button className="world-back-btn" onClick={onBack}>‹</button>

      {/* Заголовок мира */}
      <div className="world-title-banner">
        <p className="world-title-sub">{t('battle.world.mapLabel')}</p>
        <h2 className="world-title-name">{t(`worldsMap.${world.id}.name`)}</h2>
        <p className="world-title-sub">{t(`worldsMap.${world.id}.subtitle`)}</p>
        <p className="world-daily-note">{t('battle.world.dailyLimit')}</p>
      </div>

      {/* Путь со ступеньками */}
      <div className="world-path">
        {PATH_POSITIONS.map((pos, i) => {
          const isOpen   = i <= unlocked;
          const isDone   = i < unlocked;
          const isBoss   = i === 9;
          const isActive = i === unlocked;
          const isSel    = selected === i;
          const isDailyDone = (attemptsUsed[`${worldIdx}:${i}`] || 0) >= attemptsAllowed;

          return (
            <button
              key={i}
              className={[
                'stage-node',
                isBoss   ? 'stage-node-boss'   : '',
                isOpen   ? 'stage-node-open'   : 'stage-node-locked',
                isDone   ? 'stage-node-done'   : '',
                isActive ? 'stage-node-active' : '',
                isSel    ? 'stage-node-sel'    : '',
                isDailyDone ? 'stage-node-done-today' : '',
              ].filter(Boolean).join(' ')}
              style={{ left: pos.left, bottom: pos.bottom }}
              disabled={!isOpen || isDailyDone}
              onClick={() => setSelected(isSel ? null : i)}
            >
              {isDailyDone ? '✓' : isDone ? stageLabel(i) : isBoss ? world.bossIcon : stageLabel(i)}
            </button>
          );
        })}
      </div>

      {/* Карточка выбранного уровня */}
      {selected !== null && !battleResult && (
        <div className="stage-card" style={{ '--world-color': world.color, '--world-glow': world.glow }}>
          <div className="stage-card-header">
            <h3 className="stage-card-name">{t(`worldsMap.stage.${world.id}`)[selected]}</h3>
            <p className="stage-card-sub">
              {selected === 9 ? t('battle.world.bossBattle') : t('hub.floor', { n: selected + 1 })}
            </p>
            {/* 1.9.40: одна строчка лора на этап. Названия у карт были
                отличные, но за ними стояла пустота — игрок не знал, куда идёт
                и зачем. Реплика босса подаётся отдельно, крупнее. */}
            {(() => {
              const lore = t(`worldsMap.lore.${world.id}`);
              const line = Array.isArray(lore) ? lore[selected] : null;
              if (!line) return null;
              return selected === 9
                ? <p className="stage-card-boss-line">«{t(`worldsMap.bossLine.${world.id}`)}»</p>
                : <p className="stage-card-lore">{line}</p>;
            })()}
          </div>
          {/* 1.9.71: алмазы и руны берём из ответа сервера (stageRewards) — свою
              формулу экран считать перестал. Раньше карточка обещала алмазы на
              каждом этапе, хотя с 1.9.70 их даёт только босс. */}
          <div className="stage-card-rewards">
            <span className="stage-card-reward"><ResourceIcon type="gold" size="sm" /> {fmt((80 + worldIdx*80 + selected*40) * ECON_SCALE_UI * 3)}</span>
            {stagePreview?.stageRewards?.crystals > 0 && (
              <span className="stage-card-reward">
                <ResourceIcon type="crystals" size="sm" /> {stagePreview.stageRewards.crystals}
              </span>
            )}
            {stagePreview?.stageRewards?.reforgeRunes > 0 && (
              <span className="stage-card-reward">
                <img
                  src={materialAsset(stagePreview.stageRewards.reforgeRuneMaterial || 'reforge_rune')}
                  alt=""
                  className="stage-card-reward__mat"
                />
                {stagePreview.stageRewards.reforgeRunes}
              </span>
            )}
            {selected === 9 && <span className="stage-boss-reward">{t('battle.world.legendaryReward')}</span>}
          </div>
          {enemyPreview.length > 0 && (
            <p className="stage-card-sub">
              {t('battle.enemyLabel', { list: formatEnemyPreviewList(enemyPreview, t) })}
            </p>
          )}
          {stagePreviewError && (
            <>
              <DisabledCtaHint reason={stagePreviewError} />
              <button className="btn btn-ghost" style={{ marginTop: 8 }} onClick={() => setStagePreviewRetry((v) => v + 1)}>
                {t('battle.retryLoad')}
              </button>
            </>
          )}
          <button className="stage-fight-btn" onClick={() => onBattle(worldIdx, selected)}>
            {t('battle.fight2')}
          </button>
        </div>
      )}

      {/* Результат боя. extraResultInfo — то, ради чего карта тянет награду в
          meta: без него экран победы был пустой плашкой «Победа!» без урона и
          добычи (жалоба владельца, 1.9.39). */}
      {battleResult && (
        <div className="stage-result stage-result--battle">
          <BattleAnimationView
            battleResult={battleResult}
            battleMeta={battleMeta}
            extraResultInfo={<MapBattleRewardInfo battleResult={battleResult} meta={battleMeta} t={t} />}
            onDone={() => { setSelected(null); onResetBattle(); }}
            onUpgradeTeam={onNavigateHeroes}
            nextLabel={t('battleScene.nextStage')}
            onNext={
              // Повтора у карты быть не может — этап проходится раз в сутки.
              // Полезное действие после победы — сразу шагнуть на следующий.
              battleResult?.winner === 'A' && selected != null && selected < 9
                ? () => { onResetBattle(); setSelected(selected + 1); }
                : undefined
            }
          />
        </div>
      )}
    </div>,
    document.body,
  );
}

// ============================================================
//  БАШНЯ — бесконечные этажи ПвЕ, отдельно от карты мира
// ============================================================

const TOWER_MIN_LORD_LEVEL = 2;

export function TowerTab({
  heroes,
  userId,
  myPower,
  towerFloor,
  lordLevel = 1,
  pveTier = 0,
  energy,
  onBuyEnergy,
  battleTeam,
  onFight,
  towerResult,
  onResetResult,
  battleMode,
  onBattleModeChange,
  fightBusy = false,
  fightError = null,
  onClearFightError,
  // 1.9.44: башня показывает тот же отряд, что и остальные режимы, а значит
  // ей нужна та же подсказка «отряд на шахте». Без этих пропсов разметка
  // ссылалась на необъявленные переменные и вкладка падала в ошибку.
  territorySquads,
  freeSquads,
  onNavigateHeroes,
}) {
  const { t } = useI18n();
  const [selectedFloor, setSelectedFloor] = useState(null);
  const [focusTarget, setFocusTarget] = useState(null);
  const [floorPreview, setFloorPreview] = useState(null);
  const [floorPreviewError, setFloorPreviewError] = useState('');
  const [floorPreviewRetry, setFloorPreviewRetry] = useState(0);
  const [towerRetryBusy, setTowerRetryBusy] = useState(false);
  const selectedHeroes = battleTeam || [];

  useEffect(() => {
    if (!userId || !selectedFloor || towerResult) {
      setFloorPreview(null);
      setFloorPreviewError('');
      return;
    }
    let ignore = false;
    setFloorPreview(null);
    setFloorPreviewError('');
    api('/api/battle/pve-preview', { userId, floor: selectedFloor, mode: 'tower' })
      .then((preview) => { if (!ignore) setFloorPreview(preview); })
      .catch((error) => {
        if (ignore) return;
        setFloorPreview(null);
        setFloorPreviewError(error?.message || t('battle.err.floorLoad'));
      });
    return () => { ignore = true; };
  }, [userId, selectedFloor, towerResult, floorPreviewRetry, t]);

  const enemyPreview = floorPreview?.enemies || [];

  // Прогрев спрайтов боя (2.1.x). Раньше он стоял ТОЛЬКО в подземелье, и башня,
  // карта мира и PvP уходили в бой с холодным движком — 3.2 МБ листов после
  // нажатия «В бой». Состав известен уже здесь, из превью этажа/этапа.
  // battleTeam здесь — uid'ы героев, а движку нужны templateId: сопоставляем
  // через ростер, иначе прогрев греет пустоту.
  const towerWarmKey = useMemo(() => [
    ...(battleTeam || []).map((uid) => (heroes || []).find((h) => h.uid === uid)?.templateId),
    ...enemyPreview.map((e) => e?.templateId),
  ].filter(Boolean).join(','), [battleTeam, heroes, enemyPreview]);
  useEffect(() => { if (towerWarmKey) warmArenaEngine(towerWarmKey.split(',')); }, [towerWarmKey]);

  const maxUnlocked = towerFloor + 1; // следующий доступный этаж
  const floors = Array.from({ length: Math.max(TOWER_VISIBLE_RANGE, maxUnlocked + 5) }, (_, i) => i + 1)
    .slice(Math.max(0, maxUnlocked - 5), Math.max(0, maxUnlocked - 5) + TOWER_VISIBLE_RANGE);

  function openFloor(floor) {
    if (floor > maxUnlocked) return;
    onClearFightError?.();
    setSelectedFloor(floor);
    setFocusTarget(null);
  }

  const isBossFloor = selectedFloor && selectedFloor % 10 === 0;
  const towerEmpty = !!energy && energy.current <= 0;
  const towerFightDisabled = !selectedHeroes.length || !floorPreview?.battleId || towerEmpty;
  const towerFightHint = towerFightDisabled
    ? (towerEmpty ? t('battle.energyEmpty') : towerFightDisabledReason({
      selectedCount: selectedHeroes.length,
      battleId: floorPreview?.battleId,
      t,
    }))
    : null;

  async function retryTowerBattle() {
    if (!selectedFloor || !userId) return;
    if (fightBusy || towerRetryBusy) return;
    setTowerRetryBusy(true);
    try {
      const preview = await api('/api/battle/pve-preview', { userId, floor: selectedFloor, mode: 'tower' });
      setFloorPreview(preview);
      onClearFightError?.();
      onFight(selectedFloor, focusTarget, preview.battleId);
    } catch {
      // Оставляем fightError наверху до следующей успешной попытки.
    } finally {
      setTowerRetryBusy(false);
    }
  }

  // The Tower unlocks at Lord level 2 — the backend enforces it; here we just
  // explain why instead of showing a battle screen with a dead fight button.
  if ((lordLevel || 1) < TOWER_MIN_LORD_LEVEL) {
    return (
      <div className="tab-content">
        {onBattleModeChange && (
          <BattleModeSwitcher battleMode={battleMode} onChange={onBattleModeChange} towerFloor={towerFloor} pveTier={pveTier} lordLevel={lordLevel} compact />
        )}
        <TabTitleRow titleImg={TAB_ICONS.tower} title={t('battle.tower.title')} helpId="tabs.tower" />
        <div className="tower-locked-gate">
          <span className="tower-locked-gate__icon">🔒</span>
          <p className="tower-locked-gate__text">{t('battle.tower.lordLocked', { level: TOWER_MIN_LORD_LEVEL })}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="tab-content">
      {!towerResult && onBattleModeChange && (
        <BattleModeSwitcher battleMode={battleMode} onChange={onBattleModeChange} towerFloor={towerFloor} pveTier={pveTier} lordLevel={lordLevel} compact />
      )}
      <TabTitleRow titleImg={TAB_ICONS.tower} title={t('battle.tower.title')} helpId="tabs.tower" />

      <div className="battle-floor-banner battle-floor-banner--tower">
        <span className="battle-floor-banner__icon-wrap">
          <NavIcon src={TAB_ICONS.tower} alt="" />
        </span>
        <div className="battle-floor-banner__body">
          <p className="battle-floor-banner__title">{t('battle.tower.record', { n: towerFloor })}</p>
          <p className="battle-floor-banner__sub">{t('battle.tower.next', { n: maxUnlocked })} {maxUnlocked % 10 === 0 ? t('battle.tower.bossParen') : ''}</p>
        </div>
        <BattleEnergyBadge energy={energy} onBuy={onBuyEnergy} />
      </div>

      {!towerResult ? (
        <div className={`monsters-floor-panel${selectedFloor ? ' monsters-floor-panel--fight-open' : ''}`}>
          <div className={`tower-floor-list${selectedFloor ? ' tower-floor-list--docked' : ''}`}>
            {floors.map(floor => {
              const isDone   = floor <= towerFloor;
              const isNext   = floor === maxUnlocked;
              const isLocked = floor > maxUnlocked;
              const isBoss   = floor % 10 === 0;
              return (
                <button
                  key={floor}
                  type="button"
                  data-floor={floor}
                  className={[
                    'tower-floor-row',
                    isDone ? 'tower-floor-done' : '',
                    isNext ? 'tower-floor-next' : '',
                    isLocked ? 'tower-floor-locked' : '',
                    isBoss ? 'tower-floor-boss' : '',
                    selectedFloor===floor ? 'tower-floor-selected' : '',
                  ].filter(Boolean).join(' ')}
                  disabled={isLocked || isDone}
                  onClick={() => openFloor(floor)}
                >
                  <span className="tower-floor-num">
                    <span className="tower-floor-num__icon">
                      <NavIcon className="nav-btn__icon-img--tiny" src={isBoss ? TAB_ICONS.monsters : TAB_ICONS.tower} alt="" />
                    </span>
                    {t('hub.floor', { n: floor })}
                  </span>
                  {isDone && <span className="tower-floor-tag">{t('battle.floorPassed')}</span>}
                  {isNext && <span className="tower-floor-tag tower-floor-tag-next">{t('battle.tower.newFloor')}</span>}
                  {isLocked && <span className="tower-floor-tag">🔒</span>}
                </button>
              );
            })}
          </div>

          {selectedFloor && typeof document !== 'undefined' && createPortal(
            <div className="floor-fight-dock" role="region" aria-label={t('battle.fightFloorAria', { n: selectedFloor })}>
              <div className="monsters-floor-detail monsters-floor-detail--dock" style={{ '--world-color': isBossFloor?'#c0392b':'#e8b94d', '--world-glow': 'rgba(232,185,77,0.3)' }}>
                <button
                  type="button"
                  className="monsters-floor-detail__close"
                  onClick={() => { onClearFightError?.(); setSelectedFloor(null); }}
                  aria-label={t('common.close')}
                >
                  ✕
                </button>
                <div className="stage-card-header">
                  <h3 className="stage-card-name">{t('battle.tower.floorTitle', { n: selectedFloor })}{isBossFloor ? t('battle.tower.bossSuffix') : ''}</h3>
                  <p className="stage-card-sub">{t('battle.tower.squadCount', { n: selectedHeroes.length })}</p>
                </div>
                <div className="stage-card-rewards">
                  <span className="stage-card-reward"><ResourceIcon type="gold" size="sm" /> {fmt((70 + selectedFloor * 15) * ECON_SCALE_UI)}</span>
                  <span className={`stage-card-reward${floorPreview?.crystalDayLeft === 0 ? ' stage-card-reward--capped' : ''}`}><ResourceIcon type="crystals" size="sm" /> {isBossFloor ? 15 : 5}</span>
                  {floorPreview?.crystalDayLeft === 0 && <span className="stage-card-crystal-cap">{t('battle.crystalDayLimit')}</span>}
                  {isBossFloor && <span className="stage-card-reward"><ResourceIcon type="iron" size="sm" /> {fmt(Math.floor(5 + selectedFloor * 0.8) * ECON_SCALE_UI)}</span>}
                  {isBossFloor && <span className="stage-boss-reward">{t('battle.tower.bossChest')}</span>}
                </div>
                <BattleTeamPanel heroes={heroes} battleTeam={selectedHeroes} territorySquads={territorySquads} freeSquads={freeSquads} />
                {selectedHeroes.length === 0 && (
                  <p className="arena-hero-picker__hint">{t('battle.tower.needSquad')}</p>
                )}
                {selectedHeroes.length > 0 && enemyPreview.length > 0 && (
                  <div className="focus-target-row">
                    <span className="focus-target-label">{t('battle.focusTarget')}</span>
                    <div className="focus-target-chips">
                      <button className={`focus-chip ${focusTarget===null?'focus-chip-active':''}`} onClick={()=>setFocusTarget(null)}>{t('battle.noFocus')}</button>
                      {enemyPreview.map((e) => (
                        <button key={e.templateId} className={`focus-chip ${focusTarget===e.name?'focus-chip-active':''}`}
                          onClick={()=>setFocusTarget(e.name)}>{formatEnemyPreviewName(e, t)}</button>
                      ))}
                    </div>
                  </div>
                )}
                {enemyPreview.length > 0 && (
                  <p className="altar-desc" style={{ marginBottom: 8 }}>
                    {t('battle.enemyLabel', { list: formatEnemyPreviewList(enemyPreview, t) })}
                  </p>
                )}
                {fightError && (
                  <div
                    style={{
                      marginTop: 10,
                      padding: '10px 12px',
                      borderRadius: 12,
                      border: '1px solid rgba(192,57,43,0.35)',
                      background: 'rgba(192,57,43,0.10)',
                    }}
                    role="status"
                  >
                    <p style={{ margin: 0, color: 'var(--text-bright)' }}>
                      ⚠️ {fightError.message || t('battle.tower.sessionNotFound')}
                    </p>
                    <div style={{ marginTop: 10 }}>
                      <GameButton
                        type="button"
                        className="btn btn-red"
                        disabled={fightBusy || towerRetryBusy}
                        loading={fightBusy || towerRetryBusy}
                        debounceMs={400}
                        onClick={retryTowerBattle}
                      >
                        {t('battle.tower.restartFight')}
                      </GameButton>
                    </div>
                  </div>
                )}
                <GameButton
                  type="button"
                  className="stage-fight-btn"
                  disabled={towerFightDisabled || !!fightError}
                  loading={fightBusy}
                  debounceMs={800}
                  onClick={() => onFight(selectedFloor, focusTarget, floorPreview.battleId)}
                >
                  {t('battle.fight2')}
                </GameButton>
                <DisabledCtaHint reason={fightError ? null : (floorPreviewError || towerFightHint)} />
                {floorPreviewError && !fightError && (
                  <GameButton
                    type="button"
                    className="btn btn-ghost"
                    style={{ marginTop: 8 }}
                    disabled={fightBusy}
                    onClick={() => setFloorPreviewRetry((value) => value + 1)}
                  >
                    {t('battle.retryLoad')}
                  </GameButton>
                )}
              </div>
            </div>,
            document.body,
          )}
        </div>
      ) : (
        <BattleAnimationView
          battleResult={towerResult.result}
          battleMeta={towerResult.battleMeta}
          onDone={() => { onResetResult(); setSelectedFloor(null); }}
          onBackToArena={() => { onResetResult(); setSelectedFloor(null); }}
          onNext={towerResult.result?.winner === 'A' ? () => {
            const f = selectedFloor || (towerFloor + 1);
            onResetResult();
            setSelectedFloor(f + 1);
          } : undefined}
          onUpgradeTeam={onNavigateHeroes}
          outcomeContext={{
            mode: 'tower',
            myPower,
            floor: selectedFloor,
            isBoss: towerResult.isBoss,
            rewards: towerResult.result?.winner === 'A' ? towerResult.reward : null,
            isNewFloor: towerResult.isNewFloor,
            chestDrop: towerResult.bossChestDrop || null,
            lordXp: towerResult.result?.winner === 'A' ? 25 : 0,
            combatReport: towerResult.combatReport,
            teamSnapshot: towerResult.teamSnapshot,
          }}
        />
      )}
    </div>
  );
}

/**
 * lordLevel обязателен: переключатель режимов сам решает, открыта ли арена
 * (с 6 уровня лорда). Без него он берёт значение по умолчанию — 1 — и считает
 * PvP закрытым НАВСЕГДА. Из-за этого с карты нельзя было уйти на арену
 * напрямую: приходилось сперва зайти в подземелье или башню, где уровень
 * передавался, и уже оттуда переключаться.
 */
export function WorldMapTab({ userId, mapProgress, mapWorldUnlock, mapDailyAttempts, onBattle, mapBattleResult, mapBattleMeta, onResetMapBattle, battleMode, onBattleModeChange, towerFloor, pveTier = 0, lordLevel = 1, onNavigateHeroes }) {
  const { t } = useI18n();
  const [openWorld, setOpenWorld] = useState(null);

  if (openWorld !== null) {
    return (
      <WorldDetail
        world={WORLDS[openWorld]}
        worldIdx={openWorld}
        userId={userId}
        progress={mapProgress}
        mapDailyAttempts={mapDailyAttempts}
        onBattle={onBattle}
        onBack={() => setOpenWorld(null)}
        battleResult={mapBattleResult}
        battleMeta={mapBattleMeta}
        onResetBattle={onResetMapBattle}
        onNavigateHeroes={onNavigateHeroes}
      />
    );
  }

  return (
    <div className="tab-content">
      {!mapBattleResult && onBattleModeChange && (
        <BattleModeSwitcher battleMode={battleMode} onChange={onBattleModeChange} towerFloor={towerFloor} pveTier={pveTier} lordLevel={lordLevel} compact />
      )}
      <TabTitleRow titleImg={TAB_ICONS.map} title={t('battle.world.title')} helpId="tabs.map" />
      <p className="altar-desc">{t('battle.world.subtitle')}</p>
      <div className="world-cards">
        {WORLDS.map((w, i) => {
          const unlocked = mapProgress[w.id] ?? (i === 0 ? 0 : -1);
          // 1.9.39: карты независимы и открываются УРОВНЕМ ГЕРОЯ. Замок берём
          // с сервера (mapWorldUnlock) — тем же расчётом, что пускает в бой;
          // прогресс -1 остаётся фолбэком для старых снапшотов пользователя.
          const gate = mapWorldUnlock?.[w.id] || null;
          const isLocked = gate ? !gate.unlocked : unlocked < 0;
          // Закрытая карта (1.9.71) — отдельная причина замка, приходит с
          // сервера. Требование уровня к ней не относится вовсе.
          const isClosed = !!gate?.closed;
          const needLevel = gate?.need ?? w.unlockHeroLevel ?? 1;
          const done     = unlocked >= 9;
          const pct      = isLocked ? 0 : Math.round(((unlocked+1)/10)*100);
          return (
            <button key={w.id}
              className={`world-card ${isLocked ? 'world-card-locked' : ''}`}
              style={{ backgroundImage:`url(${w.bg})`, '--world-color': w.color, '--world-glow': w.glow }}
              onClick={() => !isLocked && setOpenWorld(i)}
              disabled={isLocked}
            >
              <div className="world-card-overlay" />
              <div className="world-card-content">
                {isLocked ? (
                  <>
                    <span className="world-lock-icon">🔒</span>
                    <p className="world-card-locked-hint">
                      {isClosed
                        ? t('battle.world.closed')
                        : gate ? t('battle.world.needHeroLevel', { n: needLevel }) : t('battle.world.passPrevWorld')}
                    </p>
                  </>
                ) : (
                  <>
                    <span className="world-card-icon">{w.icon}</span>
                    <h3 className="world-card-name">{t(`worldsMap.${w.id}.name`)}</h3>
                    <p className="world-card-sub">{t(`worldsMap.${w.id}.subtitle`)}</p>
                    <div className="world-progress-bar">
                      <div className="world-progress-fill" style={{ width:`${pct}%`, background: w.color }} />
                    </div>
                    <p className="world-progress-label">
                      {done ? t('battle.world.completed') : t('battle.world.levels', { n: unlocked+1 })}
                    </p>
                  </>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
