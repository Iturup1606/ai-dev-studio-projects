import React, { useMemo } from 'react';

export default function Embers({ variant = 'dust', count = 14 }) {
  const particles = useMemo(() => Array.from({ length: count }, (_, i) => ({
    id: i,
    left: Math.random() * 100,
    delay: Math.random() * 8,
    duration: 6 + Math.random() * 7,
    size: 2 + Math.random() * 3,
    drift: Math.round(Math.random() * 50 - 25),
  })), [count]);

  return (
    <div className={`embers embers-${variant}`} aria-hidden="true">
      {particles.map(p => (
        <span
          key={p.id}
          className="ember-particle"
          style={{
            left: `${p.left}%`,
            width: `${p.size}px`,
            height: `${p.size}px`,
            animationDelay: `${p.delay}s`,
            animationDuration: `${p.duration}s`,
            '--drift': `${p.drift}px`,
          }}
        />
      ))}
    </div>
  );
}
