import React from 'react';
import { HERO_LOCAL, heroPortraitUrl } from '../data/heroesCatalog';
import { formatHeroHp, heroMaxHpDisplay } from '../utils/heroDisplay';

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
  const maxHp = heroMaxHpDisplay(hero);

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
        {!picker && !codex && (
          <span className="hero-hp-badge" title="Здоровье">❤️ {formatHeroHp(maxHp)}</span>
        )}
      </div>

      <div className="hero-card-name">{hero.name}</div>

      {!picker && <StarRow stars={hero.stars} maxStars={hero.maxStars} />}
    </div>
  );
}
