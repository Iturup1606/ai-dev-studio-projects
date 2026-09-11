import React, { useEffect, useState } from 'react';
import StarRow from './StarRow';
import { heroCodexPortraitSrc } from '../data/heroesCatalog';
import { rarityOf } from '../app/gameUiShared';
import { useI18n } from '../i18n';
import { heroDisplayName } from '../utils/heroName';

const REWARDS_BACKGROUNDS = [
  '/images/rewards-bg/hall.webp',
  '/images/rewards-bg/throne.webp',
];

function SummonCard({ hero, revealed, onClick }) {
  const { t } = useI18n();
  const rarity = rarityOf(hero);
  const portrait = heroCodexPortraitSrc(hero);
  const name = heroDisplayName(t, hero);
  return (
    <button
      className={`summon-card summon-card-${rarity.key} ${revealed ? 'summon-card-revealed' : ''}`}
      onClick={() => revealed && onClick(hero)}
    >
      <div className="summon-card-inner" style={{ '--rarity-color': rarity.color, '--rarity-glow': rarity.glow }}>
        <div className="summon-card-face summon-card-back">
          <span className="summon-card-emblem">⚜️</span>
        </div>
        <div className="summon-card-face summon-card-front">
          <div className="summon-card-img">
            <img src={portrait} alt={name} onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }} />
          </div>
          <p className="summon-card-name">{name}</p>
        </div>
      </div>
    </button>
  );
}

function RewardsSplash({ hero, index, total, onNext, onSkipAll }) {
  const { t } = useI18n();
  const rarity = rarityOf(hero);
  const isHighRarity = rarity.key === 'epic' || rarity.key === 'legendary' || rarity.key === 'mythic';
  const portrait = heroCodexPortraitSrc(hero);
  const name = heroDisplayName(t, hero);
  const [bg] = useState(() => REWARDS_BACKGROUNDS[Math.floor(Math.random() * REWARDS_BACKGROUNDS.length)]);
  return (
    <div
      className={`rewards-splash ${isHighRarity ? 'rewards-splash-shake' : ''}`}
      style={{ '--rarity-color': rarity.color, '--rarity-glow': rarity.glow }}
      onClick={onNext}
    >
      <img className="rewards-splash-bg" src={bg} alt=""
        onError={(e) => { e.target.style.display = 'none'; }} />
      <div className="rewards-splash-counter">{t('summonReveal.counter', { current: index + 1, total })}</div>
      {onSkipAll && (
        <button className="rewards-skip-btn" onClick={(e) => { e.stopPropagation(); onSkipAll(); }}>
          {t('intro.skip')}
        </button>
      )}
      <div className="rewards-splash-art">
        <img src={portrait} alt={name} onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }} />
      </div>
      <div className="rewards-splash-info">
        <h2 className="rewards-title">✦ Rewards ✦</h2>
        <p className="rewards-hero-name">{name}</p>
        <StarRow stars={hero.stars} maxStars={hero.maxStars} />
        {hero.isDuplicate && hero.wentToBackpack && (
          <p className="rewards-dust-badge">🎒 {t('summonReveal.dupToBackpack')}</p>
        )}
        {hero.isDuplicate && !hero.wentToBackpack && (
          <p className="rewards-dust-badge">🧪 {t('summonReveal.dupDust', { n: hero.dustGained })}</p>
        )}
      </div>
      <p className="rewards-tap-hint">{t('summonReveal.tapHint')}</p>
    </div>
  );
}

export default function SummonReveal({ pulls, title, onDone, onAgain }) {
  const { t } = useI18n();
  const [phase, setPhase] = useState('showcase');
  const [showcase, setShowcase] = useState(0);

  useEffect(() => {
    setPhase('showcase');
    setShowcase(0);
  }, [pulls]);

  function nextShowcase() {
    setShowcase((prev) => {
      const next = prev + 1;
      if (next >= pulls.length) { setPhase('grid'); return prev; }
      return next;
    });
  }

  function skipToGrid() { setPhase('grid'); }

  const DIAMOND_LAYOUTS = { 10: [2, 3, 3, 2], 5: [1, 2, 2], 3: [1, 1, 1], 1: [1] };
  const layout = DIAMOND_LAYOUTS[pulls.length] || [pulls.length];
  const rows = [];
  let cursor = 0;
  for (const count of layout) {
    rows.push(pulls.slice(cursor, cursor + count));
    cursor += count;
  }

  return (
    <div className="summon-reveal">
      {phase === 'showcase' && pulls[showcase] && (
        <RewardsSplash
          hero={pulls[showcase]}
          index={showcase}
          total={pulls.length}
          onNext={nextShowcase}
          onSkipAll={skipToGrid}
        />
      )}

      {phase === 'grid' && (
        <>
          <div className="summon-reveal-header">
            {title && <h3>{title}</h3>}
          </div>
          <div className="summon-diamond">
            {rows.map((row, ri) => (
              <div key={ri} className="summon-diamond-row">
                {row.map((hero, i) => (
                  <SummonCard key={`${ri}-${i}-${hero.name}`} hero={hero} revealed onClick={() => {}} />
                ))}
              </div>
            ))}
          </div>
          <div className="summon-actions">
            <button className="btn btn-ghost" onClick={onDone}>‹ {t('summonReveal.backToAltar')}</button>
            {onAgain && <button className="btn btn-gold" onClick={onAgain}>🔮 {t('summonReveal.again')}</button>}
          </div>
        </>
      )}
    </div>
  );
}
