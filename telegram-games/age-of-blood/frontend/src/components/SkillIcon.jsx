import React, { useState } from 'react';
import { skillIconSrc } from '../utils/skillIcons';

/**
 * Иконка навыка с «живой» анимацией и fallback на emoji.
 */
export default function SkillIcon({
  skill,
  locked = false,
  size = 'md',
  lively = true,
  className = '',
  showLevel,
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const src = skill?.name ? skillIconSrc(skill.name) : null;
  const useImg = !locked && src && !imgFailed;

  return (
    <span
      className={[
        'skill-icon',
        `skill-icon--${size}`,
        locked ? 'skill-icon--locked' : '',
        lively && !locked ? 'skill-icon--alive' : '',
        className,
      ].filter(Boolean).join(' ')}
      title={skill?.name || ''}
    >
      {locked ? (
        <span className="skill-icon__lock" aria-hidden>🔒</span>
      ) : useImg ? (
        <img
          className="skill-icon__img"
          src={src}
          alt={skill.name}
          draggable={false}
          onError={() => setImgFailed(true)}
        />
      ) : (
        <span className="skill-icon__emoji" aria-hidden>{skill?.icon || '✦'}</span>
      )}
      {showLevel != null && !locked && (
        <span className="skill-icon__level">Ур.{showLevel}</span>
      )}
    </span>
  );
}
