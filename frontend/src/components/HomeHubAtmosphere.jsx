import React from 'react';
import TorchFlames from './TorchFlames';

/** Foreground brazier positions (percent) — bottom terrace, left & right */
export const BRAZIER_LEFT = { left: 20, top: 81 };
export const BRAZIER_RIGHT = { left: 80, top: 85 };

/** Rising embers from the two foreground braziers only */
const HUB_EMBERS = [
  { left: 19, bottom: 17, delay: 0, duration: 5.2 },
  { left: 20, bottom: 19, delay: 1.8, duration: 6.1 },
  { left: 21, bottom: 16, delay: 3.2, duration: 5.8 },
  { left: 20, bottom: 18, delay: 4.5, duration: 5.5 },
  { left: 81, bottom: 13, delay: 0.6, duration: 5.9 },
  { left: 80, bottom: 15, delay: 2.4, duration: 6.3 },
  { left: 79, bottom: 12, delay: 3.8, duration: 5.4 },
  { left: 80, bottom: 14, delay: 5.1, duration: 6.0 },
];

export default function HomeHubAtmosphere({ className = '' }) {
  return (
    <div className={`home-hub-atmosphere ${className}`.trim()} aria-hidden="true">
      <div className="castle-hub__ambient-glow" />

      <TorchFlames preset="home" className="torch-flames--home-hub" />

      <div className="castle-hub__hub-embers">
        {HUB_EMBERS.map((e, i) => (
          <span
            key={`ember-${i}`}
            className="castle-hub__hub-ember"
            style={{
              left: `${e.left}%`,
              bottom: `${e.bottom}%`,
              animationDelay: `${e.delay}s`,
              animationDuration: `${e.duration}s`,
            }}
          />
        ))}
      </div>
    </div>
  );
}
