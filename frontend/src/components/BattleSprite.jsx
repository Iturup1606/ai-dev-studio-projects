import React, { useState } from 'react';

const VELVET_SKELETON_RE = /\/velvet_hellblade_rig_v4\/body\.webp(?:\?|$)/i;

/** Две независимые цепочки костей: плечо → предплечье → кисть с мечом. */
function VelvetSkeletonRig({ src, alt, flip, onError }) {
  const base = src.replace(/body\.webp(?:\?.*)?$/i, '');
  const armSrc = `${base}upper-arm.webp`;
  const swordSrc = `${base}forearm-sword.webp`;

  const ArmChain = ({ side }) => (
    <span className={`velvet-skeleton__bone velvet-skeleton__bone--upper velvet-skeleton__bone--${side}-upper`} data-bone={`${side}-upper-arm`}>
      <img className="velvet-skeleton__part velvet-skeleton__part--upper" src={armSrc} alt="" draggable={false} />
      <span className="velvet-skeleton__joint velvet-skeleton__joint--elbow" aria-hidden />
      <span className={`velvet-skeleton__bone velvet-skeleton__bone--forearm velvet-skeleton__bone--${side}-forearm`} data-bone={`${side}-forearm`}>
        <img className="velvet-skeleton__part velvet-skeleton__part--sword" src={swordSrc} alt="" draggable={false} />
      </span>
    </span>
  );

  return (
    <span
      className={`battle-sprite-img battle-sprite-img--stance velvet-skeleton${flip ? ' battle-sprite-img--flip velvet-skeleton--flip' : ''}`}
      role="img"
      aria-label={alt}
    >
      <ArmChain side="rear" />
      <img
        className="velvet-skeleton__part velvet-skeleton__part--body"
        src={src}
        alt=""
        draggable={false}
        data-bone="body"
        onError={onError}
      />
      <ArmChain side="front" />
      <span className="velvet-skeleton__joint velvet-skeleton__joint--rear-shoulder" aria-hidden />
      <span className="velvet-skeleton__joint velvet-skeleton__joint--front-shoulder" aria-hidden />
    </span>
  );
}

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

  if (!failed && isStance && VELVET_SKELETON_RE.test(src)) {
    return <VelvetSkeletonRig src={src} alt={alt} flip={flip} onError={() => setFailed(true)} />;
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
