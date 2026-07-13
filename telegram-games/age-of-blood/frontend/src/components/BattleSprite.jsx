import React, { useState } from 'react';
import { BATTLE_STANCE_PLACEHOLDER } from '../data/heroesCatalog';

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
  const [failed, setFailed] = useState(false);
  if (!src) return null;

  if (failed && isMonster) {
    return (
      <span className={`battle-sprite-fallback${isBoss ? ' battle-sprite-fallback--boss' : ''}`} aria-label={alt}>
        {isBoss ? '☠' : '👹'}
      </span>
    );
  }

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
      onLoad={(e) => {
        e.currentTarget.style.display = 'block';
        e.currentTarget.style.visibility = 'visible';
        e.currentTarget.style.opacity = '1';
        setFailed(false);
      }}
      onError={(e) => {
        const img = e.target;
        if (img.dataset.fallback === '2') {
          if (isMonster) setFailed(true);
          else img.style.display = 'none';
          return;
        }
        img.dataset.fallback = '2';
        if (src?.includes('.webp')) {
          const png = src.replace('.webp', '.png').replace(/\?v=[^&]+/, '');
          if (png !== src) {
            img.src = png;
            return;
          }
        }
        if (!isMonster) {
          // Never fall back to a portrait/card — show a transparent, frameless placeholder.
          img.src = BATTLE_STANCE_PLACEHOLDER;
          img.dataset.fallback = '1';
          return;
        }
        setFailed(true);
      }}
    />
  );
}
