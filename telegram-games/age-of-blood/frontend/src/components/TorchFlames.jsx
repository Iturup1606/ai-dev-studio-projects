import React, { useMemo } from 'react';

/** Approximate torch / lamp positions per scene (percent of viewport). */
const TORCH_PRESETS = {
  home: [
    // Foreground braziers only (bottom terrace)
    { left: 20, top: 81, size: 88, delay: 0 },
    { left: 80, top: 85, size: 88, delay: 1.1 },
  ],
  castle: [
    { left: 14, top: 36, size: 100, delay: 0.2 },
    { left: 86, top: 36, size: 100, delay: 1.1 },
  ],
  upgrades: [
    { left: 12, top: 30, size: 130, delay: 0 },
    { left: 88, top: 30, size: 130, delay: 1.3 },
    { left: 50, top: 22, size: 90, delay: 0.7 },
  ],
  display: [
    { left: 16, top: 26, size: 110, delay: 0.4 },
    { left: 84, top: 26, size: 110, delay: 1.2 },
    { left: 50, top: 18, size: 140, delay: 0 },
  ],
  institute: [
    { left: 22, top: 28, size: 100, delay: 0.5 },
    { left: 78, top: 28, size: 100, delay: 1.6 },
    { left: 50, top: 20, size: 80, delay: 0, variant: 'arcane' },
  ],
  forge: [
    { left: 50, top: 48, size: 200, delay: 0, variant: 'forge' },
    { left: 18, top: 32, size: 90, delay: 1.1 },
    { left: 82, top: 32, size: 90, delay: 0.6 },
  ],
  equipment: [
    { left: 50, top: 48, size: 200, delay: 0, variant: 'forge' },
    { left: 18, top: 32, size: 90, delay: 1.1 },
    { left: 82, top: 32, size: 90, delay: 0.6 },
  ],
  altar: [
    { left: 28, top: 32, size: 100, delay: 0.3, variant: 'arcane' },
    { left: 72, top: 32, size: 100, delay: 1.5, variant: 'arcane' },
    { left: 50, top: 52, size: 160, delay: 0, variant: 'arcane' },
  ],
  shop: [
    { left: 14, top: 26, size: 110, delay: 0 },
    { left: 86, top: 26, size: 110, delay: 1.2 },
    { left: 50, top: 16, size: 80, delay: 0.8 },
  ],
  chest: [
    { left: 20, top: 28, size: 120, delay: 0.2 },
    { left: 80, top: 28, size: 120, delay: 1.4 },
  ],
  'battle-lobby': [
    { left: 12, top: 38, size: 130, delay: 0 },
    { left: 88, top: 38, size: 130, delay: 1.1 },
  ],
  mines: [
    { left: 50, top: 22, size: 100, delay: 0 },
    { left: 20, top: 35, size: 80, delay: 1.3 },
    { left: 80, top: 35, size: 80, delay: 0.7 },
  ],
  events: [
    { left: 22, top: 28, size: 100, delay: 0 },
    { left: 78, top: 28, size: 100, delay: 1.2 },
    { left: 50, top: 20, size: 85, delay: 0.5 },
  ],
  guild: [
    { left: 12, top: 28, size: 110, delay: 0 },
    { left: 88, top: 28, size: 110, delay: 1.3 },
    { left: 25, top: 45, size: 90, delay: 0.7 },
    { left: 75, top: 45, size: 90, delay: 0.3 },
  ],
  profile: [
    { left: 18, top: 38, size: 110, delay: 0 },
    { left: 82, top: 38, size: 110, delay: 1.2 },
    { left: 50, top: 55, size: 140, delay: 0.4, variant: 'forge' },
  ],
  rating: [
    { left: 15, top: 32, size: 100, delay: 0 },
    { left: 85, top: 32, size: 100, delay: 1.1 },
    { left: 30, top: 48, size: 80, delay: 0.6 },
    { left: 70, top: 48, size: 80, delay: 1.4 },
  ],
  backpack: [
    { left: 50, top: 15, size: 70, delay: 0 },
  ],
};

export default function TorchFlames({ preset, className = '' }) {
  const torches = useMemo(() => {
    if (!preset) return [];
    return TORCH_PRESETS[preset] || [];
  }, [preset]);

  if (!torches.length) return null;

  return (
    <div className={`torch-flames ${className}`.trim()} aria-hidden="true">
      {torches.map((t, i) => (
        <span
          key={`${preset}-${i}`}
          className={`torch-glow${t.variant ? ` torch-glow--${t.variant}` : ''}`}
          style={{
            left: `${t.left}%`,
            top: `${t.top}%`,
            width: `${t.size}px`,
            height: `${t.size}px`,
            animationDelay: `${t.delay ?? 0}s`,
            animationDuration: `${2.4 + (i % 3) * 0.4}s`,
          }}
        />
      ))}
    </div>
  );
}

export { TORCH_PRESETS };
