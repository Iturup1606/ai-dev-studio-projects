import React from 'react';
import { resolveLordAvatarTemplateId, heroLordCircleSrc } from '../data/heroesCatalog';

// A round hero-bust avatar rendered from another player's lord templateId.
export default function PlayerAvatar({ templateId, className = '' }) {
  const tid = resolveLordAvatarTemplateId({ lordAvatarTemplateId: templateId });
  return (
    <span className={`mm-avatar ${className}`}>
      <img key={tid} src={heroLordCircleSrc(tid)} alt="" loading="lazy" decoding="async" />
    </span>
  );
}
