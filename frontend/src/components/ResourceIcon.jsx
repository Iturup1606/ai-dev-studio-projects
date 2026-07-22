import React from 'react';
import NavIcon from './NavIcon';
import { RES_META, resourceIconPath } from '../app/gameUiShared';

/** Единая иконка ресурса — те же спрайты, что на главном экране. */
export default function ResourceIcon({ type, size = 'sm', className = '', alt = '' }) {
  const src = resourceIconPath(type);
  const emoji = RES_META[type]?.emoji;
  const sizeClass = `resource-icon resource-icon--${size}`;

  if (src) {
    return (
      <span className={`resource-icon-wrap ${sizeClass} ${className}`.trim()} aria-hidden={!alt}>
        <NavIcon src={src} alt={alt} className="resource-icon__img" />
      </span>
    );
  }

  return (
    <span className={`resource-icon resource-icon--emoji ${sizeClass} ${className}`.trim()} aria-hidden={!alt}>
      {emoji || '?'}
    </span>
  );
}
