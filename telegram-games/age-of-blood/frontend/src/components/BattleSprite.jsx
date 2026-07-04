import React from 'react';

/** Спрайт героя в бою — PNG с прозрачным фоном (assets/heroes/battle/) */
export default function BattleSprite({ src, alt = '', className = '', flip = false }) {
  if (!src) return null;

  return (
    <img
      className={`battle-sprite-img ${flip ? 'battle-sprite-img--flip' : ''} ${className}`}
      src={src}
      alt={alt}
      draggable={false}
      onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }}
    />
  );
}
