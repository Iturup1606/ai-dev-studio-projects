import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import BattleSprite from './BattleSprite';
import {
  resolveEntryFx,
  isOffensiveEntry,
  STATUS_META,
  resolveBattleVfx,
  heroClassForAttacker,
  projectileDuration,
  isMeleeFx,
} from '../utils/battleEffects';
import {
  GroundFxLive,
  ProjectileLive,
  ImpactLive,
  SlashLive,
  ActionBadgeLive,
  StatusIconLive,
} from './BattleFxLive';
import { arenaLayoutStyle } from '../utils/battleArenaLayouts';
import BattleOutcomePanel from './BattleOutcomePanel';
import './BattleScene.css';
import BattleArenaAmbience from './BattleArenaAmbience';

const BOSS_BATTLE_STANCES = import.meta.glob('../assets/monsters/battle-stance/*.png', {
  eager: true,
  import: 'default',
});

function getBossBattleStance(templateId) {
  if (!templateId?.startsWith('boss_')) return null;
  return BOSS_BATTLE_STANCES[`../assets/monsters/battle-stance/${templateId}.png`] || null;
}

const BATTLE_BG_VER = '16';

/** Пул фонов — только arena-стиль (плоская арена + дальний декор) */
const BATTLE_BG_POOLS = {
  forest: ['forest-arena-dark', 'forest-arena', 'forest-clash'],
  desert: ['desert-arena-dark', 'desert-arena', 'desert-storm'],
  winter: ['winter-arena-dark', 'winter-arena', 'ice-battlefield'],
  ruins: ['ruins-arena', 'dark-ruins'],
  'pvp-desert': ['desert-arena-dark', 'desert-storm'],
  'pvp-castle': ['castle-arena', 'castle-siege'],
};

const DEFAULT_BATTLE_BG = '/images/battle-bg/forest-arena-dark.jpg';

const BATTLE_BG_FALLBACK = {
  forest: DEFAULT_BATTLE_BG,
  desert: '/images/battle-bg/desert-arena-dark.jpg',
  winter: '/images/battle-bg/winter-arena-dark.jpg',
  ruins: DEFAULT_BATTLE_BG,
  'pvp-desert': '/images/battle-bg/desert-arena-dark.jpg',
  'pvp-castle': '/images/battle-bg/castle-arena.jpg',
};

function pickBattleBg(theme) {
  const pool = BATTLE_BG_POOLS[theme] || BATTLE_BG_POOLS.forest;
  const slug = pool[Math.floor(Math.random() * pool.length)];
  const q = `?v=${BATTLE_BG_VER}`;
  return {
    slug,
    webp: `/images/battle-bg/${slug}.webp${q}`,
    jpg: `/images/battle-bg/${slug}.jpg${q}`,
  };
}
const ENEMY_ICONS = ['👹', '🐺', '💀'];

function classifyHit(entry) {
  if (entry.isCounter && entry.kind !== 'dodge' && entry.kind !== 'heal') {
    return { color: '#ff9d3d', size: '15px', icon: '🪨' };
  }
  switch (entry.kind) {
    case 'dodge':    return { color: '#9aa3ad', size: '13px', icon: '💨' };
    case 'crit':     return { color: '#ff6b1a', size: '18px', icon: '💥' };
    case 'heal':     return { color: '#6fcf97', size: '14px', icon: '💚' };
    case 'aoe':      return { color: '#7b7bff', size: '14px', icon: '🌀' };
    case 'ultimate': return { color: '#ff3355', size: '18px', icon: '🌟' };
    case 'power':    return { color: '#e0b040', size: '14px', icon: '⚡' };
    default:         return { color: '#ff4444', size: '14px', icon: '' };
  }
}

function isMountedHero(unit, heroesCatalog) {
  if (!unit?.templateId) return false;
  const cat = heroesCatalog.find((h) => h.templateId === unit.templateId);
  return cat?.class === 'конница';
}

function portraitForName(name, heroesCatalog, heroAssets) {
  const cat = heroesCatalog.find((h) => h.name === name);
  if (!cat) return null;
  const local = heroAssets[cat.templateId] || {};
  return local.battleStance || local.battlePortrait || local.portrait || cat.image || null;
}

function portraitForUnit(unit, heroesCatalog, heroAssets, enemyMeta) {
  const meta = enemyMeta?.find((e) => e.name === unit.name);

  if (unit.templateId?.startsWith('boss_')) {
    const bossStance = getBossBattleStance(unit.templateId);
    if (bossStance) return bossStance;
  }

  if (unit.templateId) {
    const local = heroAssets[unit.templateId] || {};
    if (local.battleStance) return local.battleStance;
    if (local.battlePortrait) return local.battlePortrait;
    if (local.portrait) return local.portrait;
    const cat = heroesCatalog.find((h) => h.templateId === unit.templateId);
    if (cat?.image) return cat.image;
  }

  if (unit.image) return unit.image;
  if (meta?.image) return meta.image;

  const byName = portraitForName(unit.name, heroesCatalog, heroAssets);
  return byName || '/images/heroes/placeholder.png';
}

function BattleUnit({
  unitKey,
  name,
  hp,
  maxHp,
  image,
  icon,
  slotIndex,
  side,
  isAttacking,
  isHit,
  isHealing,
  attackKind,
  damages,
  flipSprite,
  isMounted,
  groundFx,
  groundCrack,
  statuses,
  impactFx,
  impactSlam,
  showSlash,
  isDead,
  usesBattleSprite,
  usesBattleStance,
  isMonsterSprite,
  isBossSprite,
}) {
  const slotClass = [
    'battle-unit-slot',
    `battle-unit-slot--${slotIndex}`,
    isMounted ? 'battle-unit-slot--mounted' : '',
    isBossSprite ? 'battle-unit-slot--boss' : '',
  ].filter(Boolean).join(' ');

  if (isDead) {
    return <div className={`${slotClass} battle-unit-slot--dead`} aria-hidden data-slot={slotIndex} />;
  }

  const pct = Math.max(0, Math.min(100, (hp / maxHp) * 100));
  const isAlive = !isAttacking && !isHit && !isHealing && !showSlash;

  return (
    <div
      className={slotClass}
      data-combatant={name}
      style={{ '--idle-delay': `${slotIndex * 0.38 + (side === 'B' ? 0.15 : 0)}s` }}
    >
      {groundFx && <GroundFxLive type={groundFx} crack={groundCrack} />}
      <div
        className={[
          'battle-unit',
          `battle-unit--${side === 'A' ? 'ally' : 'enemy'}`,
          isAttacking ? 'battle-unit--attacking' : '',
          isHit ? 'battle-unit--hit' : '',
          isHealing ? 'battle-unit--healing' : '',
          showSlash ? 'battle-unit--slash' : '',
          isAlive ? 'battle-unit--alive' : '',
        ].filter(Boolean).join(' ')}
      >
        {isAttacking && attackKind && <ActionBadgeLive kind={attackKind} />}
        {statuses.length > 0 && (
          <div className="battle-status-row" aria-label="Статусы">
            {statuses.map((s) => {
              const meta = STATUS_META[s.type] || { icon: '✦', label: 'Статус', color: '#fff', isDebuff: true };
              return (
                <StatusIconLive
                  key={`${s.type}-${s.appliedAt || 0}`}
                  type={s.type}
                  label={meta.label}
                  isDebuff={meta.isDebuff}
                  isNew={s.isNew}
                />
              );
            })}
          </div>
        )}
        <div className="battle-unit__hp-wrap">
          <span className="battle-unit__hp-text">{Math.max(0, Math.floor(hp))}/{maxHp}</span>
          <div className="battle-unit__hp-bar">
            <div className="battle-unit__hp-fill" style={{ width: `${pct}%` }} />
          </div>
        </div>
        <div className={`battle-unit__sprite-wrap${isMounted ? ' battle-unit__sprite-wrap--mounted' : ''}`}>
          <div className="battle-unit__shadow" />
          <div className="battle-unit__ground-contact" aria-hidden />
          <div className="battle-unit__sprite-body">
          {image ? (
            <BattleSprite
              src={image}
              flip={flipSprite}
              isBattleAsset={usesBattleSprite !== false}
              isStance={usesBattleStance}
              isMonster={isMonsterSprite}
              isBoss={isBossSprite}
            />
          ) : (
            <span className="battle-unit__icon">{icon}</span>
          )}
          </div>
          {damages.map((d) => (
            <span
              key={d.id}
              className={`battle-damage-float ${d.kind === 'heal' ? 'battle-damage-float--heal' : ''} ${d.kind === 'dodge' ? 'battle-damage-float--dodge' : ''}`}
              style={{ color: d.color, fontSize: d.size }}
            >
              {d.text}
            </span>
          ))}
          {impactFx && <ImpactLive type={impactFx} slam={impactSlam} />}
          {showSlash && <SlashLive />}
        </div>
      </div>
    </div>
  );
}

const TEAM_SLOTS = 3;

/** Расстановка врагов: 1 — центр, 2 — фланги, без «призраков» в пустых слотах */
function arrangeTeamInSlots(team, side) {
  if (side === 'B') {
    if (team.length === 1) return [null, team[0], null];
    if (team.length === 2) return [team[0], null, team[1]];
  }
  return Array.from({ length: TEAM_SLOTS }, (_, i) => team[i] ?? null);
}

function renderTeamSlots(team, side, hpMap, heroesCatalog, heroAssets, ctx, enemyMeta) {
  return arrangeTeamInSlots(team, side).map((h, slotIndex) => {
    if (!h) {
      return (
        <div
          key={`${side}-empty-${slotIndex}`}
          className={`battle-unit-slot battle-unit-slot--${slotIndex} battle-unit-slot--empty`}
          aria-hidden
        >
          <div className="battle-unit-slot__ghost" />
        </div>
      );
    }
    const curHp = hpMap[h.name] ?? h.maxHp;
    const meta = side === 'B' ? enemyMeta : null;
    const local = heroAssets[h.templateId] || {};
    const bossStance = getBossBattleStance(h.templateId);
    const img = portraitForUnit(h, heroesCatalog, heroAssets, meta);
    const isBossSprite = !!(bossStance && img === bossStance);
    const usesBattleStance = !!(local.battleStance && img === local.battleStance) || isBossSprite;
    const usesBattleSprite = usesBattleStance
      || !!(local.battlePortrait && img === local.battlePortrait)
      || isBossSprite;
    const isMonsterSprite = isBossSprite || !!(img && String(img).includes('/monsters/') && !usesBattleStance);
    return (
      <BattleUnit
        key={h.name}
        unitKey={`${side}-${h.name}`}
        name={h.name}
        hp={curHp}
        maxHp={h.maxHp}
        image={img}
        usesBattleSprite={usesBattleSprite}
        usesBattleStance={usesBattleStance}
        isMonsterSprite={isMonsterSprite}
        isBossSprite={isBossSprite}
        icon={side === 'B' ? ENEMY_ICONS[slotIndex % ENEMY_ICONS.length] : undefined}
        slotIndex={slotIndex}
        side={side}
        isDead={curHp <= 0}
        isAttacking={ctx.active?.side === side && ctx.active.name === h.name}
        attackKind={ctx.active?.side === side && ctx.active.name === h.name ? ctx.active.kind : null}
        isHit={ctx.hit?.side === side && ctx.hit.name === h.name}
        isHealing={ctx.healing?.side === side && ctx.healing.name === h.name}
        damages={ctx.damagesFor(side, h.name)}
        flipSprite={side === 'B'}
        groundFx={ctx.groundFxFor(side, h.name)}
        groundCrack={ctx.groundCrackFor(side, h.name)}
        impactFx={ctx.impactFxFor(side, h.name)}
        impactSlam={ctx.impactSlamFor(side, h.name)}
        showSlash={ctx.slashFor(side, h.name)}
        statuses={ctx.statusesFor(side, h.name)}
        isMounted={isMountedHero(h, heroesCatalog)}
      />
    );
  });
}
export default function BattleScene({
  battleResult,
  opponentName,
  onDone,
  outcomeContext,
  heroesCatalog,
  heroAssets,
  fmt,
  battleMeta,
}) {
  const [speed, setSpeed] = useState(1);
  const [animIndex, setAnimIndex] = useState(0);
  const [hpA, setHpA] = useState({});
  const [hpB, setHpB] = useState({});
  const [currentRound, setCurrentRound] = useState(1);
  const [damageNumbers, setDamageNumbers] = useState([]);
  const [active, setActive] = useState(null);
  const [hit, setHit] = useState(null);
  const [healing, setHealing] = useState(null);
  const [shake, setShake] = useState(false);
  const [skipped, setSkipped] = useState(false);
  const [skillFlash, setSkillFlash] = useState(null);
  const [unitStatuses, setUnitStatuses] = useState({});
  const [groundFxMap, setGroundFxMap] = useState({});
  const [impactFxMap, setImpactFxMap] = useState({});
  const [slashMap, setSlashMap] = useState({});
  const [projectile, setProjectile] = useState(null);
  const [ultimateGlow, setUltimateGlow] = useState(false);
  const [bg, setBg] = useState(() => pickBattleBg('forest').webp);
  const [bgJpg, setBgJpg] = useState(() => pickBattleBg('forest').jpg);
  const [bgSlug, setBgSlug] = useState('forest-arena-dark');
  const [bgTheme, setBgTheme] = useState('forest');
  const [bgFallback, setBgFallback] = useState(null);
  const dmgIdRef = useRef(0);
  const fxIdRef = useRef(0);
  const lastRoundRef = useRef(1);

  const isPvp = !!opponentName;

  useEffect(() => {
    if (!battleResult) return;
    const initA = {};
    const initB = {};
    battleResult.teamAResult.forEach((h) => { initA[h.name] = h.maxHp; });
    battleResult.teamBResult.forEach((h) => { initB[h.name] = h.maxHp; });
    setHpA(initA);
    setHpB(initB);
    setAnimIndex(0);
    setDamageNumbers([]);
    setActive(null);
    setHit(null);
    setHealing(null);
    setSkipped(false);
    setSkillFlash(null);
    setUnitStatuses({});
    setGroundFxMap({});
    setImpactFxMap({});
    setSlashMap({});
    setProjectile(null);
    setUltimateGlow(false);
    setCurrentRound(1);
    lastRoundRef.current = 1;
    setBgFallback(null);

    let theme = battleMeta?.backgroundTheme;
    if (!theme) {
      theme = isPvp ? 'pvp-desert' : 'forest';
    }
    setBgTheme(theme);
    const picked = pickBattleBg(theme);
    setBgSlug(picked.slug);
    setBg(picked.webp);
    setBgJpg(picked.jpg);
  }, [battleResult, isPvp, battleMeta]);

  useEffect(() => {
    if (!battleResult || skipped) return;
    const log = battleResult.log || [];
    if (animIndex >= log.length) {
      setActive(null);
      setHit(null);
      setHealing(null);
      return undefined;
    }

    const baseDelay = Math.max(280, Math.min(1800, 12000 / Math.max(1, log.length)));
    const delay = baseDelay / speed;

    const timer = setTimeout(() => {
      const entry = log[animIndex];
      const attackerIsA = battleResult.teamAResult.some((h) => h.name === entry.attacker);
      const targetSide = attackerIsA ? 'B' : 'A';
      const attackerSide = attackerIsA ? 'A' : 'B';
      const targetKey = `${targetSide}-${entry.target}`;

      if (entry.round) {
        setCurrentRound(entry.round);
        if (entry.round > lastRoundRef.current) {
          lastRoundRef.current = entry.round;
          setUnitStatuses((prev) => {
            const next = {};
            Object.entries(prev).forEach(([key, list]) => {
              const filtered = list.filter((s) => s.expiresRound > entry.round);
              if (filtered.length) next[key] = filtered;
            });
            return next;
          });
        }
      }

      if (targetSide === 'B') {
        setHpB((prev) => ({ ...prev, [entry.target]: entry.targetHpLeft }));
      } else {
        setHpA((prev) => ({ ...prev, [entry.target]: entry.targetHpLeft }));
      }

      const offensive = isOffensiveEntry(entry);
      if (offensive) {
        const kind = entry.skillName ? 'skill' : 'attack';
        setActive({ side: attackerIsA ? 'A' : 'B', name: entry.attacker, kind });
        setHit({ side: targetSide, name: entry.target });
        setHealing(null);
      } else if (entry.kind === 'heal') {
        setActive({ side: targetSide, name: entry.target, kind: 'heal' });
        setHit(null);
        setHealing({ side: targetSide, name: entry.target });
      } else {
        setActive(null);
        setHit(null);
        setHealing(null);
      }

      const hitInfo = classifyHit(entry);
      const dmgId = ++dmgIdRef.current;
      let text;
      let kind = entry.kind || 'hit';
      if (kind === 'dodge') text = 'Промах!';
      else if (kind === 'heal') text = `+${Math.abs(entry.damage)}`;
      else text = hitInfo.icon ? `${hitInfo.icon} -${entry.damage}` : `-${entry.damage}`;

      const float = {
        id: dmgId,
        unitKey: targetKey,
        text,
        color: hitInfo.color,
        size: hitInfo.size,
        kind,
      };
      setDamageNumbers((prev) => [...prev, float]);
      setTimeout(() => {
        setDamageNumbers((prev) => prev.filter((d) => d.id !== dmgId));
      }, 1000 / speed);

      if (entry.skillName) {
        setSkillFlash({ name: entry.skillName, side: attackerIsA ? 'A' : 'B' });
        setTimeout(() => setSkillFlash(null), 700 / speed);
      }

      const fx = resolveEntryFx(entry);
      const fxType = fx.groundFx;
      const heroClass = heroClassForAttacker(
        entry.attacker,
        battleResult.teamAResult,
        battleResult.teamBResult,
        heroesCatalog,
      );
      const vfx = resolveBattleVfx(entry, heroClass);
      const projDuration = projectileDuration(vfx, speed);
      const impactDelay = vfx.live ? projDuration : 0;

      if (vfx.live) {
        setProjectile({
          type: vfx.projectile || fxType,
          weapon: vfx.weapon,
          fromSide: attackerSide,
          multi: vfx.multi || 1,
          variant: vfx.impact,
        });
        setTimeout(() => setProjectile(null), projDuration + 80);
      } else {
        setProjectile(null);
      }

      if (fxType && isMeleeFx(fxType) && offensive && !vfx.live) {
        const slashId = ++fxIdRef.current;
        setSlashMap((prev) => ({ ...prev, [targetKey]: slashId }));
        setTimeout(() => {
          setSlashMap((prev) => {
            if (prev[targetKey] !== slashId) return prev;
            const next = { ...prev };
            delete next[targetKey];
            return next;
          });
        }, 500 / speed);
      }

      if (fx.groundFx || vfx.crack) {
        const fxId = ++fxIdRef.current;
        const gType = fx.groundFx || (vfx.crack ? 'physical' : null);
        const showGround = () => {
          setGroundFxMap((prev) => ({
            ...prev,
            [targetKey]: { type: gType, id: fxId, crack: vfx.crack },
          }));
          setTimeout(() => {
            setGroundFxMap((prev) => {
              if (prev[targetKey]?.id !== fxId) return prev;
              const next = { ...prev };
              delete next[targetKey];
              return next;
            });
          }, (vfx.crack ? 1800 : 1400) / speed);
        };
        if (impactDelay > 0) setTimeout(showGround, impactDelay);
        else showGround();
      }

      if (offensive && (fxType || vfx.impact)) {
        const impactId = ++fxIdRef.current;
        const impactType = vfx.impact === 'slam' ? 'physical' : (vfx.impact || fxType || 'physical');
        const showImpact = () => {
          setImpactFxMap((prev) => ({
            ...prev,
            [targetKey]: { type: impactType, id: impactId, slam: vfx.impact === 'slam' },
          }));
          setTimeout(() => {
            setImpactFxMap((prev) => {
              if (prev[targetKey]?.id !== impactId) return prev;
              const next = { ...prev };
              delete next[targetKey];
              return next;
            });
          }, (vfx.impact === 'slam' ? 750 : 600) / speed);
        };
        if (impactDelay > 0) setTimeout(showImpact, impactDelay);
        else showImpact();
      }

      if (fx.status && fx.duration > 0) {
        const expiresRound = (entry.round || currentRound) + fx.duration;
        const appliedAt = Date.now();
        setUnitStatuses((prev) => {
          const existing = (prev[targetKey] || []).filter((s) => s.type !== fx.status);
          return {
            ...prev,
            [targetKey]: [...existing, { type: fx.status, expiresRound, appliedAt, isNew: true }],
          };
        });
        setTimeout(() => {
          setUnitStatuses((prev) => {
            const list = prev[targetKey];
            if (!list) return prev;
            return {
              ...prev,
              [targetKey]: list.map((s) => (s.appliedAt === appliedAt ? { ...s, isNew: false } : s)),
            };
          });
        }, 800 / speed);
      }

      if (kind === 'ultimate') {
        setUltimateGlow(true);
        setTimeout(() => setUltimateGlow(false), 600 / speed);
      }

      if (kind === 'crit' || kind === 'ultimate' || entry.damage > 500 || vfx.crack) {
        setShake(true);
        setTimeout(() => setShake(false), kind === 'ultimate' || vfx.crack ? 380 : 220);
      }

      setAnimIndex((i) => i + 1);
    }, delay);

    return () => clearTimeout(timer);
  }, [animIndex, battleResult, skipped, speed, currentRound]);

  function handleSkip() {
    if (!battleResult) return;
    setSkipped(true);
    const fA = {};
    const fB = {};
    battleResult.teamAResult.forEach((h) => { fA[h.name] = h.hpLeft; });
    battleResult.teamBResult.forEach((h) => { fB[h.name] = h.hpLeft; });
    setHpA(fA);
    setHpB(fB);
    setAnimIndex(battleResult.log.length);
    setDamageNumbers([]);
    setActive(null);
    setHit(null);
    setHealing(null);
    setGroundFxMap({});
    setImpactFxMap({});
    setSlashMap({});
    setProjectile(null);
    setUltimateGlow(false);
    const lastRound = battleResult.log?.length
      ? battleResult.log[battleResult.log.length - 1].round
      : 1;
    setCurrentRound(lastRound || 1);
  }

  if (!battleResult) return null;

  const playbackDone = skipped || animIndex >= (battleResult.log?.length || 0);
  const isWin = battleResult.winner === 'A';
  const isDraw = battleResult.winner === 'draw';
  const outcomeTitle = isWin ? '🏆 Победа!' : isDraw ? '⚖️ Ничья' : '💀 Поражение';
  const outcomeClass = isWin ? 'battle-outcome-card--win' : isDraw ? 'battle-outcome-card--draw' : 'battle-outcome-card--lose';

  const teamAHpTotal = battleResult.teamAResult.reduce((s, h) => s + (hpA[h.name] ?? h.maxHp), 0);
  const teamAMaxTotal = battleResult.teamAResult.reduce((s, h) => s + h.maxHp, 0);
  const teamBHpTotal = battleResult.teamBResult.reduce((s, h) => s + (hpB[h.name] ?? h.maxHp), 0);
  const teamBMaxTotal = battleResult.teamBResult.reduce((s, h) => s + h.maxHp, 0);

  function damagesFor(side, name) {
    const key = `${side}-${name}`;
    return damageNumbers.filter((d) => d.unitKey === key);
  }

  function statusesFor(side, name) {
    const key = `${side}-${name}`;
    return (unitStatuses[key] || []).map((s) => ({ type: s.type, appliedAt: s.appliedAt, isNew: s.isNew }));
  }

  function groundFxFor(side, name) {
    const key = `${side}-${name}`;
    return groundFxMap[key]?.type || null;
  }

  function groundCrackFor(side, name) {
    const key = `${side}-${name}`;
    return !!groundFxMap[key]?.crack;
  }

  function impactFxFor(side, name) {
    const key = `${side}-${name}`;
    return impactFxMap[key]?.type || null;
  }

  function impactSlamFor(side, name) {
    const key = `${side}-${name}`;
    return !!impactFxMap[key]?.slam;
  }

  function slashFor(side, name) {
    const key = `${side}-${name}`;
    return !!slashMap[key];
  }

  return createPortal(
    <div className="battle-result battle-result--immersive">
      {opponentName && !playbackDone && <p className="battle-result__opponent">Соперник: {opponentName}</p>}

      {battleResult.powerA !== undefined && !playbackDone && (
        <div className="power-vs-row">
          <div className="power-vs-side">
            <span className="power-vs-label">Твоя сила</span>
            <span className="power-vs-val power-vs-val-a">⚡ {fmt(battleResult.powerA)}</span>
          </div>
          <span className="power-vs-mid">
            {battleResult.powerA > battleResult.powerB ? '🔺' : battleResult.powerA < battleResult.powerB ? '🔻' : '➖'}
          </span>
          <div className="power-vs-side">
            <span className="power-vs-label">Сила врага</span>
            <span className="power-vs-val power-vs-val-b">⚡ {fmt(battleResult.powerB)}</span>
          </div>
        </div>
      )}

      <div className={`battle-scene battle-scene--immersive${playbackDone ? ' battle-scene--ended' : ''}`}>
        {!playbackDone && (
        <div className="battle-scene__controls">
          <span className="battle-scene__speed-label">Скорость:</span>
          {[1, 2, 3].map((s) => (
            <button
              key={s}
              type="button"
              className={`battle-scene__speed-btn ${speed === s ? 'battle-scene__speed-btn--active' : ''}`}
              onClick={() => setSpeed(s)}
            >
              x{s}
            </button>
          ))}
          <button type="button" className="battle-scene__speed-btn" onClick={handleSkip} style={{ marginLeft: 'auto' }}>
            ⏭ Пропустить
          </button>
        </div>
        )}

        {skillFlash && (
          <div className={`battle-skill-flash battle-skill-flash--${skillFlash.side === 'A' ? 'ally' : 'enemy'}`}>
            ⚡ {skillFlash.name}
          </div>
        )}

        <div
          className={`battle-arena battle-arena--theme-${bgTheme} battle-arena--immersive`}
          data-bg-slug={bgSlug}
          style={arenaLayoutStyle(bgSlug)}
        >
          <div className="battle-arena__stage">
            <div className={`battle-arena__board${shake ? ' battle-arena__board--shake' : ''}${ultimateGlow ? ' battle-arena__board--ultimate' : ''}`}>
              <img
              className="battle-arena__bg"
              src={bgFallback || bg}
              alt=""
              onError={() => {
                if (!bgFallback && bg.includes('.webp')) setBg(bgJpg);
                else if (!bgFallback) setBgFallback(BATTLE_BG_FALLBACK[bgTheme] || DEFAULT_BATTLE_BG);
              }}
            />
            <BattleArenaAmbience theme={bgTheme} slug={bgSlug} />
            <div className="battle-arena__vignette" />
            <div className="battle-arena__ground" aria-hidden />

            <div className="battle-round-badge">
              <span className="battle-round-badge__icon">🛡️</span>
              <span>Раунд {currentRound}</span>
            </div>

            <div className="battle-team-bars">
              <div className="battle-team-bar">
                <div
                  className="battle-team-bar__fill battle-team-bar__fill--ally"
                  style={{ width: `${teamAMaxTotal ? Math.round(teamAHpTotal / teamAMaxTotal * 100) : 0}%` }}
                />
              </div>
              <div className="battle-team-bar">
                <div
                  className="battle-team-bar__fill battle-team-bar__fill--enemy"
                  style={{ width: `${teamBMaxTotal ? Math.round(teamBHpTotal / teamBMaxTotal * 100) : 0}%` }}
                />
              </div>
            </div>

            <div className="battle-field">
              {projectile && (
                Array.from({ length: projectile.multi || 1 }, (_, i) => (
                  <ProjectileLive
                    key={`proj-${i}`}
                    type={projectile.type}
                    weapon={projectile.weapon}
                    fromSide={projectile.fromSide}
                    index={i}
                    total={projectile.multi || 1}
                    variant={projectile.variant}
                  />
                ))
              )}
              <div className="battle-side battle-side--allies">
                <div className="battle-formation battle-formation--side">
                  {renderTeamSlots(battleResult.teamAResult, 'A', hpA, heroesCatalog, heroAssets, {
                    active, hit, healing, damagesFor, groundFxFor, groundCrackFor, impactFxFor, impactSlamFor, slashFor, statusesFor,
                  })}
                </div>
              </div>

              <div className="battle-field__center" aria-hidden>
                {skillFlash && <div className={`battle-field__vfx battle-field__vfx--skill`} />}
              </div>

              <div className="battle-side battle-side--enemies">
                <div className="battle-formation battle-formation--side">
                  {renderTeamSlots(battleResult.teamBResult, 'B', hpB, heroesCatalog, heroAssets, {
                    active, hit, healing, damagesFor, groundFxFor, groundCrackFor, impactFxFor, impactSlamFor, slashFor, statusesFor,
                  }, battleMeta?.enemies)}
                </div>
              </div>
              </div>
            </div>
          </div>
        </div>

        {playbackDone && (
          <div className="battle-outcome-overlay" role="dialog" aria-label={outcomeTitle}>
            <div className={`battle-outcome-card ${outcomeClass}`}>
              <div className="battle-outcome-card__header">
                <h3 className={`battle-outcome-card__title ${isWin ? 'win-text' : isDraw ? '' : 'lose-text'}`}>
                  {outcomeTitle}
                </h3>
                {opponentName && (
                  <p className="battle-outcome-card__opponent">Соперник: {opponentName}</p>
                )}
              </div>

              {outcomeContext && (
                <div className="battle-outcome-card__rewards">
                  <BattleOutcomePanel
                    battleResult={battleResult}
                    context={outcomeContext}
                    fmt={fmt}
                  />
                </div>
              )}

              <div className="battle-outcome-card__actions">
                <button type="button" className="btn btn-gold battle-outcome-card__btn" onClick={onDone}>
                  ⚔️ Продолжить
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
