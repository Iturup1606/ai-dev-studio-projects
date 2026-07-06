import React, { useMemo } from 'react';

/** Точки «горящего» огня на фоне (проценты арены) */
const FIRE_SPOTS = {
  ruins: [
    { left: '8%', bottom: '38%', w: 72, h: 100 },
    { left: '82%', bottom: '42%', w: 64, h: 90 },
    { left: '46%', bottom: '52%', w: 48, h: 70 },
  ],
  castle: [
    { left: '6%', bottom: '36%', w: 80, h: 110 },
    { left: '88%', bottom: '34%', w: 76, h: 105 },
  ],
  siege: [
    { left: '4%', bottom: '32%', w: 90, h: 120 },
    { left: '78%', bottom: '28%', w: 100, h: 130 },
    { left: '42%', bottom: '48%', w: 56, h: 80 },
  ],
  default: [
    { left: '12%', bottom: '40%', w: 60, h: 85 },
    { left: '80%', bottom: '38%', w: 58, h: 82 },
  ],
  forestDark: [
    { left: '4%', bottom: '14%', w: 76, h: 102 },
    { left: '90%', bottom: '14%', w: 76, h: 102 },
  ],
};

function resolveAmbience(theme, slug = '') {
  const s = slug.toLowerCase();
  const hasSiege = s.includes('siege');
  const hasRuins = s.includes('ruin');
  const hasStorm = s.includes('storm');
  const hasIce = s.includes('ice');

  const base = {
    heat: false,
    mist: false,
    rays: false,
    snow: false,
    dust: false,
    embers: false,
    storm: false,
    fires: [],
    fireflies: 0,
  };

  if (theme === 'desert' || theme === 'pvp-desert') {
    return {
      ...base,
      heat: true,
      dust: true,
      storm: hasStorm,
      rays: true,
      fires: hasStorm ? FIRE_SPOTS.default : [],
    };
  }
  if (theme === 'winter' || hasIce) {
    return {
      ...base,
      snow: true,
      mist: true,
      rays: false,
    };
  }
  if (theme === 'ruins' || hasRuins) {
    return {
      ...base,
      embers: true,
      fires: hasRuins ? FIRE_SPOTS.ruins : FIRE_SPOTS.default,
      mist: true,
    };
  }
  if (theme === 'pvp-castle' || hasSiege) {
    return {
      ...base,
      embers: true,
      fires: hasSiege ? FIRE_SPOTS.siege : FIRE_SPOTS.castle,
      mist: true,
      rays: true,
    };
  }
  // forest
  if (s.includes('dark')) {
    return {
      ...base,
      embers: true,
      mist: true,
      fires: FIRE_SPOTS.forestDark,
    };
  }
  return {
    ...base,
    rays: true,
    fireflies: 6,
    mist: false,
  };
}

function snowflakeStyle(i) {
  const left = (i * 17 + 7) % 100;
  const delay = (i * 0.55) % 4;
  const duration = 4.5 + (i % 5) * 0.9;
  const size = 2 + (i % 4);
  return {
    left: `${left}%`,
    animationDelay: `${delay}s`,
    animationDuration: `${duration}s`,
    width: size,
    height: size,
    opacity: 0.35 + (i % 3) * 0.2,
  };
}

function dustStyle(i) {
  return {
    left: `${(i * 23 + 5) % 95}%`,
    bottom: `${8 + (i % 4) * 6}%`,
    animationDelay: `${(i * 0.7) % 3}s`,
    animationDuration: `${5 + (i % 4)}s`,
  };
}

function emberStyle(i) {
  return {
    left: `${10 + (i * 19) % 80}%`,
    bottom: `${20 + (i % 5) * 8}%`,
    animationDelay: `${(i * 0.4) % 2.5}s`,
    animationDuration: `${2.2 + (i % 3) * 0.6}s`,
  };
}

function fireflyStyle(i) {
  return {
    left: `${15 + (i * 14) % 70}%`,
    top: `${25 + (i * 11) % 45}%`,
    animationDelay: `${i * 0.65}s`,
    animationDuration: `${3.5 + (i % 4)}s`,
  };
}

export default function BattleArenaAmbience({ theme, slug }) {
  const profile = useMemo(() => resolveAmbience(theme, slug), [theme, slug]);

  return (
    <div className="battle-arena__ambience" aria-hidden>
      {profile.heat && <div className="battle-amb-heat" />}
      {profile.mist && <div className="battle-amb-mist" />}
      {profile.rays && <div className="battle-amb-rays" />}
      {profile.storm && <div className="battle-amb-storm" />}

      {profile.fires.map((f, i) => (
        <div
          key={`fire-${i}`}
          className="battle-amb-fire"
          style={{
            left: f.left,
            bottom: f.bottom,
            width: f.w,
            height: f.h,
            animationDelay: `${i * 0.11}s`,
          }}
        >
          <div className="battle-amb-fire__core" />
          <div className="battle-amb-fire__glow" />
        </div>
      ))}

      {profile.snow &&
        Array.from({ length: 14 }, (_, i) => (
          <span key={`snow-${i}`} className="battle-amb-snowflake" style={snowflakeStyle(i)} />
        ))}

      {profile.dust &&
        Array.from({ length: 8 }, (_, i) => (
          <span key={`dust-${i}`} className="battle-amb-dust" style={dustStyle(i)} />
        ))}

      {profile.embers &&
        Array.from({ length: 10 }, (_, i) => (
          <span key={`ember-${i}`} className="battle-amb-ember" style={emberStyle(i)} />
        ))}

      {profile.fireflies > 0 &&
        Array.from({ length: profile.fireflies }, (_, i) => (
          <span key={`fly-${i}`} className="battle-amb-firefly" style={fireflyStyle(i)} />
        ))}
    </div>
  );
}
