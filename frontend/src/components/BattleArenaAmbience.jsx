import React, { useMemo } from 'react';

function resolveAmbience(theme, slug = '') {
  const s = slug.toLowerCase();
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

  if (theme === 'desert') {
    return {
      ...base,
      mist: true,
      rays: true,
      dust: true,
      storm: s.includes('storm'),
    };
  }

  return {
    ...base,
    rays: true,
    fireflies: 6,
    mist: false,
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

      {profile.dust &&
        Array.from({ length: 8 }, (_, i) => (
          <span key={`dust-${i}`} className="battle-amb-dust" style={dustStyle(i)} />
        ))}

      {profile.fireflies > 0 &&
        Array.from({ length: profile.fireflies }, (_, i) => (
          <span key={`fly-${i}`} className="battle-amb-firefly" style={fireflyStyle(i)} />
        ))}
    </div>
  );
}
