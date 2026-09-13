// Раздел «Звёзды» (2026-09-13, владелец): звезда = карты этого героя + столько
// же карт ДРУГИХ героев той же редкости (выбирает игрок) + пыль. Все цены и
// редкость приходят с сервера (hero.progression), кнопка открыта, только когда
// хватает всего и выбрано ровно нужное число «других» карт.
import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

import { StarUpSection } from './HeroesTab';
import { I18nProvider } from '../i18n';
import { HEROES_CATALOG, normalizeHeroRarity } from '../data/heroesCatalog';

const epics = HEROES_CATALOG.filter((h) => normalizeHeroRarity(h.rarity) === 'epic');
const notEpic = HEROES_CATALOG.find((h) => normalizeHeroRarity(h.rarity) !== 'epic');
const [me, a, b] = epics;

const hero = {
  uid: 'h1', templateId: me.templateId, rarity: 'epic', stars: 2, maxStars: 10,
  progression: { starUpCost: 300, starUpCards: 2, starUpOtherCards: 2, starUpOtherRarity: 'epic' },
};
const backpack = { [me.templateId]: 2, [a.templateId]: 5, [b.templateId]: 1, [notEpic.templateId]: 9 };
const wrap = (props = {}) => render(
  <I18nProvider>
    <StarUpSection hero={hero} heroDust={1000} backpackCount={2} cardBackpack={backpack} onStarUp={() => {}} {...props} />
  </I18nProvider>,
);
const mainButton = () => screen.getByRole('button', { name: /3★/ });
const cards = (container) => [...container.querySelectorAll('.star-up-pick__card')];

describe('StarUpSection: карты героя + карты других героев той же редкости + пыль', () => {
  it('в выборе — только другие герои той же редкости', () => {
    const { container } = wrap();
    expect(cards(container)).toHaveLength(2);
  });

  it('пока не выбраны другие карты — кнопка закрыта; выбрал ровно нужное — открыта', () => {
    const { container } = wrap();
    expect(mainButton().disabled).toBe(true);
    const [ca, cb] = cards(container);
    fireEvent.click(ca);
    expect(mainButton().disabled).toBe(true);
    fireEvent.click(cb);
    expect(mainButton().disabled).toBe(false);
  });

  it('больше нужного не набрать: лишнее нажатие сбрасывает карту', () => {
    const { container } = wrap();
    const [ca] = cards(container);
    fireEvent.click(ca);
    fireEvent.click(ca);
    expect(mainButton().disabled).toBe(false);
    fireEvent.click(ca);
    expect(mainButton().disabled).toBe(true);
  });

  it('выбраны другие карты, но мало карт героя или пыли — кнопка закрыта', () => {
    const { container, unmount } = wrap({ backpackCount: 1 });
    cards(container).forEach((c) => fireEvent.click(c));
    expect(mainButton().disabled).toBe(true);
    unmount();
    const second = wrap({ heroDust: 10 });
    cards(second.container).forEach((c) => fireEvent.click(c));
    expect(mainButton().disabled).toBe(true);
  });

  it('нет подходящих карт — выбора нет, кнопка закрыта', () => {
    const { container } = wrap({ cardBackpack: { [me.templateId]: 2, [notEpic.templateId]: 3 } });
    expect(cards(container)).toHaveLength(0);
    expect(mainButton().disabled).toBe(true);
  });
});
