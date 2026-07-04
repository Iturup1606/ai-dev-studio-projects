import React, { useEffect, useState } from 'react';
import { processSpriteRemoveBlack } from '../utils/removeBlackBg';

/** Иконка нижнего меню — тёмный квадрат вырезается, остаётся только предмет */
export default function NavIcon({ src, alt = '', className = '' }) {
  const [cleanSrc, setCleanSrc] = useState(null);

  useEffect(() => {
    let cancelled = false;
    if (!src) {
      setCleanSrc(null);
      return undefined;
    }
    processSpriteRemoveBlack(src, 78).then((url) => {
      if (!cancelled) setCleanSrc(url);
    });
    return () => { cancelled = true; };
  }, [src]);

  if (!src) return null;

  return (
    <img
      className={`nav-btn__icon-img ${className}`.trim()}
      src={cleanSrc || src}
      alt={alt}
      draggable={false}
    />
  );
}
