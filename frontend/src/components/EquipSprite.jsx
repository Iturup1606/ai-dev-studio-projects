import React, { useEffect, useState } from 'react';
import { processSpriteRemoveBlack } from '../utils/removeBlackBg';

/** Снаряжение — чёрный/дымчатый фон вырезается, предмет «лежит» на подложке */
export default function EquipSprite({ src, alt = '', className = '', threshold = 72, variant = 'default', onError }) {
  const [cleanSrc, setCleanSrc] = useState(null);

  useEffect(() => {
    let cancelled = false;
    if (!src) {
      setCleanSrc(null);
      return undefined;
    }
    processSpriteRemoveBlack(src, threshold).then((url) => {
      if (!cancelled) setCleanSrc(url);
    });
    return () => { cancelled = true; };
  }, [src, threshold]);

  if (!src) return null;

  return (
    <img
      className={`equip-sprite equip-sprite--${variant} ${className}`.trim()}
      src={cleanSrc || src}
      alt={alt}
      draggable={false}
      onError={onError}
    />
  );
}
