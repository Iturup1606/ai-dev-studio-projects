import React from 'react';
import ArenaHeroCard from './ArenaHeroCard';
import heroesConfig from '../../../shared/heroes-config.json';
import './ArenaHeroCard.css';

/** Превью всех карточек героев (точь-в-точь battle-arena). Открывается ?cards=1. */
export default function ArenaCardsPreview() {
  const RANK = { mythic: 0, legendary: 1, epic: 2, rare: 3, uncommon: 4, common: 5 };
  const list = [...heroesConfig.heroes].sort((a, b) => (RANK[a.rarity] ?? 9) - (RANK[b.rarity] ?? 9));
  return (
    <div style={{ minHeight: '100vh', background: '#12151d', padding: 12 }}>
      <div className="ba-card-grid" style={{ maxWidth: 480, margin: '0 auto' }}>
        {list.map((h) => (
          <ArenaHeroCard
            key={h.heroId}
            name={h.name}
            rarity={h.rarity}
            portrait={`/images/battle-arena/heroes/${h.heroId}/card.webp`}
            fallbackPortrait={h.portrait}
            classLabel={h.class || h.combatRole}
            passiveIcon={h.passive && h.passive.icon}
            level={1}
          />
        ))}
      </div>
    </div>
  );
}
