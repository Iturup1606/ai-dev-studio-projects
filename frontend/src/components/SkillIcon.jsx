import React, { useState } from 'react';
import { skillIconSrc, skillIconFallback } from '../utils/skillIcons';
import { useI18n } from '../i18n';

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
  const { t } = useI18n();
  const [imgFailed, setImgFailed] = useState(false);
  const [usePng, setUsePng] = useState(false);
  // Приоритет — реальный путь иконки из конфига (battle-arena), затем name-конвенция.
  const iconPath = (typeof skill?.icon === 'string' && /^(\/|https?:)/.test(skill.icon)) ? skill.icon : null;
  const src = iconPath || (skill?.name ? (usePng ? skillIconFallback(skill.name) : skillIconSrc(skill.name)) : null);
  const useImg = src && !imgFailed;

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
      {useImg ? (
        <img
          className="skill-icon__img"
          src={src}
          alt={skill.name}
          draggable={false}
          loading="lazy"
          decoding="async"
          onError={() => {
            if (!usePng) setUsePng(true);
            else setImgFailed(true);
          }}
        />
      ) : (
        <span className="skill-icon__emoji" aria-hidden>{(typeof skill?.icon === 'string' && !/^(\/|https?:)/.test(skill.icon)) ? skill.icon : '✦'}</span>
      )}
      {locked && <span className="skill-icon__lock" aria-hidden>🔒</span>}
      {showLevel != null && !locked && (
        <span className="skill-icon__level">{t('common.lvlShort', { n: showLevel })}</span>
      )}
    </span>
  );
}
