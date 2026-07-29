import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

// api is imported at module load; stub it so nothing hits the network.
vi.mock('../utils/api.js', () => ({ api: vi.fn(() => Promise.resolve({})) }));

import { api } from '../utils/api.js';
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
  api.mockReset();
  api.mockResolvedValue({ user: { id: 'u1' } });
});

describe('HeroDetailPage · layout (референс «Fingers of Twilight»)', () => {
  it('показывает полнофигурную вырезку героя поверх фоновой сцены', () => {
    wrap(<HeroDetailPage hero={makeOwnedHero()} rarity="rare" />);
    const image = screen.getByTestId('hero-card-insert');
    expect(image.getAttribute('src')).toContain(
      `/images/heroes/card-inserts/${catalogHero.templateId}_v1.webp`,
    );
    expect(image.getAttribute('src')).not.toContain('/battle-stance/');
    expect(document.querySelector('.hdp').style.getPropertyValue('--hdp-stage-bg'))
      .toContain('/images/backgrounds/hero-detail-chamber-bg-v1.webp');
  });

  it('6 ячеек 3+3: слева weapon/helm/ring, справа armor/boots + закрытая', () => {
    wrap(<HeroDetailPage hero={makeOwnedHero()} rarity="rare" />);
    const left = document.querySelector('.hdp-slots--left');
    const right = document.querySelector('.hdp-slots--right');
    ['weapon', 'helm', 'ring'].forEach((s) => {
      expect(left.querySelector(`[data-testid="gear-slot-${s}"]`)).toBeTruthy();
    });
    ['armor', 'boots'].forEach((s) => {
      expect(right.querySelector(`[data-testid="gear-slot-${s}"]`)).toBeTruthy();
    });
    const locked = screen.getByTestId('gear-slot-locked');
    expect(right.contains(locked)).toBe(true);
    expect(locked.disabled).toBe(true);
    expect(locked.textContent).toMatch(/Скоро/);
  });

  it('слоты-карточки: подпись имени предмета / имени слота, рамка редкости', () => {
    wrap(
      <HeroDetailPage
        hero={makeOwnedHero()}
        gear={{ weapon: { name: 'Железный Меч', rarity: 'rare', power: 42 } }}
        gearHints={{ boots: true }}
      />,
    );
    const weapon = screen.getByTestId('gear-slot-weapon');
    expect(weapon.querySelector('.hdp-slot__caption').textContent).toBe('Железный Меч');
    expect(weapon.className).toMatch(/hdp-slot--rarity-rare/);
    expect(weapon.textContent).toContain('42');
    // Пустой слот — «＋» и подпись слота.
    const helm = screen.getByTestId('gear-slot-helm');
    expect(helm.textContent).toContain('＋');
    expect(helm.querySelector('.hdp-slot__caption').textContent).toBe('Шлем');
    expect(screen.getByTestId('gear-slot-boots').querySelector('.hdp-slot__dot')).toBeTruthy();
  });

  it('верх: имя с эмблемой, Lock недоступен, Reborn зовёт onCodex', () => {
    const onCodex = vi.fn();
    wrap(<HeroDetailPage hero={makeOwnedHero()} onCodex={onCodex} />);
    expect(document.querySelector('.hdp-name').textContent).toContain(catalogHero.name);
    expect(document.querySelector('.hdp-name__emblem')).toBeTruthy();
    expect(screen.getByTestId('hero-lock').disabled).toBe(true);
    fireEvent.click(screen.getByTestId('hero-codex-open'));
    expect(onCodex).toHaveBeenCalledTimes(1);
  });

  it('порядок блоков панели: шапка → статы → навыки → цена → кнопки', () => {
    wrap(
      <HeroDetailPage
        hero={makeOwnedHero({ power: 777 })}
        skills={catalogHero.skills || []}
        levelUp={{ cost: 100, woodCost: 0, canAfford: true, have: { gold: 500, wood: 0 }, onLevelUp: () => {} }}
        destroy={{ canDestroy: true, title: '', onDestroy: () => {} }}
      />,
    );
    const panel = document.querySelector('.hdp-panel');
    const order = [...panel.children].map((el) => el.className.split(' ')[0]);
    expect(order).toEqual(['hdp-meta', 'hdp-stats', 'hdp-skills', 'hdp-cost', 'hdp-actions']);
  });

  it('шапка: редкость со звёздами, уровень; ВСЕ статы STR/INT/STA/AGI/ACC; навыки с меткой A', () => {
    wrap(
      <HeroDetailPage
        hero={makeOwnedHero({ power: 777 })}
        skills={catalogHero.skills || []}
        rarity="epic"
      />,
    );
    const meta = screen.getByTestId('hero-meta');
    expect(meta.textContent).toMatch(/★/);
    expect(meta.textContent).toMatch(/10/); // уровень
    const stats = screen.getByTestId('hero-stats');
    expect(stats.querySelectorAll('.hdp-stat').length).toBe(5);
    ['Атака', 'Интеллект', 'Здоровье', 'Скорость', 'Крит'].forEach((label) => {
      expect(stats.textContent).toContain(label);
    });
    const banner = screen.getByTestId('hero-power-banner');
    expect(banner.textContent).toContain('777');
    const skillsRow = screen.getByTestId('hero-skills');
    expect(skillsRow.querySelector('.hdp-skill__ult')).toBeTruthy();
  });

  it('цена апгрейда: текущее/нужно, нехватка подсвечена', () => {
    wrap(
      <HeroDetailPage
        hero={makeOwnedHero()}
        levelUp={{ cost: 1000, woodCost: 0, canAfford: false, have: { gold: 300, wood: 0 }, onLevelUp: () => {} }}
      />,
    );
    const cost = screen.getByTestId('hero-upcost');
    expect(cost.textContent).toContain('300/1');
    expect(cost.querySelector('.hdp-cost__lack')).toBeTruthy();
  });

  it('стрелки prev/next вызывают колбэки; без колбэков не рендерятся', () => {
    const onPrev = vi.fn();
    const onNext = vi.fn();
    const { unmount } = wrap(<HeroDetailPage hero={makeOwnedHero()} onPrev={onPrev} onNext={onNext} />);
    fireEvent.click(screen.getByTestId('hero-prev'));
    fireEvent.click(screen.getByTestId('hero-next'));
    expect(onPrev).toHaveBeenCalledTimes(1);
    expect(onNext).toHaveBeenCalledTimes(1);
    unmount();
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

  it('«Снять всё» видна только с unequipAll.visible и зовёт обработчик', () => {
    const onUnequipAll = vi.fn();
    wrap(
      <HeroDetailPage
        hero={makeOwnedHero()}
        unequipAll={{ visible: true, busy: false, onUnequipAll }}
      />,
    );
    fireEvent.click(screen.getByTestId('hero-unequip-all'));
    expect(onUnequipAll).toHaveBeenCalledTimes(1);
  });

  it('«Обновление» (hero-levelup) вызывает onLevelUp', () => {
    const onLevelUp = vi.fn();
    wrap(
      <HeroDetailPage
        hero={makeOwnedHero()}
        levelUp={{ cost: 100, woodCost: 0, canAfford: true, have: { gold: 500, wood: 0 }, onLevelUp }}
      />,
    );
    const btn = screen.getByTestId('hero-levelup');
    expect(btn.textContent).toMatch(/Обновление/);
    fireEvent.click(btn);
    expect(onLevelUp).toHaveBeenCalledTimes(1);
  });

  it('нижние вкладки переключают страницы (не скролл-якоря)', () => {
    wrap(
      <HeroDetailPage
        hero={makeOwnedHero()}
        pages={{
          stars: <div data-testid="page-stars-content">STARS</div>,
          skills: <div>SKILLS</div>,
          expertise: <div>EXP</div>,
        }}
      />,
    );
    // По умолчанию — страница «Герой».
    expect(screen.getByTestId('hero-power-banner')).toBeTruthy();
    expect(screen.getByTestId('hero-nav-hero').className).toMatch(/hdp-nav__btn--active/);
    // «Старс» — страница слияния вместо layout героя.
    fireEvent.click(screen.getByTestId('hero-nav-stars'));
    expect(screen.queryByTestId('hero-power-banner')).toBeNull();
    expect(screen.getByTestId('hero-page-stars')).toBeTruthy();
    expect(screen.getByTestId('page-stars-content')).toBeTruthy();
    expect(screen.getByTestId('hero-nav-stars').className).toMatch(/hdp-nav__btn--active/);
    // «Скилы» / «Мастерство» — свои страницы.
    fireEvent.click(screen.getByTestId('hero-nav-skills'));
    expect(screen.getByTestId('hero-page-skills')).toBeTruthy();
    fireEvent.click(screen.getByTestId('hero-nav-expertise'));
    expect(screen.getByTestId('hero-page-expertise')).toBeTruthy();
    // Назад на «Герой».
    fireEvent.click(screen.getByTestId('hero-nav-hero'));
    expect(screen.getByTestId('hero-power-banner')).toBeTruthy();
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
    expect(document.querySelector('.hdp-name').textContent).toContain(catalogHero.name);
    fireEvent.click(screen.getByTestId('hero-next'));
    expect(document.querySelector('.hdp-name').textContent).toContain(catalogHero2.name);
    fireEvent.click(screen.getByTestId('hero-prev'));
    expect(document.querySelector('.hdp-name').textContent).toContain(catalogHero.name);
  });

  it('«Снять всё» последовательно зовёт /api/hero/gear/unequip по надетым слотам', async () => {
    const hero = makeOwnedHero({ gear: { weapon: 'eq_1', helm: null, armor: null, boots: null, ring: 'eq_2' } });
    renderTab([hero]);
    await openDetail(catalogHero.name);
    fireEvent.click(screen.getByTestId('hero-unequip-all'));
    await waitFor(() => {
      expect(api).toHaveBeenCalledWith('/api/hero/gear/unequip', { userId: 'u1', heroUid: 'h1', slot: 'weapon' });
      expect(api).toHaveBeenCalledWith('/api/hero/gear/unequip', { userId: 'u1', heroUid: 'h1', slot: 'ring' });
    });
    // Только надетые слоты — ровно 2 вызова.
    expect(api.mock.calls.filter(([url]) => url === '/api/hero/gear/unequip').length).toBe(2);
  });

  it('«Снять всё» скрыта, когда снаряжения нет', async () => {
    renderTab([makeOwnedHero()]);
    await openDetail(catalogHero.name);
    expect(screen.queryByTestId('hero-unequip-all')).toBeNull();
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

  it('вкладки рендерят реальные секции: Старс / Скилы / Мастерство', async () => {
    renderTab([makeOwnedHero()]);
    await openDetail(catalogHero.name);
    fireEvent.click(screen.getByTestId('hero-nav-stars'));
    expect(document.querySelector('[data-testid="hero-page-stars"] .star-up-wrap, [data-testid="hero-page-stars"] .empty-text')).toBeTruthy();
    fireEvent.click(screen.getByTestId('hero-nav-skills'));
    expect(document.querySelector('[data-testid="hero-page-skills"] .skills-list')).toBeTruthy();
    fireEvent.click(screen.getByTestId('hero-nav-expertise'));
    expect(document.querySelector('[data-testid="hero-page-expertise"] .expertise-wrap')).toBeTruthy();
    fireEvent.click(screen.getByTestId('hero-nav-hero'));
    expect(screen.getByTestId('hero-power-banner')).toBeTruthy();
  });
});
