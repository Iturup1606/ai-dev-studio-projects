import React, { useState } from 'react';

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
        // Явная цепочка: webp → png → placeholder → (крайний случай) скрыть.
        // Герой НИКОГДА не исчезает раньше времени — сначала всегда placeholder.
        if (img.dataset.fb === 'placeholder') {
          // Не загрузился даже placeholder — последний рубеж.
          if (isMonster) setFailed(true);
          else img.style.display = 'none';
          return;
        }
        if (img.dataset.fb === 'png') {
          // png не загрузился → заглушка (герой) / эмодзи (монстр).
          if (isMonster) { setFailed(true); return; }
          img.dataset.fb = 'placeholder';
          img.src = '/images/heroes/placeholder.png';
          return;
        }
        // Первый сбой (обычно webp): пробуем png-вариант.
        if (src?.includes('.webp')) {
          const png = src.replace('.webp', '.png').replace(/\?v=[^&]+/, '');
          if (png !== src) {
            img.dataset.fb = 'png';
            img.src = png;
            return;
          }
        }
        // png-варианта нет → сразу заглушка (герой) / эмодзи (монстр).
        if (isMonster) { setFailed(true); return; }
        img.dataset.fb = 'placeholder';
        img.src = '/images/heroes/placeholder.png';
      }}
    />
  );
}
