import React, { useState, useEffect, useCallback, useMemo, useRef, lazy, Suspense } from 'react';
import { createPortal } from 'react-dom';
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
import SeasonFinalePanel from '../components/SeasonFinalePanel';
import {
  fmt,
  fmtIncPerSec,
  ECON_SCALE as ECON_SCALE_UI,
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
  squadFromBattleTeam,
  battleTeamFromSquad,
} from '../app/gameUiShared';

const GUILD_BOSS_ART = '/images/alliance/boss/varkhan-battle.webp';

const BattleScene = lazy(() => import('../components/BattleScene'));

/** Enemy preview line with rarity (API may send rarity from buildEnemyHeroTeam). */
function formatEnemyPreviewName(enemy) {
  if (!enemy) return '';
  if (!enemy.rarity) return enemy.name;
  const rarityKey = normalizeHeroRarity(enemy.rarity);
  const label = RARITY_LABEL[rarityKey] || rarityKey;
  return `${enemy.name} · ${label}`;
}

function formatEnemyPreviewList(enemies) {
  return (enemies || []).map(formatEnemyPreviewName).join(', ');
}

export function BattleAnimationView(props) {
  return (
    <Suspense fallback={
      <div className="battle-scene battle-scene--loading" aria-busy="true">
        <p className="battle-scene__loading-msg">⚔️ Подготовка арены…</p>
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

export function WavesResultView({ result, onDone }) {
  return (
    <div className="battle-result battle-result--immersive">
      <div className="waves-result-sheet">
        <h2 className="waves-result-title">🌊 Волны боя</h2>
        <p className="waves-result-count">Пройдено волн: <b>{result.wavesWon}</b> / {result.maxWaves}</p>

        <div className="waves-result-list">
          {result.waves.map(w => (
            <div key={w.waveNum} className={`waves-result-row ${w.winner==='A' ? 'waves-row-win' : 'waves-row-lose'}`}>
              <span>Волна {w.waveNum}</span>
              <span>{w.winner==='A' ? '✅ Пройдена' : '❌ Провалена'}</span>
            </div>
          ))}
        </div>

        <div className="waves-result-reward">
          <p className="waves-result-reward-title">Награда:</p>
          <p>🪙 {fmt(result.reward.gold)} 🪵 {fmt(result.reward.wood)} 🪨 {fmt(result.reward.stone)}
            {result.reward.crystals > 0 && <> 💎 {fmt(result.reward.crystals)}</>}
          </p>
          {result.chestDrop && (
            <p className="battle-chest-drop">
              🎁 {result.chestDrop.name}{result.chestDrop.count > 1 ? ` ×${result.chestDrop.count}` : ''} — открой во вкладке «Сундук»
            </p>
          )}
        </div>

        <button className="btn btn-ghost waves-result-back" style={{width:'100%',marginTop:10}} onClick={onDone}>🏟 Вернуться на арену</button>
      </div>
    </div>
  );
}

export function BattleTeamPanel({ heroes, battleTeam }) {
  const teamHeroes = (battleTeam || []).map((uid) => heroes.find((h) => h.uid === uid) || null).filter(Boolean);
  const slots = squadFromBattleTeam(battleTeam);

  return (
    <div className="arena-hero-picker battle-team-panel">
      <div className="arena-hero-picker__head">
        <span className="arena-hero-picker__title">Боевой отряд</span>
        <span className="arena-hero-picker__count">{teamHeroes.length}/3</span>
      </div>
      <div className="arena-hero-picker__squad-frame">
        <div className="arena-hero-picker__slots">
          {[0, 1, 2].map((i) => {
            const h = slots[i] ? heroes.find((hero) => hero.uid === slots[i]) : null;
            const local = h ? (HERO_LOCAL[h.templateId] || {}) : {};
            const portrait = h ? heroArenaStanceSrc(h.templateId) : null;
            const portraitStyle = h ? heroCodexPortraitStyle(h.templateId) : undefined;
            const frameClass = h ? heroCodexFrameClass(h) : null;
            return (
              <div
                key={i}
                className={`arena-hero-picker__slot arena-hero-picker__slot--readonly ${h ? `arena-hero-picker__slot--filled arena-hero-picker__slot--${frameClass || 'common'}` : ''}`}
                aria-label={h ? `${h.name}, слот ${i + 1}` : `Слот ${i + 1} пуст`}
              >
                {h ? (
                  <>
                    <div className={`arena-hero-picker__portrait${frameClass ? ` arena-hero-picker__portrait--${frameClass}` : ''}`}>
                      {local.element && (
                        <span className="arena-hero-picker__element">{local.element}</span>
                      )}
                      <img
                        src={portrait}
                        alt={h.name}
                        style={portraitStyle}
                        onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }}
                      />
                    </div>
                    <span className="arena-hero-picker__slot-lvl">Ур.{h.level}</span>
                  </>
                ) : (
                  <span className="arena-hero-picker__slot-empty">—</span>
                )}
              </div>
            );
          })}
        </div>
      </div>
      {teamHeroes.length === 0 ? (
        <p className="arena-hero-picker__hint">Собери отряд из 3 героев во вкладке «Герои»</p>
      ) : teamHeroes.length < 3 ? (
        <p className="arena-hero-picker__hint">В отряде {teamHeroes.length} из 3 — добавь героев во вкладке «Герои»</p>
      ) : (
        <p className="arena-hero-picker__hint">Отряд готов к бою</p>
      )}
    </div>
  );
}

// ============================================================
//  АРЕНА — этажи монстров + выбор отряда
// ============================================================

export function MonstersFloorList({ pveTier, selectedFloor, onSelectFloor, renderFloorDetail }) {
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
        disabled={isLocked || isDone}
        onClick={() => onSelectFloor(floor)}
      >
        <span className="monsters-floor-row__left">
          <span className="monsters-floor-row__thumb">
            <img src={preview} alt="" onError={(e) => { e.target.src = TAB_ICONS.monsters; }} />
            {isBoss && <span className="monsters-floor-row__boss-badge">Босс</span>}
          </span>
          <span className="tower-floor-num">
            Этаж {floor}
          </span>
        </span>
        <span className="monsters-floor-row__status">
          {isDone && <span className="tower-floor-tag">✓ пройден</span>}
          {isCurrent && <span className="tower-floor-tag tower-floor-tag-next">▶ текущий</span>}
          {isLocked && <span className="tower-floor-tag">🔒</span>}
        </span>
      </button>
    );
  }

  return (
    <div className={`monsters-floor-panel${selectedFloor ? ' monsters-floor-panel--fight-open' : ''}`}>
      <div className="battle-floor-banner battle-floor-banner--monsters">
        <span className="battle-floor-banner__icon-wrap">
          <img className="dungeon-boss-tab-art" src={GUILD_BOSS_ART} alt="Вархан" />
        </span>
        <div className="battle-floor-banner__body">
          <p className="battle-floor-banner__title">Подземелье · пройдено {passedFloor}</p>
          <p className="battle-floor-banner__sub">
            Следующий этаж подземелья: {maxUnlocked}{maxUnlocked % 10 === 0 ? ' 👹 Босс' : ''}
          </p>
        </div>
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
            <span className="monsters-floor-collapsed__label">Этажи 1–{passedFloor} ✓</span>
            <span className="monsters-floor-collapsed__hint">Показать пройденные</span>
          </button>
        )}
        {passedExpanded && passedFloor > 0 && (
          <button
            type="button"
            className="monsters-floor-collapsed monsters-floor-collapsed--open"
            onClick={() => setPassedExpanded(false)}
          >
            <span className="monsters-floor-collapsed__label">Свернуть этажи 1–{passedFloor}</span>
          </button>
        )}
        {floors.map(renderFloorRow)}
      </div>

      {selectedFloor && typeof document !== 'undefined' && createPortal(
        <div className="floor-fight-dock" role="region" aria-label={`Бой — этаж ${selectedFloor}`}>
          {renderFloorDetail?.(selectedFloor)}
        </div>,
        document.body,
      )}
    </div>
  );
}

export function BattleModeSwitcher({ battleMode, onChange, towerFloor = 0, pveTier = 0, compact = false }) {
  return (
    <div className={`battle-mode-tabs battle-mode-tabs--scroll${compact ? ' battle-mode-tabs--compact' : ''}`}>
      <button type="button" className={`battle-mode-tab ${battleMode === 'monsters' ? 'battle-mode-tab--active' : ''}`} onClick={() => onChange('monsters')}>
        <span className="battle-mode-tab__icon-wrap"><img className="dungeon-boss-tab-art" src={GUILD_BOSS_ART} alt="Вархан" /></span>
        <span className="battle-mode-tab__label">Подземелье</span>
        {!compact && <span className="battle-mode-tab__sub">Эт. {(pveTier || 0) + 1}</span>}
      </button>
      <button type="button" className={`battle-mode-tab ${battleMode === 'pvp' ? 'battle-mode-tab--active' : ''}`} onClick={() => onChange('pvp')}>
        <span className="battle-mode-tab__icon-wrap"><NavIcon src={TAB_ICONS.battle} alt="" /></span>
        <span className="battle-mode-tab__label">PvP</span>
      </button>
      <button type="button" className={`battle-mode-tab ${battleMode === 'world' ? 'battle-mode-tab--active' : ''}`} onClick={() => onChange('world')}>
        <span className="battle-mode-tab__icon-wrap"><NavIcon src={TAB_ICONS.map} alt="" /></span>
        <span className="battle-mode-tab__label">Карта</span>
      </button>
      <button type="button" className={`battle-mode-tab ${battleMode === 'tower' ? 'battle-mode-tab--active' : ''}`} onClick={() => onChange('tower')}>
        <span className="battle-mode-tab__icon-wrap"><NavIcon src={TAB_ICONS.tower} alt="" /></span>
        <span className="battle-mode-tab__label">Башня</span>
        {!compact && <span className="battle-mode-tab__sub">Эт. {towerFloor + 1}</span>}
      </button>
    </div>
  );
}

export default function BattleTab({
  heroes, userId, pveTier, onPve, onPvp, onWaves,
  battleResult, battleMeta, battleChestDrop, battleBossChestDrop, battleReward, battleIsNewFloor, pvpOutcome,
  battleCombatReport, battleTeamSnapshot,
  wavesResult, opponentName,
  onResetResult, onResetWaves,
  arenaEnergy, arenaEnergyMax, msUntilNextArenaEnergy,
  battleTeam, season, seasonFinale, onUserUpdate,
  mapProgress, mapDailyAttempts, onMapBattle, mapBattleResult, mapBattleMeta, onResetMapBattle,
  towerFloor, onTowerFight, towerResult, onResetTowerResult,
  towerFightError, onClearTowerFightError,
  battleMode, onBattleModeChange,
  fightBusy = false,
}) {
  const selected = battleTeam || [];
  const setBattleMode = onBattleModeChange;
  const [focusTarget, setFocusTarget] = useState(null);
  const [pvePreview, setPvePreview] = useState(null);
  const [pvePreviewError, setPvePreviewError] = useState('');
  const [pvePreviewRetry, setPvePreviewRetry] = useState(0);
  const [pvpPreview, setPvpPreview] = useState(null);
  const passedFloor = pveTier || 0;
  const maxUnlocked = passedFloor + 1;
  const [selectedFloor, setSelectedFloor] = useState(null);

  useEffect(() => {
    if (battleMode !== 'monsters') {
      setSelectedFloor(null);
    }
  }, [battleMode]);

  const handleSelectFloor = useCallback((floor) => {
    setSelectedFloor(floor);
  }, []);

  useEffect(() => {
    if (!userId || battleResult || wavesResult || battleMode !== 'monsters' || !selectedFloor) return;
    let ignore = false;
    setPvePreview(null);
    setPvePreviewError('');
    api('/api/battle/pve-preview', { userId, floor: selectedFloor })
      .then((preview) => { if (!ignore) setPvePreview(preview); })
      .catch((error) => {
        if (ignore) return;
        setPvePreview(null);
        setPvePreviewError(error?.message || 'Не удалось загрузить противника.');
      });
    return () => { ignore = true; };
  }, [userId, battleResult, wavesResult, battleMode, selectedFloor, pvePreviewRetry]);

  useEffect(() => {
    if (!userId || battleResult || wavesResult || battleMode !== 'pvp') return;
    let ignore = false;
    api(`/api/battle/pvp-preview/${userId}`)
      .then((preview) => { if (!ignore) setPvpPreview(preview); })
      .catch(() => { if (!ignore) setPvpPreview(null); });
    return () => { ignore = true; };
  }, [userId, battleResult, wavesResult, battleMode]);

  const handleBackToArena = useCallback(() => {
    onResetResult();
    setSelectedFloor(null);
  }, [onResetResult]);

  const handleNextFloor = useCallback(() => {
    const floor = battleMeta?.floor;
    onResetResult();
    if (floor) setSelectedFloor(floor + 1);
  }, [battleMeta, onResetResult]);

  const enemyPreview = pvePreview?.enemies || [];
  const isBossFloor = selectedFloor && selectedFloor % 10 === 0;
  const pveFightDisabled = selected.length === 0 || selectedFloor !== maxUnlocked || !pvePreview?.battleId;
  const pveFightHint = pveFightDisabled
    ? pveFightDisabledReason({
      selectedCount: selected.length,
      selectedFloor,
      maxUnlocked,
      battleId: pvePreview?.battleId,
    })
    : null;
  const wavesHint = selected.length === 0 ? wavesDisabledReason({ selectedCount: 0 }) : null;
  const pvpFightDisabled = selected.length === 0 || arenaEnergy === 0 || !pvpPreview?.pvpSessionId;
  const pvpFightHint = pvpFightDisabled
    ? pvpFightDisabledReason({
      selectedCount: selected.length,
      arenaEnergy,
      pvpSessionId: pvpPreview?.pvpSessionId,
    })
    : null;

  if (battleMode === 'world') {
    return (
      <WorldMapTab
        userId={userId}
        mapProgress={mapProgress}
        mapDailyAttempts={mapDailyAttempts}
        onBattle={onMapBattle}
        mapBattleResult={mapBattleResult}
        mapBattleMeta={mapBattleMeta}
        onResetMapBattle={onResetMapBattle}
        battleMode={battleMode}
        onBattleModeChange={setBattleMode}
        towerFloor={towerFloor}
        pveTier={pveTier}
      />
    );
  }

  if (battleMode === 'tower') {
    return (
      <TowerTab
        heroes={heroes}
        userId={userId}
        towerFloor={towerFloor}
        pveTier={pveTier}
        battleTeam={battleTeam}
        onFight={onTowerFight}
        towerResult={towerResult}
        onResetResult={onResetTowerResult}
        fightError={towerFightError}
        onClearFightError={onClearTowerFightError}
        battleMode={battleMode}
        onBattleModeChange={setBattleMode}
        fightBusy={fightBusy}
      />
    );
  }

  return (
    <div className="tab-content tab-content--arena">
      <TabTitleRow titleImg={TAB_ICONS.battle} title="Арена" helpId="tabs.arena" />

      <SeasonFinalePanel userId={userId} finale={seasonFinale} onUserUpdate={onUserUpdate} />

      {!battleResult && !wavesResult ? (
        <>
          <BattleModeSwitcher battleMode={battleMode} onChange={setBattleMode} towerFloor={towerFloor} pveTier={pveTier} />

          <BattleTeamPanel heroes={heroes} battleTeam={selected} />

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
                selectedFloor={selectedFloor}
                onSelectFloor={handleSelectFloor}
                renderFloorDetail={() => (
                  <div className="monsters-floor-detail monsters-floor-detail--dock" style={{ '--world-color': isBossFloor ? '#c0392b' : '#e8b94d', '--world-glow': 'rgba(232,185,77,0.3)' }}>
                    <button
                      type="button"
                      className="monsters-floor-detail__close"
                      onClick={() => setSelectedFloor(null)}
                      aria-label="Закрыть"
                    >
                      ✕
                    </button>
                    <div className="stage-card-header">
                      <h3 className="stage-card-name">
                        Подземелье · этаж {selectedFloor}{isBossFloor ? ' 👹 Супер-монстр' : ''}
                      </h3>
                      {isBossFloor && (enemyPreview.find((e) => e.featured) || enemyPreview[0])?.image && (
                        <div className="monsters-floor-detail__boss-preview">
                          <img
                            src={(enemyPreview.find((e) => e.featured) || enemyPreview[0]).image}
                            alt={(enemyPreview.find((e) => e.featured) || enemyPreview[0]).name}
                          />
                        </div>
                      )}
                      <p className="stage-card-sub">
                        {isLockedFloor(selectedFloor, maxUnlocked)
                          ? 'Сначала пройди предыдущий этаж подземелья'
                          : enemyPreview.length > 0
                            ? `Противник: ${formatEnemyPreviewList(enemyPreview)}`
                            : 'Выбери отряд и начни бой'}
                      </p>
                      {pvePreview?.floorReward && selectedFloor === maxUnlocked && (
                        <p className="monsters-floor-reward">
                          🎁 За первое прохождение: {pvePreview.floorReward.name}
                        </p>
                      )}
                    </div>

                    {selected.length > 0 && enemyPreview.length > 0 && (
                      <div className="focus-target-row">
                        <span className="focus-target-label">🎯 Фокус-цель:</span>
                        <div className="focus-target-chips">
                          <button className={`focus-chip ${focusTarget===null?'focus-chip-active':''}`} onClick={()=>setFocusTarget(null)}>Без фокуса</button>
                          {enemyPreview.map((e) => (
                            <button key={e.templateId} className={`focus-chip ${focusTarget===e.name?'focus-chip-active':''}`}
                              onClick={()=>setFocusTarget(e.name)}>{formatEnemyPreviewName(e)}</button>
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
                        {isBossFloor ? '👹 Бой с боссом' : '⚔️ Бой'} — этаж {selectedFloor}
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
                          Повторить загрузку
                        </GameButton>
                      )}
                    </div>
                    <GameButton
                      type="button"
                      className="btn btn-ghost"
                      style={{marginTop:8}}
                      disabled={selected.length===0 || fightBusy}
                      loading={fightBusy}
                      debounceMs={800}
                      onClick={() => onWaves()}
                    >
                      🌊 Волны монстров — до поражения
                    </GameButton>
                    <DisabledCtaHint reason={wavesHint} />
                  </div>
                )}
              />
            </>
          )}

          {battleMode === 'pvp' && (
            <>
              <PvpSeasonPanel season={season} userId={userId} fmt={fmt} onUserUpdate={onUserUpdate} compact />

              {pvpPreview && (
                <div className="pvp-opponent-card">
                  <div className="pvp-opponent-card__head">
                    <span className="pvp-opponent-card__badge">Соперник</span>
                    <h3 className="pvp-opponent-card__name">{pvpPreview.opponentName}</h3>
                  </div>
                  <div className="pvp-opponent-card__power">
                    <span>⚡</span>
                    <b>{fmt(pvpPreview.power || 0)}</b>
                    <small>мощь</small>
                  </div>
                  <div className="pvp-opponent-card__roster">
                    {(pvpPreview.heroes || []).map((h, i) => (
                      <div key={i} className="pvp-opponent-card__hero">
                        {h.templateId ? (
                          <img src={heroThumbSrc(h.templateId)} alt="" onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }} />
                        ) : (
                          <span className="pvp-opponent-card__hero-ph">⚔️</span>
                        )}
                        <span className="pvp-opponent-card__hero-name">{h.name}</span>
                        <span className="pvp-opponent-card__hero-lvl">Ур.{h.level || '?'}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {arenaEnergy !== undefined && (
                <div className="arena-energy-row">
                  <span className="arena-energy-label">⚡ Энергия арены: {arenaEnergy}/{arenaEnergyMax}</span>
                  <InfoTip helpId="resources.energy" title="Энергия арены" />
                  {arenaEnergy < arenaEnergyMax && msUntilNextArenaEnergy > 0 && (
                    <span className="arena-energy-timer">+1 через {Math.ceil(msUntilNextArenaEnergy/60000)} мин</span>
                  )}
                </div>
              )}
              <div className="summon-buttons">
                <GameButton
                  type="button"
                  className="btn btn-red"
                  disabled={pvpFightDisabled}
                  loading={fightBusy}
                  debounceMs={800}
                  onClick={() => onPvp(pvpPreview.pvpSessionId)}
                >
                  🏆 PvP: Арена {arenaEnergy===0 ? '(нет энергии)' : ''}
                </GameButton>
                <DisabledCtaHint reason={pvpFightHint} />
              </div>
            </>
          )}
        </>
      ) : wavesResult ? (
        <WavesResultView result={wavesResult} onDone={onResetWaves} />
      ) : (
        <BattleAnimationView
          battleResult={battleResult}
          battleMeta={battleMeta}
          opponentName={opponentName}
          onDone={handleBackToArena}
          onBackToArena={handleBackToArena}
          onNext={battleResult?.winner === 'A' && !opponentName ? handleNextFloor : undefined}
          outcomeContext={{
            mode: opponentName ? 'pvp' : 'pve',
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

export function WorldDetail({ world, worldIdx, userId, progress, mapDailyAttempts, onBattle, onBack, battleResult, battleMeta, onResetBattle }) {
  const [selected, setSelected] = useState(null);
  const [stagePreview, setStagePreview] = useState(null);

  useEffect(() => {
    if (!userId || selected == null || battleResult) {
      setStagePreview(null);
      return;
    }
    let ignore = false;
    api('/api/battle/pve-preview', { userId, worldIdx, stageIdx: selected })
      .then((preview) => { if (!ignore) setStagePreview(preview); })
      .catch(() => { if (!ignore) setStagePreview(null); });
    return () => { ignore = true; };
  }, [userId, worldIdx, selected, battleResult]);

  const enemyPreview = stagePreview?.enemies || [];

  const unlocked = progress[world.id] ?? (worldIdx === 0 ? 0 : -1);
  const completedToday = new Set(mapDailyAttempts?.completed || []);
  // unlocked = индекс последнего ОТКРЫТОГО уровня (-1 = мир закрыт, 0 = только 1й открыт, 9 = все)

  const stageLabel = (i) => {
    if (i === 9) return 'БОСС';
    return `${worldIdx*10 + i + 1}`;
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
        <p className="world-title-sub">— Карта мира —</p>
        <h2 className="world-title-name">{world.name}</h2>
        <p className="world-title-sub">{world.subtitle}</p>
      </div>

      {/* Путь со ступеньками */}
      <div className="world-path">
        {PATH_POSITIONS.map((pos, i) => {
          const isOpen   = i <= unlocked;
          const isDone   = i < unlocked;
          const isBoss   = i === 9;
          const isActive = i === unlocked;
          const isSel    = selected === i;
          const isDailyDone = completedToday.has(`${worldIdx}:${i}`);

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
            <h3 className="stage-card-name">{world.stageNames[selected]}</h3>
            <p className="stage-card-sub">
              {selected === 9 ? '⚠️ Босс-битва' : `Этаж ${worldIdx*10+selected+1}`}
            </p>
          </div>
          <div className="stage-card-rewards">
            <span className="stage-card-reward"><ResourceIcon type="gold" size="sm" /> {fmt((80 + worldIdx*80 + selected*40) * ECON_SCALE_UI * 3)}</span>
            <span className="stage-card-reward"><ResourceIcon type="crystals" size="sm" /> {selected === 9 ? 30 : 5 + worldIdx*3 + selected*2}</span>
            {selected === 9 && <span className="stage-boss-reward">✨ Легендарная награда!</span>}
          </div>
          {enemyPreview.length > 0 && (
            <p className="stage-card-sub">
              Противник: {formatEnemyPreviewList(enemyPreview)}
            </p>
          )}
          <button className="stage-fight-btn" onClick={() => onBattle(worldIdx, selected)}>
            ⚔️ Сразиться
          </button>
        </div>
      )}

      {/* Результат боя */}
      {battleResult && (
        <div className="stage-result stage-result--battle">
          <BattleAnimationView
            battleResult={battleResult}
            battleMeta={battleMeta}
            onDone={onResetBattle}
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

export function TowerTab({
  heroes,
  userId,
  towerFloor,
  pveTier = 0,
  battleTeam,
  onFight,
  towerResult,
  onResetResult,
  battleMode,
  onBattleModeChange,
  fightBusy = false,
  fightError = null,
  onClearFightError,
}) {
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
        setFloorPreviewError(error?.message || 'Не удалось загрузить этаж.');
      });
    return () => { ignore = true; };
  }, [userId, selectedFloor, towerResult, floorPreviewRetry]);

  const enemyPreview = floorPreview?.enemies || [];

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
  const towerFightDisabled = !selectedHeroes.length || !floorPreview?.battleId;
  const towerFightHint = towerFightDisabled
    ? towerFightDisabledReason({
      selectedCount: selectedHeroes.length,
      battleId: floorPreview?.battleId,
    })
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

  return (
    <div className="tab-content">
      {!towerResult && onBattleModeChange && (
        <BattleModeSwitcher battleMode={battleMode} onChange={onBattleModeChange} towerFloor={towerFloor} pveTier={pveTier} compact />
      )}
      <TabTitleRow titleImg={TAB_ICONS.tower} title="Башня" helpId="tabs.tower" />

      <div className="battle-floor-banner battle-floor-banner--tower">
        <span className="battle-floor-banner__icon-wrap">
          <NavIcon src={TAB_ICONS.tower} alt="" />
        </span>
        <div className="battle-floor-banner__body">
          <p className="battle-floor-banner__title">Рекорд: этаж {towerFloor}</p>
          <p className="battle-floor-banner__sub">Следующий: {maxUnlocked} {maxUnlocked % 10 === 0 ? '(👹 Босс!)' : ''}</p>
        </div>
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
                    Этаж {floor}
                  </span>
                  {isDone && <span className="tower-floor-tag">✓ пройден</span>}
                  {isNext && <span className="tower-floor-tag tower-floor-tag-next">+💎 новый</span>}
                  {isLocked && <span className="tower-floor-tag">🔒</span>}
                </button>
              );
            })}
          </div>

          {selectedFloor && typeof document !== 'undefined' && createPortal(
            <div className="floor-fight-dock" role="region" aria-label={`Бой — этаж ${selectedFloor}`}>
              <div className="monsters-floor-detail monsters-floor-detail--dock" style={{ '--world-color': isBossFloor?'#c0392b':'#e8b94d', '--world-glow': 'rgba(232,185,77,0.3)' }}>
                <button
                  type="button"
                  className="monsters-floor-detail__close"
                  onClick={() => { onClearFightError?.(); setSelectedFloor(null); }}
                  aria-label="Закрыть"
                >
                  ✕
                </button>
                <div className="stage-card-header">
                  <h3 className="stage-card-name">Башня · этаж {selectedFloor} {isBossFloor ? '👹 Босс' : ''}</h3>
                  <p className="stage-card-sub">Боевой отряд: {selectedHeroes.length}/3</p>
                </div>
                <div className="stage-card-rewards">
                  <span className="stage-card-reward"><ResourceIcon type="gold" size="sm" /> {fmt((70 + selectedFloor * 15) * ECON_SCALE_UI)}</span>
                  <span className="stage-card-reward"><ResourceIcon type="crystals" size="sm" /> {isBossFloor ? 15 : 5}</span>
                  {isBossFloor && <span className="stage-card-reward"><ResourceIcon type="iron" size="sm" /> {fmt(Math.floor(5 + selectedFloor * 0.8) * ECON_SCALE_UI)}</span>}
                  {isBossFloor && <span className="stage-boss-reward">👹 Сундук босса</span>}
                </div>
                <BattleTeamPanel heroes={heroes} battleTeam={selectedHeroes} />
                {selectedHeroes.length === 0 && (
                  <p className="arena-hero-picker__hint">Собери отряд во вкладке «Герои»</p>
                )}
                {selectedHeroes.length > 0 && enemyPreview.length > 0 && (
                  <div className="focus-target-row">
                    <span className="focus-target-label">🎯 Фокус-цель:</span>
                    <div className="focus-target-chips">
                      <button className={`focus-chip ${focusTarget===null?'focus-chip-active':''}`} onClick={()=>setFocusTarget(null)}>Без фокуса</button>
                      {enemyPreview.map((e) => (
                        <button key={e.templateId} className={`focus-chip ${focusTarget===e.name?'focus-chip-active':''}`}
                          onClick={()=>setFocusTarget(e.name)}>{formatEnemyPreviewName(e)}</button>
                      ))}
                    </div>
                  </div>
                )}
                {enemyPreview.length > 0 && (
                  <p className="altar-desc" style={{ marginBottom: 8 }}>
                    Противник: {formatEnemyPreviewList(enemyPreview)}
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
                      ⚠️ {fightError.message || 'Сессия боя не найдена'}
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
                        🔁 Начать бой заново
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
                  ⚔️ Сразиться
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
                    Повторить загрузку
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
          outcomeContext={{
            mode: 'tower',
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

export function WorldMapTab({ userId, mapProgress, mapDailyAttempts, onBattle, mapBattleResult, mapBattleMeta, onResetMapBattle, battleMode, onBattleModeChange, towerFloor, pveTier = 0 }) {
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
      />
    );
  }

  return (
    <div className="tab-content">
      {!mapBattleResult && onBattleModeChange && (
        <BattleModeSwitcher battleMode={battleMode} onChange={onBattleModeChange} towerFloor={towerFloor} pveTier={pveTier} compact />
      )}
      <TabTitleRow titleImg={TAB_ICONS.map} title="Карта мира" helpId="tabs.map" />
      <p className="altar-desc">Сразись с врагами и открой новые земли Эрадона</p>
      <div className="world-cards">
        {WORLDS.map((w, i) => {
          const unlocked = mapProgress[w.id] ?? (i === 0 ? 0 : -1);
          const isLocked = unlocked < 0;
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
                    <p className="world-card-locked-hint">Пройди предыдущий мир</p>
                  </>
                ) : (
                  <>
                    <span className="world-card-icon">{w.icon}</span>
                    <h3 className="world-card-name">{w.name}</h3>
                    <p className="world-card-sub">{w.subtitle}</p>
                    <div className="world-progress-bar">
                      <div className="world-progress-fill" style={{ width:`${pct}%`, background: w.color }} />
                    </div>
                    <p className="world-progress-label">
                      {done ? '✅ Завершён' : `${unlocked+1}/10 уровней`}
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
