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
        if (img.dataset.fallback) return;
        img.dataset.fallback = '1';
        if (src?.includes('/battle-stance/') && src.includes('.webp')) {
          img.src = src.replace('.webp', '.png').replace(/\?v=\d+/, '');
        } else if (src?.includes('/monsters/') && src.includes('.webp')) {
          img.src = src.replace('.webp', '.png').replace(/\?v=\d+/, '');
        } else {
          img.src = '/images/heroes/placeholder.png';
        }
      }}
    />
  );
}
