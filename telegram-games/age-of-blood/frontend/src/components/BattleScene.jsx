import React, { useEffect, useRef, useState } from 'react';
import BattleSprite from './BattleSprite';
import bgForest from '../assets/backgrounds/forest.jpg';
import bgDesert from '../assets/backgrounds/desert.jpg';
import bgWinter from '../assets/backgrounds/winter.jpg';
import './BattleScene.css';

const BATTLE_BG_BY_THEME = {
  forest: '/images/battle-bg/forest-clash.jpg',
  desert: '/images/battle-bg/desert-storm.jpg',
  winter: bgWinter,
  ruins: '/images/battle-bg/forest-clash.jpg',
  'pvp-desert': '/images/battle-bg/desert-storm.jpg',
  'pvp-castle': bgDesert,
};
const BATTLE_BG_FALLBACK = {
  forest: bgForest,
  desert: bgDesert,
  winter: bgWinter,
  ruins: bgForest,
  'pvp-desert': bgDesert,
  'pvp-castle': bgDesert,
};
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

function portraitForName(name, heroesCatalog, heroAssets) {
  const cat = heroesCatalog.find((h) => h.name === name);
  if (!cat) return null;
  const local = heroAssets[cat.templateId] || {};
  return local.battlePortrait || local.portrait || cat.image || null;
}

function portraitForUnit(unit, heroesCatalog, heroAssets) {
  if (unit.templateId) {
    const local = heroAssets[unit.templateId] || {};
    if (local.battlePortrait) return local.battlePortrait;
    if (local.portrait) return local.portrait;
    const cat = heroesCatalog.find((h) => h.templateId === unit.templateId);
    if (cat?.image) return cat.image;
  }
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
  damages,
  flipSprite,
}) {
  if (hp <= 0) return null;

  const pct = Math.max(0, Math.min(100, (hp / maxHp) * 100));

  return (
    <div
      className={`battle-unit-slot battle-unit-slot--${slotIndex}`}
      data-combatant={name}
    >
      <div
        className={[
          'battle-unit',
          isAttacking ? 'battle-unit--attacking' : '',
          isHit ? 'battle-unit--hit' : '',
        ].filter(Boolean).join(' ')}
      >
        <div className="battle-unit__hp-wrap">
          <span className="battle-unit__hp-text">{Math.max(0, Math.floor(hp))}/{maxHp}</span>
          <div className="battle-unit__hp-bar">
            <div className="battle-unit__hp-fill" style={{ width: `${pct}%` }} />
          </div>
        </div>
        <div className="battle-unit__sprite-wrap">
          <div className="battle-unit__shadow" />
          {image ? (
            <BattleSprite src={image} flip={flipSprite} />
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
        </div>
      </div>
    </div>
  );
}

/**
 * Боевая сцена 3×3 — враги сверху, поле по центру, союзники снизу.
 * Проигрывает battleResult.log с сервера или симулирует бой (demo).
 */
export default function BattleScene({
  battleResult,
  opponentName,
  onDone,
  extraResultInfo,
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
  const [shake, setShake] = useState(false);
  const [skipped, setSkipped] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const [skillFlash, setSkillFlash] = useState(null);
  const [bg, setBg] = useState(BATTLE_BG_BY_THEME.forest);
  const [bgTheme, setBgTheme] = useState('forest');
  const [bgFallback, setBgFallback] = useState(null);
  const dmgIdRef = useRef(0);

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
    setSkipped(false);
    setShowLog(false);
    setSkillFlash(null);
    setCurrentRound(1);
    setBgFallback(null);

    let theme = battleMeta?.backgroundTheme;
    if (!theme) {
      theme = isPvp ? 'pvp-desert' : 'forest';
    }
    setBgTheme(theme);
    setBg(BATTLE_BG_BY_THEME[theme] || BATTLE_BG_BY_THEME.forest);
  }, [battleResult, isPvp, battleMeta]);

  useEffect(() => {
    if (!battleResult || skipped) return;
    const log = battleResult.log || [];
    if (animIndex >= log.length) {
      setActive(null);
      setHit(null);
      return undefined;
    }

    const baseDelay = Math.max(280, Math.min(1800, 12000 / Math.max(1, log.length)));
    const delay = baseDelay / speed;

    const timer = setTimeout(() => {
      const entry = log[animIndex];
      const attackerIsA = battleResult.teamAResult.some((h) => h.name === entry.attacker);
      const targetSide = attackerIsA ? 'B' : 'A';

      if (entry.round) setCurrentRound(entry.round);

      if (targetSide === 'B') {
        setHpB((prev) => ({ ...prev, [entry.target]: entry.targetHpLeft }));
      } else {
        setHpA((prev) => ({ ...prev, [entry.target]: entry.targetHpLeft }));
      }

      setActive({ side: attackerIsA ? 'A' : 'B', name: entry.attacker });
      setHit({ side: targetSide, name: entry.target });

      const hitInfo = classifyHit(entry);
      const dmgId = ++dmgIdRef.current;
      let text;
      let kind = entry.kind || 'hit';
      if (kind === 'dodge') text = 'Промах!';
      else if (kind === 'heal') text = `+${Math.abs(entry.damage)}`;
      else text = hitInfo.icon ? `${hitInfo.icon} -${entry.damage}` : `-${entry.damage}`;

      const float = {
        id: dmgId,
        unitKey: `${targetSide}-${entry.target}`,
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

      if (kind === 'crit' || kind === 'ultimate' || entry.damage > 500) {
        setShake(true);
        setTimeout(() => setShake(false), 220);
      }

      setAnimIndex((i) => i + 1);
    }, delay);

    return () => clearTimeout(timer);
  }, [animIndex, battleResult, skipped, speed]);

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
    const lastRound = battleResult.log?.length
      ? battleResult.log[battleResult.log.length - 1].round
      : 1;
    setCurrentRound(lastRound || 1);
  }

  if (!battleResult) return null;

  const playbackDone = skipped || animIndex >= (battleResult.log?.length || 0);

  const teamAHpTotal = battleResult.teamAResult.reduce((s, h) => s + (hpA[h.name] ?? h.maxHp), 0);
  const teamAMaxTotal = battleResult.teamAResult.reduce((s, h) => s + h.maxHp, 0);
  const teamBHpTotal = battleResult.teamBResult.reduce((s, h) => s + (hpB[h.name] ?? h.maxHp), 0);
  const teamBMaxTotal = battleResult.teamBResult.reduce((s, h) => s + h.maxHp, 0);

  function damagesFor(side, name) {
    const key = `${side}-${name}`;
    return damageNumbers.filter((d) => d.unitKey === key);
  }

  return (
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

      <div className="battle-scene battle-scene--immersive">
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
          <div className="battle-skill-flash">
            ⚡ {skillFlash.name}
          </div>
        )}

        <div className={`battle-arena battle-arena--theme-${bgTheme} battle-arena--immersive ${shake ? 'battle-arena--shake' : ''}`}>
          <img
            className="battle-arena__bg"
            src={bgFallback || bg}
            alt=""
            onError={() => setBgFallback(BATTLE_BG_FALLBACK[bgTheme] || bgForest)}
          />
          <div className="battle-arena__vignette" />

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

          {/* Верх — враги */}
          <div className="battle-zone battle-zone--enemies">
            <div className="battle-formation">
              {battleResult.teamBResult.map((h, i) => {
                const img = portraitForUnit(h, heroesCatalog, heroAssets);
                const curHp = hpB[h.name] ?? h.maxHp;
                if (curHp <= 0) return null;
                return (
                  <BattleUnit
                    key={h.name}
                    unitKey={`B-${h.name}`}
                    name={h.name}
                    hp={curHp}
                    maxHp={h.maxHp}
                    image={img}
                    icon={ENEMY_ICONS[i % ENEMY_ICONS.length]}
                    slotIndex={i}
                    side="B"
                    isAttacking={active?.side === 'B' && active.name === h.name}
                    isHit={hit?.side === 'B' && hit.name === h.name}
                    damages={damagesFor('B', h.name)}
                    flipSprite
                  />
                );
              })}
            </div>
          </div>

          <div className="battle-zone battle-zone--center" aria-hidden />

          {/* Низ — союзники */}
          <div className="battle-zone battle-zone--allies">
            <div className="battle-formation">
              {battleResult.teamAResult.map((h, i) => {
                const img = portraitForUnit(h, heroesCatalog, heroAssets);
                const curHp = hpA[h.name] ?? h.maxHp;
                if (curHp <= 0) return null;
                return (
                  <BattleUnit
                    key={h.name}
                    unitKey={`A-${h.name}`}
                    name={h.name}
                    hp={curHp}
                    maxHp={h.maxHp}
                    image={img}
                    slotIndex={i}
                    side="A"
                    isAttacking={active?.side === 'A' && active.name === h.name}
                    isHit={hit?.side === 'A' && hit.name === h.name}
                    damages={damagesFor('A', h.name)}
                  />
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {playbackDone && (
        <>
          <div className="battle-banner-wrap">
            <h3 className={`battle-banner ${battleResult.winner === 'A' ? 'win-text' : 'lose-text'}`}>
              {battleResult.winner === 'A' ? '🏆 Победа!' : battleResult.winner === 'draw' ? '⚖️ Ничья' : '💀 Поражение'}
            </h3>
            {extraResultInfo}
          </div>
          <button type="button" className="btn btn-small btn-log-toggle" onClick={() => setShowLog((v) => !v)}>
            {showLog ? 'Скрыть лог' : '📋 Журнал боя'}
          </button>
          {showLog && (
            <div className="battle-log">
              {battleResult.log.slice(0, 60).map((e, i) => {
                const hi = classifyHit(e);
                const sign = e.kind === 'heal' ? '+' : e.kind === 'dodge' ? '' : '-';
                const val = e.kind === 'dodge' ? '' : Math.abs(e.damage);
                return (
                  <div key={i} className="battle-log-row">
                    <span>
                      [Раунд {e.round}] {e.attacker} → {e.target}
                      {e.skillName ? ` [${e.skillName}]` : ''}
                    </span>
                    <span style={{ color: hi.color, fontWeight: 700 }}>
                      {hi.icon} {sign}{val}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          <button type="button" className="btn btn-gold" onClick={onDone}>⚔️ Продолжить</button>
        </>
      )}
    </div>
  );
}
