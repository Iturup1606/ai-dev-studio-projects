import React, { useEffect, useRef, useState, useCallback } from 'react';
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
import {
  formatBattleLogEntry,
  battleLogRowClass,
  battleLogDamageText,
} from '../utils/battleLog';
import BattleOutcomePanel from './BattleOutcomePanel';
import { heroBattleSpriteUrl, isBattleArtUrl } from '../data/heroesCatalog';
import './BattleScene.css';

const BATTLE_BG_VER = '19';

/** Vertical object-position per background slug (grass/ground line alignment). */
const BATTLE_BG_GROUND_LINE = {
  'forest-clash': '48%',
  'desert-storm': '45%',
};

/** Пул фонов — только forest-clash и desert-storm */
const BATTLE_BG_POOLS = {
  forest: ['forest-clash'],
  desert: ['desert-storm'],
};

const DEFAULT_BATTLE_BG = '/images/battle-bg/forest-clash.webp';

const BATTLE_BG_FALLBACK = {
  forest: '/images/battle-bg/forest-clash.webp',
  desert: '/images/battle-bg/desert-storm.webp',
};

function hashBgSeed(seedKey) {
  let h = 2166136261;
  const s = String(seedKey ?? '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function pickBattleBg(theme, seedKey) {
  const pool = BATTLE_BG_POOLS[theme] || BATTLE_BG_POOLS.desert;
  const idx = seedKey != null && String(seedKey) !== ''
    ? hashBgSeed(seedKey) % pool.length
    : Math.floor(Math.random() * pool.length);
  const slug = pool[idx];
  const q = `?v=${BATTLE_BG_VER}`;
  const jpg = `/images/battle-bg/${slug}.jpg${q}`;
  const webp = `/images/battle-bg/${slug}.webp${q}`;
  return { slug, jpg, webp, src: webp };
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
  if (!cat?.templateId) return null;
  return heroBattleSpriteUrl(cat.templateId, heroAssets);
}

function portraitForUnit(unit, heroesCatalog, heroAssets, enemyMeta) {
  if (isBattleArtUrl(unit.image)) return unit.image;
  const meta = enemyMeta?.find((e) => e.name === unit.name);
  if (isBattleArtUrl(meta?.image)) return meta.image;
  if (unit.templateId) {
    return heroBattleSpriteUrl(unit.templateId, heroAssets);
  }
  return portraitForName(unit.name, heroesCatalog, heroAssets) || '/images/heroes/placeholder.png';
}

function battleRoleScaleClass(unit, heroesCatalog) {
  const cat = unit?.templateId
    ? heroesCatalog.find((h) => h.templateId === unit.templateId)
    : null;
  const cls = String(cat?.class || unit?.role || '').toLowerCase();
  if (cls.includes('танк') || cls === 'tank') return 'tank';
  if (cls.includes('ассасин') || cls.includes('убий') || cls === 'assassin') return 'assassin';
  return null;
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
  roleScale,
  isBossUnit,
  groundFx,
  groundCrack,
  statuses,
  impactFx,
  impactSlam,
  showSlash,
  isDead,
}) {
  const slotClass = `battle-unit-slot battle-unit-slot--${slotIndex}${isMounted ? ' battle-unit-slot--mounted' : ''}`;

  if (isDead) {
    return <div className={`${slotClass} battle-unit-slot--empty`} aria-hidden data-slot={slotIndex} />;
  }

  const pct = Math.max(0, Math.min(100, (hp / maxHp) * 100));

  return (
    <div className={slotClass} data-combatant={name}>
      {groundFx && <GroundFxLive type={groundFx} crack={groundCrack} />}
      <div
        className={[
          'battle-unit',
          `battle-unit--${side === 'A' ? 'ally' : 'enemy'}`,
          isAttacking ? 'battle-unit--attacking' : '',
          isHit ? 'battle-unit--hit' : '',
          isHealing ? 'battle-unit--healing' : '',
          showSlash ? 'battle-unit--slash' : '',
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
        <div className={[
          'battle-unit__sprite-wrap',
          isMounted ? 'battle-unit__sprite-wrap--mounted' : '',
          roleScale === 'tank' ? 'battle-unit__sprite-wrap--role-tank' : '',
          roleScale === 'assassin' ? 'battle-unit__sprite-wrap--role-assassin' : '',
        ].filter(Boolean).join(' ')}>
          <div className="battle-unit__shadow" />
          <div className="battle-unit__ground-contact" aria-hidden />
          {image ? (
            <BattleSprite
              src={image}
              flip={flipSprite}
              isStance={image.includes('/battle-stance/')}
              isMonster={image.includes('/monsters/')}
              isBoss={isBossUnit}
            />
          ) : (
            <span className="battle-unit__icon">{icon}</span>
          )}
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

function renderTeamSlots(team, side, hpMap, heroesCatalog, heroAssets, ctx, enemyMeta) {
  return Array.from({ length: TEAM_SLOTS }, (_, slotIndex) => {
    const h = team[slotIndex];
    if (!h) {
      return (
        <div
          key={`${side}-empty-${slotIndex}`}
          className={`battle-unit-slot battle-unit-slot--${slotIndex} battle-unit-slot--empty`}
          aria-hidden
        />
      );
    }
    const curHp = hpMap[h.name] ?? h.maxHp;
    const meta = side === 'B' ? enemyMeta : null;
    const img = portraitForUnit(h, heroesCatalog, heroAssets, meta);
    const roleScale = battleRoleScaleClass(h, heroesCatalog);
    return (
      <BattleUnit
        key={h.name}
        unitKey={`${side}-${h.name}`}
        name={h.name}
        hp={curHp}
        maxHp={h.maxHp}
        image={img}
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
        roleScale={roleScale}
        isBossUnit={!!h.isBoss}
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
  extraResultInfo,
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
  const [showLog, setShowLog] = useState(true);
  const [skillFlash, setSkillFlash] = useState(null);
  const [unitStatuses, setUnitStatuses] = useState({});
  const [groundFxMap, setGroundFxMap] = useState({});
  const [impactFxMap, setImpactFxMap] = useState({});
  const [slashMap, setSlashMap] = useState({});
  const [projectile, setProjectile] = useState(null);
  const [ultimateGlow, setUltimateGlow] = useState(false);
  const [bgPack, setBgPack] = useState(() => pickBattleBg('forest'));
  const [bgTheme, setBgTheme] = useState('forest');
  const [bgSrc, setBgSrc] = useState(() => pickBattleBg('forest').src);
  const dmgIdRef = useRef(0);
  const fxIdRef = useRef(0);
  const lastRoundRef = useRef(1);
  const arenaRef = useRef(null);

  const isPvp = !!opponentName;

  // Единый масштаб 470×625 для фона и героев — фиксируется при старте боя
  useEffect(() => {
    const viewport = arenaRef.current;
    if (!viewport) return undefined;
    const scene = viewport.parentElement;
    if (!scene) return undefined;

    let lockedScale = null;

    const measure = () => {
      const w = scene.clientWidth;
      const h = scene.clientHeight;
      if (!w || !h) return;
      if (lockedScale != null) return;
      lockedScale = Math.max(0.3, Math.min(w / 470, h / 625));
      viewport.style.setProperty('--arena-scale', String(lockedScale));
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(scene);
    return () => ro.disconnect();
  }, [battleResult]);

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
    setShowLog(false);
    setSkillFlash(null);
    setUnitStatuses({});
    setGroundFxMap({});
    setImpactFxMap({});
    setSlashMap({});
    setProjectile(null);
    setUltimateGlow(false);
    setCurrentRound(1);
    lastRoundRef.current = 1;
    let theme = battleMeta?.backgroundTheme;
    if (!theme) {
      theme = 'forest';
    }
    const seedKey = [
      battleMeta?.battleId,
      battleMeta?.floor,
      battleMeta?.worldIdx,
      battleMeta?.stageIdx,
      theme,
      opponentName,
    ].filter((v) => v != null && v !== '').join('|');
    const pack = pickBattleBg(theme, seedKey);
    setBgTheme(theme);
    setBgPack(pack);
    setBgSrc(pack.src);
  }, [battleResult, isPvp, battleMeta]);

  const onBgError = useCallback(() => {
    setBgSrc((current) => {
      if (current.includes('.webp')) {
        return current.replace('.webp', '.jpg');
      }
      const fallback = (BATTLE_BG_FALLBACK[bgTheme] || DEFAULT_BATTLE_BG).replace('.webp', '.jpg');
      return current === fallback ? current : fallback;
    });
  }, [bgTheme]);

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
        const atkKind = entry.skillName ? 'skill' : (entry.kind === 'crit' ? 'crit' : 'attack');
        setActive({ side: attackerIsA ? 'A' : 'B', name: entry.attacker, kind: atkKind });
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
  const visibleLog = battleResult.log?.slice(0, playbackDone ? battleResult.log.length : animIndex) || [];
  const logEntries = visibleLog.slice(-80);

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

  const overlay = (
    <div className="battle-result battle-result--immersive">
      {opponentName && <p className="battle-result__opponent">Соперник: {opponentName}</p>}

      {battleResult.powerA !== undefined && (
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

      <div className="battle-scene battle-scene--immersive battle-scene--3d">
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
          {!playbackDone && (
            <button type="button" className="battle-scene__speed-btn" onClick={handleSkip} style={{ marginLeft: 'auto' }}>
              ⏭ Пропустить
            </button>
          )}
        </div>

        {skillFlash && (
          <div className={`battle-skill-flash battle-skill-flash--${skillFlash.side === 'A' ? 'ally' : 'enemy'}`}>
            ⚡ {skillFlash.name}
          </div>
        )}

        <div ref={arenaRef} className="battle-scene__viewport">
          <div className="battle-scene__backdrop" aria-hidden>
            <div className="battle-scene__bg-parallax">
              <picture className="battle-arena__bg-wrap">
                <source type="image/webp" srcSet={bgPack.webp} />
                <img
                  className="battle-arena__bg"
                  src={bgSrc}
                  alt=""
                  decoding="async"
                  style={{ objectPosition: `center ${BATTLE_BG_GROUND_LINE[bgPack.slug] || '42%'}` }}
                  onError={onBgError}
                />
              </picture>
            </div>
            <div className="battle-scene__bg-fog" />
            <div className="battle-scene__dust-3d">
              {Array.from({ length: 14 }, (_, i) => (
                <span key={i} className="battle-scene__dust-mote" style={{ '--di': i }} />
              ))}
            </div>
            <div className="battle-arena__vignette" />
            <div className={`battle-arena__foreground battle-arena__foreground--${bgTheme}`} aria-hidden />
            <div className="battle-arena__ground battle-arena__ground--3d" />
          </div>

          <div className={`battle-arena battle-arena--theme-${bgTheme} battle-arena--immersive battle-arena--3d`} data-bg-slug={bgPack.slug}>
          <div className="battle-arena__stage">
            <div className={`battle-arena__board${shake ? ' battle-arena__board--shake' : ''}${ultimateGlow ? ' battle-arena__board--ultimate' : ''}`}>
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
        </div>
      </div>

      {showLog && logEntries.length > 0 && (
        <div className={`battle-log ${!playbackDone ? 'battle-log--live' : ''}`}>
          {logEntries.map((e, i) => {
            const hi = classifyHit(e);
            return (
              <div key={`${i}-${e.round}-${e.attacker}-${e.target}-${e.damage}`} className={`battle-log-row ${battleLogRowClass(e)}`}>
                <span className="battle-log-row__text">{formatBattleLogEntry(e)}</span>
                <span className="battle-log-row__dmg" style={{ color: hi.color }}>
                  {battleLogDamageText(e)}
                </span>
              </div>
            );
          })}
        </div>
      )}

      <button type="button" className="btn btn-small btn-log-toggle" onClick={() => setShowLog((v) => !v)}>
        {showLog ? 'Скрыть лог' : '📋 Журнал боя'}
      </button>

      {playbackDone && (
        <>
          <div className="battle-banner-wrap">
            <h3 className={`battle-banner ${battleResult.winner === 'A' ? 'win-text' : 'lose-text'}`}>
              {battleResult.winner === 'A' ? '🏆 Победа!' : battleResult.winner === 'draw' ? '⚖️ Ничья' : '💀 Поражение'}
            </h3>
            {outcomeContext ? (
              <BattleOutcomePanel
                battleResult={battleResult}
                context={outcomeContext}
                fmt={fmt}
              />
            ) : extraResultInfo}
          </div>
          <button type="button" className="btn btn-gold" onClick={onDone}>⚔️ Продолжить</button>
        </>
      )}
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(overlay, document.body);
  }
  return overlay;
}
