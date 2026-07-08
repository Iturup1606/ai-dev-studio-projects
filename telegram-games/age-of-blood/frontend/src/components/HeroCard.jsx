import React from 'react';
import SkillIcon from './SkillIcon';
import { HERO_LOCAL, heroPortraitUrl } from '../data/heroesCatalog';

function StarRow({ stars, maxStars }) {
  const blueFilled = stars > 5 ? stars - 5 : 0;
  const goldFilled = stars > 5 ? 5 - blueFilled : Math.min(stars, 5);
  return (
    <div className="star-row-wrap">
      <div className="star-row">
        {[1, 2, 3, 4, 5].map((i) => {
          if (i <= blueFilled) {
            return <span key={i} className="star star-blue star-filled">★</span>;
          }
          if (i <= blueFilled + goldFilled) {
            return <span key={i} className="star star-filled">★</span>;
          }
          return <span key={i} className="star star-empty">★</span>;
        })}
      </div>
    </div>
  );
}

export default function HeroCard({ hero, onClick, selected, compact, codex, picker, disabled }) {
  const local = HERO_LOCAL[hero.templateId] || {};
  const portrait = local.portrait || null;
  const rarity = local.rarity || (hero.maxStars > 5 ? 'epic' : 'blue');
  const skills = local.skills || hero.skills || [];

  return (
    <div
      className={[
        'hero-card',
        `hero-card-${rarity}`,
        compact ? 'hero-card--compact' : '',
        picker ? 'hero-card--picker' : '',
        codex ? 'hero-card--codex' : '',
        selected ? 'hero-card-selected' : '',
        disabled ? 'hero-card--disabled' : '',
      ].filter(Boolean).join(' ')}
      onClick={() => !disabled && onClick && onClick(hero)}
    >
      <div className="hero-card-img">
        {portrait ? (
          <img src={portrait} alt={hero.name} loading="lazy" decoding="async" />
        ) : (
          <img
            src={hero.image || heroPortraitUrl(hero.templateId)}
            alt={hero.name}
            loading="lazy"
            decoding="async"
            onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }}
          />
        )}
        {local.element && (
          <span className="hero-card-element" title={local.elementLabel}>{local.element}</span>
        )}
        <span className="hero-level-badge">Ур.{hero.level}</span>
      </div>

      <div className="hero-card-name">{hero.name}</div>

      {local.role && <div className="hero-card-role">{local.role}</div>}

      {!picker && <StarRow stars={hero.stars} maxStars={hero.maxStars} />}

      {!compact && !codex && (
        <div className="hero-card-skills">
          {skills.map((s) => {
            const locked = hero.level < s.unlockLevel;
            return (
              <SkillIcon
                key={s.slot}
                skill={s}
                locked={locked}
                size="xs"
                className="hero-card-skills__icon"
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
