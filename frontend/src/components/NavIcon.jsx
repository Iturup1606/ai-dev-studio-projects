import React, { useEffect, useState } from 'react';
import { processSpriteRemoveBlack } from '../utils/removeBlackBg';
import { uiAsset } from '../utils/imageAssets';

/** Иконка нижнего меню — тёмный квадрат вырезается, остаётся только предмет */
export default function NavIcon({ src, alt = '', className = '' }) {
  const resolvedSrc = src ? uiAsset(src) : null;
  const [cleanSrc, setCleanSrc] = useState(null);

  useEffect(() => {
    let cancelled = false;
    if (!resolvedSrc) {
      setCleanSrc(null);
      return undefined;
    }
    processSpriteRemoveBlack(resolvedSrc, 78).then((url) => {
      if (!cancelled) setCleanSrc(url);
    });
    return () => { cancelled = true; };
  }, [resolvedSrc]);

  if (!resolvedSrc) return null;

  return (
    <img
      className={`nav-btn__icon-img ${className}`.trim()}
      src={cleanSrc || resolvedSrc}
      alt={alt}
      draggable={false}
    />
  );
}
