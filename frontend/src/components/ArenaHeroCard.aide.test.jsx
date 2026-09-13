import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import ArenaHeroCard from './ArenaHeroCard';

// Владелец 13.09: «если есть командир и саппорт — у командира „командир“, а у
// саппорта своя надпись, и лучше что-то красивое вместо „себе и командиру“».
// Метка «ОПОРА» — у танка/саппорта на месте опоры; у командира — корона.
describe('метка «Опора» на карточке героя', () => {
  afterEach(cleanup);
  const base = { name: 'Hero', rarity: 'epic', portrait: '/x.png', level: 10, stars: 2 };

  it('танк/саппорт на месте опоры: метка «ОПОРА» с подсказкой', () => {
    const { container } = render(
      <ArenaHeroCard {...base} isAide aideLabel="ОПОРА" aideHint="Опора — усиливает себя и командира" />,
    );
    const aide = container.querySelector('.haide');
    expect(aide).not.toBeNull();
    expect(aide.textContent).toContain('ОПОРА');
    expect(aide.getAttribute('title')).toBe('Опора — усиливает себя и командира');
    expect(container.querySelector('.hcmd')).toBeNull();
  });

  it('командир: корона, а не «Опора»', () => {
    const { container } = render(
      <ArenaHeroCard {...base} isCommander commanderLabel="КОМАНДИР" isAide aideLabel="ОПОРА" />,
    );
    expect(container.querySelector('.hcmd')).not.toBeNull();
    expect(container.querySelector('.haide')).toBeNull();
  });

  it('без командира в отряде меток нет', () => {
    const { container } = render(<ArenaHeroCard {...base} />);
    expect(container.querySelector('.hcmd')).toBeNull();
    expect(container.querySelector('.haide')).toBeNull();
  });
});
