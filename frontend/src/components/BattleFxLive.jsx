import React from 'react';
import AnimatedSprite from './AnimatedSprite';
import { BATTLE_ARENA_VFX, BATTLE_ARENA_VFX_FPS, isAuraVfx } from '../data/battleArenaVfx';
import {
  GROUND_FX_CLASS,
  GROUND_FX_PATCH,
  IMPACT_FX,
  IMPACT_SLAM_IMG,
  SLASH_ARC_IMG,
  GROUND_CRACK_IMG,
  ACTION_ICONS,
  WEAPON_PROJECTILES,
  PROJECTILE_FX,
  statusIconSrc,
} from '../utils/battleEffects';

/** One-shot VFX-лист battle-arena поверх юнита (лечение/щит/бафф/дебафф/
 * воскрешение/вспышка попадания). Играет лист один раз через AnimatedSprite;
 * размонтирование — на вызывающей стороне (BattleScene снимает по таймеру). */
export function SheetFxLive({ name, scale = 1 }) {
  const sheet = BATTLE_ARENA_VFX[name];
  if (!sheet) return null;
  return (
    <div
      className={`battle-sheet-fx${isAuraVfx(name) ? ' battle-sheet-fx--aura' : ''}`}
      style={{ '--sheet-fx-scale': scale }}
      aria-hidden
    >
      <AnimatedSprite
        src={sheet.src}
        cols={sheet.cols}
        rows={sheet.rows}
        frames={sheet.frames}
        fps={sheet.fps || BATTLE_ARENA_VFX_FPS}
        loop={false}
        alt=""
      />
    </div>
  );
}

/** Живые трещины земли — SVG + спрайт + пыль */
export function CrackLive({ crackSrc }) {
  return (
    <div className="battle-crack-live" aria-hidden>
      {crackSrc && <img className="battle-crack-live__img" src={crackSrc} alt="" draggable={false} />}
      <svg className="battle-crack-live__svg" viewBox="0 0 140 48" preserveAspectRatio="xMidYMax meet">
        <path className="battle-crack-live__path battle-crack-live__path--a" d="M8,28 L32,26 L48,34 L68,24 L88,30 L108,22 L132,28" />
        <path className="battle-crack-live__path battle-crack-live__path--b" d="M24,32 L42,30 L58,38 L78,28" />
        <path className="battle-crack-live__path battle-crack-live__path--c" d="M52,20 L70,18 L90,24" />
      </svg>
      <span className="battle-crack-live__dust battle-crack-live__dust--1" />
      <span className="battle-crack-live__dust battle-crack-live__dust--2" />
      <span className="battle-crack-live__dust battle-crack-live__dust--3" />
    </div>
  );
}

/** Живое пятно способности под ногами */
export function GroundFxLive({ type, crack }) {
  const fxClass = GROUND_FX_CLASS[type] || '';
  const patchSrc = GROUND_FX_PATCH[type];
  return (
    <div className={`battle-ground-fx ${fxClass}${crack ? ' battle-ground-fx--crack' : ''}`} aria-hidden>
      {patchSrc && (
        <img className="battle-ground-fx__patch" src={patchSrc} alt="" draggable={false} />
      )}
      <span className="battle-ground-fx__ripple battle-ground-fx__ripple--1" />
      <span className="battle-ground-fx__ripple battle-ground-fx__ripple--2" />
      <span className="battle-ground-fx__glow" />
      <span className="battle-ground-fx__haze battle-ground-fx__haze--1" />
      <span className="battle-ground-fx__haze battle-ground-fx__haze--2" />
      {[0, 1, 2].map((i) => (
        <span key={i} className="battle-ground-fx__ember" style={{ '--i': i }} />
      ))}
      {crack && <CrackLive crackSrc={GROUND_CRACK_IMG} />}
    </div>
  );
}

function OrbBody({ type, uid = 0 }) {
  const gid = `orb-glow-${type}-${uid}`;
  const stops = {
    fire: ['#fff', '#ff9030'],
    ice: ['#fff', '#4ab8e8'],
    lightning: ['#ffffc0', '#ffe040'],
    arcane: ['#fff', '#9b7bff'],
    dark: ['#c0a0e0', '#6030a0'],
    holy: ['#fffff0', '#ffd040'],
    poison: ['#e0ffe0', '#40c860'],
    wind: ['#e8ffff', '#80d0ff'],
  };
  const [c0, c1] = stops[type] || stops.arcane;
  return (
    <svg className="battle-proj-live__orb-svg" viewBox="0 0 32 32" aria-hidden>
      <defs>
        <radialGradient id={gid} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={c0} stopOpacity="0.95" />
          <stop offset="45%" stopColor={c1} stopOpacity="0.85" />
          <stop offset="100%" stopColor="transparent" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle className={`battle-proj-live__orb-halo battle-proj-live__orb-halo--${type}`} cx="16" cy="16" r="14" />
      <circle className={`battle-proj-live__orb-core battle-proj-live__orb-core--${type}`} cx="16" cy="16" r="8" fill={`url(#${gid})`} />
      <circle className={`battle-proj-live__orb-spark battle-proj-live__orb-spark--${type}`} cx="16" cy="16" r="3" />
    </svg>
  );
}

function ArrowBody({ poison }) {
  return (
    <svg className="battle-proj-live__arrow-svg" viewBox="0 0 48 12" aria-hidden>
      <line className={`battle-proj-live__arrow-shaft${poison ? ' battle-proj-live__arrow-shaft--poison' : ''}`} x1="4" y1="6" x2="38" y2="6" />
      <polygon className={`battle-proj-live__arrow-head${poison ? ' battle-proj-live__arrow-head--poison' : ''}`} points="38,6 48,6 40,1 40,11" />
      <polygon className="battle-proj-live__arrow-fletch" points="4,6 0,2 0,10" />
    </svg>
  );
}

function ProjectileBody({ type, variant, uid, weapon }) {
  const orbTypes = new Set(['fire', 'ice', 'ice-bolt', 'lightning', 'arcane', 'dark', 'holy', 'poison', 'wind']);
  if (weapon === 'axe' && WEAPON_PROJECTILES.axe) {
    return <img className="battle-proj-live__sprite" src={WEAPON_PROJECTILES.axe} alt="" draggable={false} />;
  }
  if (weapon === 'hammer' && WEAPON_PROJECTILES.hammer) {
    return <img className="battle-proj-live__sprite" src={WEAPON_PROJECTILES.hammer} alt="" draggable={false} />;
  }
  if (type === 'arrow') return <ArrowBody poison={variant === 'poison'} />;
  if (type === 'fire' && PROJECTILE_FX.fire) {
    return <img className="battle-proj-live__sprite" src={PROJECTILE_FX.fire} alt="" draggable={false} />;
  }
  if ((type === 'ice' || type === 'ice-bolt') && PROJECTILE_FX.ice) {
    return <img className="battle-proj-live__sprite" src={PROJECTILE_FX['ice-bolt'] || PROJECTILE_FX.ice} alt="" draggable={false} />;
  }
  if (type === 'lightning' && PROJECTILE_FX.lightning) {
    return <img className="battle-proj-live__sprite" src={PROJECTILE_FX.lightning} alt="" draggable={false} />;
  }
  if (orbTypes.has(type)) return <OrbBody type={type === 'ice-bolt' ? 'ice' : type} uid={uid} />;
  return <span className="battle-proj-live__core" />;
}

/** Летящий снаряд / оружие — CSS + SVG, без PNG */
export function ProjectileLive({
  type,
  weapon,
  fromSide,
  index = 0,
  total = 1,
  variant,
  pattern = 'hit',
  hueShift = 0,
  intensity = 1,
  scale = 1,
}) {
  const t = type || 'physical';
  const stagger = total > 1 ? index * 0.07 : 0;
  const yOffset = total > 1 ? (index - (total - 1) / 2) * 14 : 0;
  const poisonArrow = t === 'arrow' && variant === 'poison';
  return (
    <div
      className={[
        'battle-proj-live',
        `battle-proj-live--${t}`,
        `battle-proj-live--from-${fromSide}`,
        pattern ? `battle-proj-live--pattern-${pattern}` : '',
        weapon ? 'battle-proj-live--weapon' : '',
        total > 1 ? 'battle-proj-live--multi' : '',
        poisonArrow ? 'battle-proj-live--poison-arrow' : '',
      ].filter(Boolean).join(' ')}
      style={{
        '--proj-i': index,
        '--proj-stagger': `${stagger}s`,
        '--proj-y': `${yOffset}px`,
        '--proj-hue': `${hueShift}deg`,
        '--proj-intensity': intensity,
        '--proj-scale': scale,
      }}
      aria-hidden
    >
      <span className="battle-proj-live__trail" />
      <span className="battle-proj-live__body">
        <ProjectileBody type={t} variant={variant} uid={index} weapon={weapon} />
      </span>
      {(t === 'fire' || t === 'arcane') && (
        <>
          <span className="battle-proj-live__ember battle-proj-live__ember--1" />
          <span className="battle-proj-live__ember battle-proj-live__ember--2" />
        </>
      )}
    </div>
  );
}

/** Полосовой эффект по земле до цели (ледяные шипы и т.п.) */
export function GroundLineLive({ type = 'ice' }) {
  return (
    <div className={`battle-line-live battle-line-live--${type}`} aria-hidden>
      <span className="battle-line-live__trail" />
      {[0, 1, 2, 3, 4].map((i) => (
        <span key={i} className="battle-line-live__spike" style={{ '--i': i }} />
      ))}
    </div>
  );
}

/** Дождь снарядов (огненный/ледяной) по вражеской половине */
export function RainStrikeLive({ type = 'fire', count = 5 }) {
  return (
    <div className={`battle-rain-live battle-rain-live--${type}`} aria-hidden>
      {Array.from({ length: Math.max(1, count) }, (_, i) => (
        <span key={i} className="battle-rain-live__drop" style={{ '--i': i }}>
          <span className="battle-rain-live__trail" />
          <span className="battle-rain-live__core" />
          <span className="battle-rain-live__fragment battle-rain-live__fragment--1" />
          <span className="battle-rain-live__fragment battle-rain-live__fragment--2" />
        </span>
      ))}
    </div>
  );
}

/** 2D-слой удара (вспышка + кольцо + частицы). С point ({x,y} в % от поля) —
 * у самого бойца-цели, без point — старое поведение у края арены. */
export function ImpactBurst2DLive({ side = 'right', tone = 'physical', point = null }) {
  const style = point
    ? { left: `${point.x}%`, top: `${point.y}%`, right: 'auto', transform: 'translate(-50%, -50%)' }
    : undefined;
  return (
    <div className={`battle-burst2d battle-burst2d--${side} battle-burst2d--${tone}`} style={style} aria-hidden>
      <span className="battle-burst2d__flash" />
      <span className="battle-burst2d__ring" />
      {Array.from({ length: 10 }, (_, i) => (
        <span key={i} className="battle-burst2d__particle" style={{ '--i': i }} />
      ))}
    </div>
  );
}

/** Вспышка удара — кольца, искры и спрайт */
export function ImpactLive({ type, slam }) {
  const t = type || 'physical';
  const texSrc = IMPACT_FX[t] || IMPACT_FX.physical;
  const slamSrc = slam ? IMPACT_SLAM_IMG : null;
  return (
    <div
      className={`battle-impact-live battle-impact-live--${t}${slam ? ' battle-impact-live--slam' : ''}`}
      aria-hidden
    >
      {(slamSrc || texSrc) && (
        <img
          className="battle-impact-live__tex"
          src={slamSrc || texSrc}
          alt=""
          draggable={false}
        />
      )}
      <span className="battle-impact-live__flash" />
      <span className="battle-impact-live__ring battle-impact-live__ring--1" />
      <span className="battle-impact-live__ring battle-impact-live__ring--2" />
      <span className="battle-impact-live__core" />
      <span className="battle-impact-live__pressure" />
      <span className="battle-impact-live__smoke battle-impact-live__smoke--1" />
      <span className="battle-impact-live__smoke battle-impact-live__smoke--2" />
      <span className="battle-impact-live__smoke battle-impact-live__smoke--3" />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <span key={i} className="battle-impact-live__spark" style={{ '--a': `${i * 45}deg` }} />
      ))}
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <span key={`debris-${i}`} className="battle-impact-live__debris" style={{ '--a': `${i * 60 + 18}deg`, '--i': i }} />
      ))}
    </div>
  );
}

/** Живая дуга удара ближнего боя */
export function SlashLive() {
  return (
    <div className="battle-slash-live" aria-hidden>
      {SLASH_ARC_IMG && (
        <img className="battle-slash-live__tex" src={SLASH_ARC_IMG} alt="" draggable={false} />
      )}
      <span className="battle-slash-live__arc" />
      <span className="battle-slash-live__dust" />
    </div>
  );
}

/** Индикатор атаки над героем */
export function ActionBadgeLive({ kind }) {
  const k = kind || 'attack';
  const iconSrc = ACTION_ICONS[k];
  return (
    <div className={`battle-action-live battle-action-live--${k}`} aria-hidden>
      {iconSrc && <img className="battle-action-live__tex" src={iconSrc} alt="" draggable={false} />}
      <span className="battle-action-live__pulse" />
      <span className="battle-action-live__ring" />
      <span className="battle-action-live__icon" />
    </div>
  );
}

const STATUS_LIVE_CLASS = {
  slow: 'battle-status-live--slow',
  burn: 'battle-status-live--burn',
  poison: 'battle-status-live--poison',
  stun: 'battle-status-live--stun',
  shield: 'battle-status-live--shield',
  regen: 'battle-status-live--regen',
  buff: 'battle-status-live--buff',
  blind: 'battle-status-live--blind',
  silence: 'battle-status-live--silence',
  freeze: 'battle-status-live--freeze',
  curse: 'battle-status-live--curse',
};

/** Живой значок статуса — спрайт + CSS свечение */
export function StatusIconLive({ type, label, isDebuff, isNew }) {
  const cls = STATUS_LIVE_CLASS[type] || 'battle-status-live--buff';
  const iconSrc = statusIconSrc(type);
  return (
    <span
      className={[
        'battle-status-live',
        cls,
        isDebuff ? 'battle-status-live--debuff' : 'battle-status-live--buff',
        isNew ? 'battle-status-live--new' : '',
      ].filter(Boolean).join(' ')}
      title={label}
      aria-label={label}
    >
      {iconSrc && <img className="battle-status-live__tex" src={iconSrc} alt="" draggable={false} />}
      <span className="battle-status-live__glow" />
      <span className="battle-status-live__symbol" />
      <span className="battle-status-live__ring" />
    </span>
  );
}
