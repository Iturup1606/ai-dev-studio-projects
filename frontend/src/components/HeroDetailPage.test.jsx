import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

// api is imported at module load; stub it so nothing hits the network.
vi.mock('../utils/api.js', () => ({ api: vi.fn(() => Promise.resolve({})) }));

import HeroDetailPage from './HeroDetailPage';
import HeroesTab from '../tabs/HeroesTab';
import { HEROES_CATALOG } from '../data/heroesCatalog';
import { I18nProvider } from '../i18n';
import { InfoProvider } from '../components/InfoTooltip';

const catalogHero = HEROES_CATALOG[0];
const catalogHero2 = HEROES_CATALOG[1];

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
  vi.clearAllMocks();
});

describe('HeroDetailPage · layout (референс Apollo)', () => {
  it('слоты по бокам: слева weapon/helm/ring, справа armor/boots', () => {
    wrap(<HeroDetailPage hero={makeOwnedHero()} rarity="rare" />);
    const left = document.querySelector('.hdp-slots--left');
    const right = document.querySelector('.hdp-slots--right');
    expect(left.querySelector('[data-testid="gear-slot-weapon"]')).toBeTruthy();
    expect(left.querySelector('[data-testid="gear-slot-helm"]')).toBeTruthy();
    expect(left.querySelector('[data-testid="gear-slot-ring"]')).toBeTruthy();
    expect(right.querySelector('[data-testid="gear-slot-armor"]')).toBeTruthy();
    expect(right.querySelector('[data-testid="gear-slot-boots"]')).toBeTruthy();
  });

  it('пустой слот — «＋», заполненный — предмет; красная точка при hint', () => {
    wrap(
      <HeroDetailPage
        hero={makeOwnedHero()}
        gear={{ weapon: { name: 'Железный Меч', rarity: 'common', power: 42 } }}
        gearHints={{ boots: true }}
      />,
    );
    expect(screen.getByTestId('gear-slot-helm').textContent).toContain('＋');
    expect(screen.getByTestId('gear-slot-weapon').textContent).toContain('42');
    expect(screen.getByTestId('gear-slot-boots').querySelector('.hdp-slot__dot')).toBeTruthy();
  });

  it('баннер мощи, строка статов (LV/HP/ATK/SPD), имя и звёзды', () => {
    wrap(<HeroDetailPage hero={makeOwnedHero({ power: 777 })} rarity="epic" />);
    const banner = screen.getByTestId('hero-power-banner');
    expect(banner.textContent).toMatch(/Мощь/);
    expect(banner.textContent).toContain('777');
    const stats = document.querySelector('.hdp-stats');
    ['УР', 'HP', 'ATK', 'SPD'].forEach((label) => {
      expect(stats.textContent).toContain(label);
    });
    expect(document.querySelector('.hdp-name').textContent).toBe(catalogHero.name);
    expect(document.querySelector('.hdp-stars .star-row')).toBeTruthy();
  });

  it('стрелки prev/next вызывают колбэки', () => {
    const onPrev = vi.fn();
    const onNext = vi.fn();
    wrap(<HeroDetailPage hero={makeOwnedHero()} onPrev={onPrev} onNext={onNext} />);
    fireEvent.click(screen.getByTestId('hero-prev'));
    fireEvent.click(screen.getByTestId('hero-next'));
    expect(onPrev).toHaveBeenCalledTimes(1);
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it('без колбэков стрелки не рендерятся', () => {
    wrap(<HeroDetailPage hero={makeOwnedHero()} />);
    expect(screen.queryByTestId('hero-prev')).toBeNull();
    expect(screen.queryByTestId('hero-next')).toBeNull();
  });

  it('«Удалить» вызывает onDestroy; недоступна при canDestroy=false', () => {
    const onDestroy = vi.fn();
    wrap(
      <HeroDetailPage
        hero={makeOwnedHero()}
        destroy={{ canDestroy: true, title: '', onDestroy }}
      />,
    );
    fireEvent.click(screen.getByTestId('hero-destroy'));
    expect(onDestroy).toHaveBeenCalledTimes(1);

    const locked = vi.fn();
    wrap(
      <HeroDetailPage
        hero={makeOwnedHero({ maxStars: 8 })}
        destroy={{ canDestroy: false, title: 'Нельзя', onDestroy: locked }}
      />,
    );
    const btn = screen.getAllByTestId('hero-destroy')[1];
    expect(btn.disabled).toBe(true);
    fireEvent.click(btn);
    expect(locked).not.toHaveBeenCalled();
  });

  it('«Обновление» (hero-levelup) вызывает onLevelUp, цена видна', () => {
    const onLevelUp = vi.fn();
    wrap(
      <HeroDetailPage
        hero={makeOwnedHero()}
        levelUp={{ cost: 100, woodCost: 0, canAfford: true, onLevelUp }}
      />,
    );
    const btn = screen.getByTestId('hero-levelup');
    expect(btn.textContent).toMatch(/Обновление/);
    fireEvent.click(btn);
    expect(onLevelUp).toHaveBeenCalledTimes(1);
  });
});

describe('HeroesTab · детальная страница (интеграция)', () => {
  function renderTab(heroes, extra = {}) {
    const spies = {
      onLevelUp: vi.fn(),
      onDestroy: vi.fn(),
      onUserUpdate: vi.fn(),
    };
    wrap(
      <HeroesTab
        heroes={heroes}
        battleTeam={[]}
        resources={{ gold: 1000, wood: 1000, crystals: 0 }}
        backpackItems={{}}
        userId="u1"
        onSkillUp={() => {}}
        onStarUp={() => {}}
        onFuse={() => {}}
        onTeamToggle={() => {}}
        {...spies}
        {...extra}
      />,
    );
    return spies;
  }

  async function openDetail(name) {
    fireEvent.click(await screen.findByRole('button', { name }));
    await screen.findByTestId('hero-power-banner');
  }

  it('стрелки prev/next переключают героя по порядку списка', async () => {
    const h1 = makeOwnedHero();
    const h2 = { ...makeOwnedHero(), ...catalogHero2, uid: 'h2', templateId: catalogHero2.templateId };
    renderTab([h1, h2]);
    await openDetail(catalogHero.name);
    expect(document.querySelector('.hdp-name').textContent).toBe(catalogHero.name);
    fireEvent.click(screen.getByTestId('hero-next'));
    expect(document.querySelector('.hdp-name').textContent).toBe(catalogHero2.name);
    fireEvent.click(screen.getByTestId('hero-prev'));
    expect(document.querySelector('.hdp-name').textContent).toBe(catalogHero.name);
  });

  it('«Удалить» недоступна для эпика (maxStars > 5)', async () => {
    const epic = makeOwnedHero({ maxStars: 8, stars: 6 });
    renderTab([epic], { backpack: { [epic.templateId]: 3 } });
    await openDetail(catalogHero.name);
    expect(screen.getByTestId('hero-destroy').disabled).toBe(true);
  });

  it('«Удалить» для common с дублями вызывает onDestroy(templateId, 1)', async () => {
    const hero = makeOwnedHero();
    const { onDestroy } = renderTab([hero], { backpack: { [hero.templateId]: 2 } });
    await openDetail(catalogHero.name);
    const btn = screen.getByTestId('hero-destroy');
    expect(btn.disabled).toBe(false);
    fireEvent.click(btn);
    expect(onDestroy).toHaveBeenCalledWith(hero.templateId, 1);
  });

  it('«Удалить» недоступна без карт-дублей в рюкзаке', async () => {
    renderTab([makeOwnedHero()], { backpack: {} });
    await openDetail(catalogHero.name);
    expect(screen.getByTestId('hero-destroy').disabled).toBe(true);
  });

  it('«Обновление» вызывает onLevelUp(uid), testid сохранён для онбординга', async () => {
    const { onLevelUp } = renderTab([makeOwnedHero()]);
    await openDetail(catalogHero.name);
    fireEvent.click(screen.getByTestId('hero-levelup'));
    expect(onLevelUp).toHaveBeenCalledWith('h1');
  });

  it('кнопка «назад» возвращает к списку героев', async () => {
    renderTab([makeOwnedHero()]);
    await openDetail(catalogHero.name);
    fireEvent.click(screen.getByTestId('hero-back'));
    expect(screen.queryByTestId('hero-power-banner')).toBeNull();
  });
});
