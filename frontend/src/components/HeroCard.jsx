import React from 'react';
import LazyImg from './LazyImg';
import { HERO_LOCAL, heroPortraitUrl, heroCardThumbSrc, heroMissingAssetWarning } from '../data/heroesCatalog';
import { formatHeroHp, heroMaxHpDisplay } from '../utils/heroDisplay';
import { useI18n } from '../i18n';

function StarRow({ stars, maxStars }) {
  const progress = Math.max(0, (stars || 1) - 1);
  const goldFilled = Math.min(progress, 5);
  const blueFilled = Math.min(Math.max(0, progress - 5), 5);
  const hasBlueTier = (maxStars || 5) > 5;
  return (
    <div className="star-row-wrap">
      <div className="star-row">
        {[1, 2, 3, 4, 5].map((i) => {
          if (i <= goldFilled) {
            return <span key={i} className="star star-filled">★</span>;
          }
          return <span key={i} className="star star-empty">★</span>;
        })}
      </div>
      {hasBlueTier && (
        <div className="star-row star-row-blue">
          {[1, 2, 3, 4, 5].map((i) => (
            <span key={i} className={`star star-blue ${i <= blueFilled ? 'star-filled' : 'star-empty'}`}>★</span>
          ))}
        </div>
      )}
    </div>
  );
}

export default function HeroCard({ hero, onClick, selected, compact, codex, picker, disabled }) {
  const { t } = useI18n();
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
        <LazyImg
          src={heroCardThumbSrc(hero)}
          alt={hero.name}
          rootMargin="280px"
          onError={(e) => {
            const img = e.target;
            if (img.dataset.fallback) return;
            img.dataset.fallback = '1';
            heroMissingAssetWarning(hero.templateId, 'thumb');
            img.src = portrait || hero.image || heroPortraitUrl(hero.templateId);
          }}
        />
        {local.element && (
          <span className="hero-card-element" title={local.elementLabel}>{local.element}</span>
        )}
        <span className="hero-level-badge">{t('common.lvlShort', { n: hero.level })}</span>
        {!picker && !codex && (
          <span className="hero-hp-badge" title={t('heroCard.hp')}>❤️ {formatHeroHp(maxHp)}</span>
        )}
      </div>

      <div className="hero-card-name">{hero.name}</div>

      {!picker && <StarRow stars={hero.stars} maxStars={hero.maxStars} />}
    </div>
  );
}
