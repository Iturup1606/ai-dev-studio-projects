import React from 'react';

/** Спрайт героя в бою — боковая стойка (battle-stance/). */
export default function BattleSprite({
  src,
  alt = '',
  className = '',
  flip = false,
  isBattleAsset = true,
  isStance = false,
  isMonster = false,
  isBoss = false,
}) {
  if (!src) return null;

  return (
    <img
      className={[
        'battle-sprite-img',
        isStance ? 'battle-sprite-img--stance' : '',
        flip ? 'battle-sprite-img--flip' : '',
        isMonster ? 'battle-sprite-img--monster' : '',
        isBoss ? 'battle-sprite-img--boss' : '',
        !isBattleAsset && !isMonster ? 'battle-sprite-img--fallback' : '',
        className,
      ].filter(Boolean).join(' ')}
      src={src}
      alt={alt}
      draggable={false}
      onError={(e) => {
        const img = e.target;
        if (img.dataset.fallback === '2') return;
        if (img.dataset.fallback === '1') {
          img.dataset.fallback = '2';
          img.src = '/images/heroes/placeholder.png';
          return;
        }
        img.dataset.fallback = '1';
        if (src?.includes('.webp')) {
          const png = src.replace('.webp', '.png').replace(/\?v=[^&]+/, '');
          if (png !== src) {
            img.src = png;
            return;
          }
        }
        img.dataset.fallback = '2';
        img.src = '/images/heroes/placeholder.png';
      }}
    />
  );
}
