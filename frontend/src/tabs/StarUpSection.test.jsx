// Раздел «Звёзды» (2026-09-13, баг владельца: «добавили пыль, а ты убрал
// карты — надо чтоб было карты плюс пыль»). Звезда стоит И карты героя, И пыль:
// обе цены приходят с сервера (hero.progression.starUpCards / starUpCost), и
// кнопка открыта только когда хватает того и другого.
import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';

import { StarUpSection } from './HeroesTab';
import { I18nProvider } from '../i18n';

const hero = {
  uid: 'h1', templateId: 't1', stars: 2, maxStars: 5,
  progression: { starUpCost: 120, starUpCards: 2 },
};
const wrap = (props) => render(
  <I18nProvider><StarUpSection hero={hero} onStarUp={() => {}} {...props} /></I18nProvider>,
);

describe('StarUpSection: карты + пыль', () => {
  it('хватает карт и пыли — кнопка открыта, обе цены видны', () => {
    const { container } = wrap({ heroDust: 500, backpackCount: 2 });
    expect(screen.getByRole('button').disabled).toBe(false);
    expect(container.textContent).toMatch(/2 \((есть|have) 2\)/);
    expect(container.textContent).toMatch(/120 \((есть|have) 500\)/);
  });

  it('пыли хватает, карт нет — кнопка закрыта', () => {
    wrap({ heroDust: 500, backpackCount: 1 });
    expect(screen.getByRole('button').disabled).toBe(true);
  });

  it('карты есть, пыли мало — кнопка закрыта', () => {
    wrap({ heroDust: 50, backpackCount: 5 });
    expect(screen.getByRole('button').disabled).toBe(true);
  });

  it('кнопки «разобрать в пыль» в разделе нет — она сжигала бы нужные карты', () => {
    wrap({ heroDust: 500, backpackCount: 5 });
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });
});
