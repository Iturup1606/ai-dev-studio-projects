import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

// api is imported at module load; stub it so nothing hits the network.
vi.mock('../utils/api.js', () => ({ api: vi.fn(() => Promise.resolve({})) }));

import { api } from '../utils/api.js';
import { HeroDetailCard, HeroGearSheet, estimateHeroPower } from './HeroCard';
import HeroesTab from '../tabs/HeroesTab';
import { HEROES_CATALOG } from '../data/heroesCatalog';
import { I18nProvider } from '../i18n';
import ru from '../i18n/locales/ru';
import { InfoProvider } from '../components/InfoTooltip';

const catalogHero = HEROES_CATALOG[0];
// Тесты рендерят в ru: имя героя на экране — из словаря heroName.
const heroName = ru.heroName[catalogHero.templateId];

function makeOwnedHero(overrides = {}) {
  return {
    ...catalogHero,
    uid: 'h1',
    level: 10,
    stars: 2,
    maxStars: 5,
    stats: { str: 20, int: 10, sta: 15, agi: 12, acc: 8 },
    base: { str: 20, int: 10, sta: 15, agi: 12, acc: 8 },
    skills: catalogHero.skills,
    progression: { levelUpCost: 100 },
    gear: { weapon: null, helm: null, armor: null, boots: null, ring: null },
    ...overrides,
  };
}

const wrap = (node) => render(
  <I18nProvider initialLocale="ru">
    <InfoProvider>{node}</InfoProvider>
  </I18nProvider>,
);

beforeEach(() => {
  api.mockReset();
  api.mockResolvedValue({ user: { id: 'u1' } });
});

describe('HeroCard · helpers (мощь)', () => {
  it('estimateHeroPower считает взвешенную сумму статов', () => {
    const hero = makeOwnedHero();
    // 20*2.2 + 10*1.4 + 15 + 12*0.9 + 8 = 91.8 → 92
    expect(estimateHeroPower(hero)).toBe(92);
  });

  it('estimateHeroPower предпочитает серверное hero.power', () => {
    expect(estimateHeroPower(makeOwnedHero({ power: 500 }))).toBe(500);
  });
});

describe('HeroCard · HeroDetailCard (layout)', () => {
  it('рендерит 4 слота экипировки, мощь и кнопки действий', () => {
    const hero = makeOwnedHero();
    wrap(<HeroDetailCard hero={hero} rarity="rare" levelUp={{ cost: 100, woodCost: 0, canAfford: true, onLevelUp: () => {} }} />);
    expect(screen.getByTestId('gear-slot-weapon')).toBeTruthy();
    expect(screen.getByTestId('gear-slot-helm')).toBeTruthy();
    expect(screen.getByTestId('gear-slot-armor')).toBeTruthy();
    expect(screen.getByTestId('gear-slot-boots')).toBeTruthy();
    expect(screen.getByText(/Мощь/)).toBeTruthy();
    expect(screen.getByTestId('hero-levelup')).toBeTruthy();
  });

  it('пустой слот зовёт onGearSlot, заполненный показывает мощь предмета', () => {
    const hero = makeOwnedHero();
    const onGearSlot = vi.fn();
    wrap(
      <HeroDetailCard
        hero={hero}
        onGearSlot={onGearSlot}
        gear={{ weapon: { name: 'Железный Меч', rarity: 'common', power: 42 } }}
      />,
    );
    fireEvent.click(screen.getByTestId('gear-slot-boots'));
    expect(onGearSlot).toHaveBeenCalledWith('boots');
    expect(screen.getByText('42')).toBeTruthy();
  });
});

describe('HeroCard · HeroGearSheet (выбор предмета)', () => {
  it('показывает кнопку «Снять» для надетого и зовёт onUnequip', () => {
    const onUnequip = vi.fn();
    wrap(
      <HeroGearSheet
        slot="weapon"
        equipped={{ name: 'Железный Меч', rarity: 'common', power: 42 }}
        items={[]}
        onUnequip={onUnequip}
        onClose={() => {}}
      />,
    );
    fireEvent.click(screen.getByText('Снять'));
    expect(onUnequip).toHaveBeenCalledTimes(1);
  });

  it('клик по предмету зовёт onEquip; пустой список — заглушка', () => {
    const onEquip = vi.fn();
    const item = { id: 'iron_sword', itemUid: 'eq_1', name: 'Железный Меч', rarity: 'common', power: 42 };
    const { unmount } = wrap(
      <HeroGearSheet slot="weapon" equipped={null} items={[item]} onEquip={onEquip} onClose={() => {}} />,
    );
    fireEvent.click(document.querySelector('.gear-sheet__item'));
    expect(onEquip).toHaveBeenCalledWith(item);
    unmount();
    wrap(<HeroGearSheet slot="armor" equipped={null} items={[]} onEquip={onEquip} onClose={() => {}} />);
    expect(screen.getByText(/нет предметов/)).toBeTruthy();
  });
});

describe('HeroesTab · экипировка героя (флоу с api)', () => {
  const backpackItems = { 'equip:iron_sword': 1 };
  const equipmentRolls = { iron_sword: { itemUid: 'eq_1', bonus: { atk: 5 }, power: 42 } };

  function renderTab(heroOverrides = {}) {
    const onUserUpdate = vi.fn();
    const utils = wrap(
      <HeroesTab
        heroes={[makeOwnedHero(heroOverrides)]}
        battleTeam={[]}
        resources={{ gold: 1000, wood: 1000, crystals: 0 }}
        backpackItems={backpackItems}
        equipmentRolls={equipmentRolls}
        userId="u1"
        onUserUpdate={onUserUpdate}
        onLevelUp={() => {}}
        onSkillUp={() => {}}
        onStarUp={() => {}}
        onFuse={() => {}}
        onTeamToggle={() => {}}
      />,
    );
    return { ...utils, onUserUpdate };
  }

  async function openDetail() {
    // WIP 04.09: карточка кодекса — ArenaHeroCard (div.ba-card без role=
    // "button"); открываем деталь кликом по карточке с именем героя (.cname).
    const nameEl = await screen.findByText(heroName, { selector: '.cname' });
    fireEvent.click(nameEl.closest('.ba-card'));
    await screen.findByTestId('gear-slot-weapon');
  }

  it('надевание: слот → выбор предмета → POST /api/hero/gear/equip', async () => {
    const { onUserUpdate } = renderTab();
    await openDetail();
    fireEvent.click(screen.getByTestId('gear-slot-weapon'));
    const itemBtn = await waitFor(() => document.querySelector('.gear-sheet__item'));
    expect(itemBtn).toBeTruthy();
    fireEvent.click(itemBtn);
    await waitFor(() => {
      expect(api).toHaveBeenCalledWith('/api/hero/gear/equip', { userId: 'u1', heroUid: 'h1', itemUid: 'iron_sword' });
    });
    expect(onUserUpdate).toHaveBeenCalled();
  });

  it('снятие: заполненный слот → «Снять» → POST /api/hero/gear/unequip', async () => {
    renderTab({ gear: { weapon: 'eq_1', helm: null, armor: null, boots: null, ring: null } });
    await openDetail();
    fireEvent.click(screen.getByTestId('gear-slot-weapon'));
    fireEvent.click(await screen.findByText('Снять'));
    await waitFor(() => {
      expect(api).toHaveBeenCalledWith('/api/hero/gear/unequip', { userId: 'u1', heroUid: 'h1', slot: 'weapon' });
    });
  });

  it('ошибка api показывается в шите, шит не закрывается', async () => {
    api.mockRejectedValue(new Error('GEAR_ROUTE_MISSING'));
    renderTab();
    await openDetail();
    fireEvent.click(screen.getByTestId('gear-slot-weapon'));
    const itemBtn = await waitFor(() => document.querySelector('.gear-sheet__item'));
    fireEvent.click(itemBtn);
    await screen.findByText('GEAR_ROUTE_MISSING');
    expect(document.querySelector('.gear-sheet')).toBeTruthy();
  });
});
