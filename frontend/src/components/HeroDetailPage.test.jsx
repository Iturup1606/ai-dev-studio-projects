import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

// api is imported at module load; stub it so nothing hits the network.
vi.mock('../utils/api.js', () => ({ api: vi.fn(() => Promise.resolve({})) }));

import { api } from '../utils/api.js';
import HeroDetailPage from './HeroDetailPage';
import HeroesTab from '../tabs/HeroesTab';
import { HEROES_CATALOG } from '../data/heroesCatalog';
import { formatHeroHp, resolveCombatProfile } from '../utils/heroDisplay';
import { fmt } from '../utils/gameFormat';
import { I18nProvider } from '../i18n';
import ru from '../i18n/locales/ru';
import { InfoProvider } from '../components/InfoTooltip';

const catalogHero = HEROES_CATALOG[0];
const catalogHero2 = HEROES_CATALOG[1];
// Тесты рендерят в ru: имя героя на экране — из словаря heroName, не английское.
const heroName = ru.heroName[catalogHero.templateId];
const heroName2 = ru.heroName[catalogHero2.templateId];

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
      `/images/battle-arena/heroes/${catalogHero.templateId}/card.webp`,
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

  it('верх: имя по центру, Lock недоступен, Reborn зовёт onCodex', () => {
    const onCodex = vi.fn();
    wrap(<HeroDetailPage hero={makeOwnedHero()} onCodex={onCodex} />);
    expect(document.querySelector('.hdp-name').textContent).toContain(heroName);
    const lock = screen.getByTestId('hero-lock');
    expect(lock.disabled).toBe(true);
    expect(lock.querySelector('img').getAttribute('src')).toContain('hero-lock.webp');
    const codexBtn = screen.getByTestId('hero-codex-open');
    expect(codexBtn.querySelector('img').getAttribute('src')).toContain('hero-codex.webp');
    fireEvent.click(codexBtn);
    expect(onCodex).toHaveBeenCalledTimes(1);
  });

  it('бейдж стихии — сгенерированная иконка по elementKey', () => {
    wrap(<HeroDetailPage hero={makeOwnedHero()} />);
    const badge = document.querySelector('.hdp-elem-badge img');
    expect(badge).toBeTruthy();
    expect(badge.getAttribute('src')).toMatch(/\/images\/ui\/element-(fire|ice|lightning|neutral)\.webp/);
  });

  it('порядок блоков панели: шапка → статы → навыки → цена → кнопки', () => {
    wrap(
      <HeroDetailPage
        hero={makeOwnedHero({ power: 777 })}
        skills={catalogHero.skills || []}
        levelUp={{ cost: 100, woodCost: 0, canAfford: true, have: { gold: 500, wood: 0 }, onLevelUp: () => {} }}
      />,
    );
    const panel = document.querySelector('.hdp-panel');
    const order = [...panel.children].map((el) => el.className.split(' ')[0]);
    expect(order).toEqual(['hdp-meta', 'hdp-stats', 'hdp-skills', 'hdp-cost', 'hdp-actions']);
  });

  it('шапка: редкость со звёздами, уровень; 6 боевых статов + HP; навыки с меткой A', () => {
    wrap(
      <HeroDetailPage
        hero={makeOwnedHero({ power: 777, maxHp: 5200 })}
        skills={catalogHero.skills || []}
        rarity="epic"
      />,
    );
    const meta = screen.getByTestId('hero-meta');
    expect(meta.textContent).toMatch(/★/);
    expect(meta.textContent).toMatch(/10/); // уровень
    const stats = screen.getByTestId('hero-stats');
    // 2.0.20: клеток семь — к силе крита добавлен его ШАНС. Владелец: «не видно
    // крит-шанса, только крит-урон» — это разные вещи, и качаются они порознь.
    expect(stats.querySelectorAll('.hdp-stat').length).toBe(7);
    // 1.9.0: подписи БОЕВЫЕ (значения в клетках — тоже боевые). Раньше брались
    // подписи экспертизы, и клетка с ЗАЩИТОЙ выходила под ярлыком «Здоровье» —
    // игрок видел в карточке два HP и ни одной защиты.
    ['ATK', 'INT', 'DEF', 'SPD', 'CRIT', 'CRIT DMG', 'HP'].forEach((label) => {
      expect(stats.textContent).toContain(label);
    });
    expect(stats.textContent).not.toContain('Здоровье');
    expect(stats.querySelectorAll('.hdp-stat--hp').length).toBe(1);
    // HP — каталожный combatProfile (как в кодексе), k-формат.
    const catalogCp = HEROES_CATALOG.find((c) => c.templateId === catalogHero.templateId)?.combatProfile;
    expect(stats.querySelector('.hdp-stat--hp').textContent).toContain(formatHeroHp(catalogCp.hp));
    const banner = screen.getByTestId('hero-power-banner');
    expect(banner.textContent).toContain('777');
    const skillsRow = screen.getByTestId('hero-skills');
    expect(skillsRow.querySelector('.hdp-skill__ult')).toBeTruthy();
  });

  it('статы страницы берутся с СЕРВЕРА, а не из статичного каталога', () => {
    // Регрессия: каталожный combatProfile перекрывал серверный, поэтому уровни,
    // звёзды, экспертиза и прокачка характеристик не меняли ATK/DEF/SPD —
    // игрок вкладывал ресурсы, а цифры на карточке стояли на месте.
    // critDmg — сила крита: с 2.0.11 в клетке стоит она, а не шанс.
    const serverCp = { hp: 1600, atk: 43, def: 18, mitigationPct: 12, spd: 10, crit: 6, critDmg: 2.15, int: 10 };
    const hero = makeOwnedHero({ maxHp: 1600, combatProfile: serverCp });
    wrap(<HeroDetailPage hero={hero} />);
    const stats = screen.getByTestId('hero-stats');
    const values = [...stats.querySelectorAll('.hdp-stat b')].map((el) => el.textContent);
    expect(values).toEqual([
      // Первой идёт клетка шанса крита (2.0.20), дальше прежний порядок.
      `${serverCp.crit}%`,
      String(serverCp.atk),
      String(serverCp.int),
      String(serverCp.def),
      String(serverCp.spd),
      `${Math.round(serverCp.critDmg * 100)}%`,
      formatHeroHp(serverCp.hp),
    ]);
  });

  it('каталог остаётся фолбэком, если сервер профиль не прислал', () => {
    const hero = makeOwnedHero({ combatProfile: undefined });
    wrap(<HeroDetailPage hero={hero} />);
    const catalogCp = HEROES_CATALOG.find((c) => c.templateId === hero.templateId)?.combatProfile;
    const stats = screen.getByTestId('hero-stats');
    const values = [...stats.querySelectorAll('.hdp-stat b')].map((el) => el.textContent);
    // 2.0.20: нулевая клетка — шанс крита, атака сместилась на первую.
    expect(values[1]).toBe(String(catalogCp.atk));
  });

  it('статы включают бонус экипировки (gearStats) боевыми формулами бэка', () => {
    // role: 'Warrior' — иначе у саппорта (catalogHero) включается mage-ветка
    // (int×1.8 + str×1.1) и дельта атаки другая.
    const hero = makeOwnedHero({ role: 'Warrior' });
    const catalogCp = HEROES_CATALOG.find((c) => c.templateId === hero.templateId)?.combatProfile;
    wrap(
      <HeroDetailPage
        hero={hero}
        gearStats={{ str: 5, int: 2, sta: 1, agi: 3, acc: 4, hp: 350 }}
      />,
    );
    const stats = screen.getByTestId('hero-stats');
    const values = [...stats.querySelectorAll('.hdp-stat b')].map((el) => el.textContent);
    // Δatk=5*1.8+2*1.1→11, Δint=2, Δdef=1 (стойкость один к одному), Δspd=3, Δhp=350.
    // 2.0.21: защита больше не смесь точности и стойкости — вещь пишет «+N
    // защиты» и ровно N появляется в клетке, иначе игрок читает это как баг.
    // Сила крита дельтой от экипировки не считается: её отдаёт сервер целиком,
    // копии формулы в интерфейсе нет — у каталожного фолбэка это базовые ×1.80.
    expect(values).toEqual([
      // Первой идёт клетка шанса крита (2.0.20) — экипировка её не двигает.
      `${Math.round(catalogCp.crit || 0)}%`,
      String(catalogCp.atk + 11),
      String(catalogCp.int + 2),
      String(catalogCp.def + 1),
      String(catalogCp.spd + 3),
      `${Math.round((catalogCp.critDmg || 1.8) * 100)}%`,
      formatHeroHp(catalogCp.hp + 350),
    ]);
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

  it('стрелки prev/next — у бейджа мощи, вызывают колбэки; без колбэков — заглушки', () => {
    const onPrev = vi.fn();
    const onNext = vi.fn();
    const { unmount } = wrap(<HeroDetailPage hero={makeOwnedHero()} onPrev={onPrev} onNext={onNext} />);
    const powerRow = document.querySelector('.hdp-power-row');
    expect(powerRow.querySelector('[data-testid="hero-prev"]')).toBeTruthy();
    expect(powerRow.querySelector('[data-testid="hero-next"]')).toBeTruthy();
    expect(powerRow.querySelector('[data-testid="hero-power-banner"]')).toBeTruthy();
    fireEvent.click(screen.getByTestId('hero-prev'));
    fireEvent.click(screen.getByTestId('hero-next'));
    expect(onPrev).toHaveBeenCalledTimes(1);
    expect(onNext).toHaveBeenCalledTimes(1);
    unmount();
    wrap(<HeroDetailPage hero={makeOwnedHero()} />);
    expect(screen.queryByTestId('hero-prev')).toBeNull();
    expect(screen.queryByTestId('hero-next')).toBeNull();
    // Бейдж остаётся отцентрован — ghost-заглушки вместо стрелок.
    expect(document.querySelectorAll('.hdp-power-row .hdp-arrow--ghost').length).toBe(2);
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
    // WIP 04.09: карточка кодекса — ArenaHeroCard (div.ba-card без role=
    // "button"); открываем деталь кликом по карточке с именем героя (.cname).
    const nameEl = await screen.findByText(name, { selector: '.cname' });
    fireEvent.click(nameEl.closest('.ba-card'));
    await screen.findByTestId('hero-power-banner');
  }

  it('сброс уровней доступен из карточки героя и уходит на сервер', async () => {
    // Требование владельца: продать можно только чистого героя, поэтому откат
    // должен быть там же, где прокачка, — иначе прокачал и продать нельзя.
    const onHeroReset = vi.fn().mockResolvedValue({});
    renderTab(
      [makeOwnedHero({
        reset: { level: { refund: { gold: 7500, wood: 3700 } } },
      })],
      { onHeroReset },
    );
    await openDetail(new RegExp(heroName, 'i'));
    fireEvent.click(screen.getByTestId('hero-reset-level'));
    fireEvent.click(screen.getByTestId('hero-reset-yes-level'));
    await waitFor(() => expect(onHeroReset).toHaveBeenCalledWith('h1', 'level'));
  });

  it('стрелки prev/next переключают героя по порядку списка', async () => {
    const h1 = makeOwnedHero();
    const h2 = { ...makeOwnedHero(), ...catalogHero2, uid: 'h2', templateId: catalogHero2.templateId };
    renderTab([h1, h2]);
    await openDetail(heroName);
    expect(document.querySelector('.hdp-name').textContent).toContain(heroName);
    fireEvent.click(screen.getByTestId('hero-next'));
    expect(document.querySelector('.hdp-name').textContent).toContain(heroName2);
    fireEvent.click(screen.getByTestId('hero-prev'));
    expect(document.querySelector('.hdp-name').textContent).toContain(heroName);
  });

  it('«Снять всё» последовательно зовёт /api/hero/gear/unequip по надетым слотам', async () => {
    const hero = makeOwnedHero({ gear: { weapon: 'eq_1', helm: null, armor: null, boots: null, ring: 'eq_2' } });
    renderTab([hero]);
    await openDetail(heroName);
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
    await openDetail(heroName);
    expect(screen.queryByTestId('hero-unequip-all')).toBeNull();
  });

  it('кнопки «Удалить» на странице нет', async () => {
    renderTab([makeOwnedHero()], { backpack: { [catalogHero.templateId]: 3 } });
    await openDetail(heroName);
    expect(screen.queryByTestId('hero-destroy')).toBeNull();
  });

  it('статы страницы включают бонус надетой экипировки', async () => {
    // role: 'Warrior' — см. mage-ветку выше: atk с оружия идёт через str×1.8.
    const hero = makeOwnedHero({ role: 'Warrior', gear: { weapon: 'eq_1', helm: null, armor: null, boots: null, ring: null } });
    renderTab([hero], {
      equipmentRolls: { eq_1: { itemUid: 'eq_1', bonus: { atk: 5 }, power: 42 } },
      backpackItems: { 'equip:eq_1': 1 },
    });
    await openDetail(heroName);
    const stats = screen.getByTestId('hero-stats');
    // ATK = combatProfile каталога + 5*1.8 (atk с оружия → str)
    const expected = String(Math.round(catalogHero.combatProfile.atk) + 9);
    expect([...stats.querySelectorAll('.hdp-stat b')][1].textContent).toBe(expected);
  });

  it('ролл v3 (процентные props) меняет статы и мощь страницы', async () => {
    // Регрессия 1.9.1: у роллов v3 bonus пуст (проценты от статов носителя),
    // страница читала roll.bonus → дельта 0 — Chaos Axe надет, а POWER и
    // статы не менялись (скрины владельца).
    const hero = makeOwnedHero({ role: 'Warrior', gear: { weapon: 'eq_1', helm: null, armor: null, boots: null, ring: null } });
    renderTab([hero], {
      equipmentRolls: {
        eq_1: {
          itemUid: 'eq_1', v: 3, bonus: {}, power: 876,
          props: [{ key: 'atk', label: 'Атака', value: 20, isPercent: true, display: '+20%' }],
        },
      },
      backpackItems: { 'equip:eq_1': 1 },
    });
    await openDetail(heroName);
    const baseAtk = Math.round(catalogHero.combatProfile.atk);
    // +20% ATK от базы носителя → str-дельта → ATK-клетка через ×1.8.
    const delta = Math.max(1, Math.round(baseAtk * 0.2));
    const stats = screen.getByTestId('hero-stats');
    expect([...stats.querySelectorAll('.hdp-stat b')][1].textContent)
      .toBe(String(baseAtk + Math.round(delta * 1.8)));
    // Мощь выросла на вклад экипировки (str×2.2 в estimateHeroPower); баннер
    // форматирует значение через fmt (≥1000 → «1.5К»), сравниваем с форматом.
    const banner = screen.getByTestId('hero-power-banner');
    const bare = makeOwnedHero();
    const barePower =
      (bare.stats.str || 0) * 2.2 + (bare.stats.int || 0) * 1.4 + (bare.stats.sta || 0)
      + (bare.stats.agi || 0) * 0.9 + (bare.stats.acc || 0);
    expect(banner.textContent).toContain(fmt(barePower + delta * 2.2));
  });

  it('«Обновление» вызывает onLevelUp(uid), testid сохранён для онбординга', async () => {
    const { onLevelUp } = renderTab([makeOwnedHero()]);
    await openDetail(heroName);
    fireEvent.click(screen.getByTestId('hero-levelup'));
    expect(onLevelUp).toHaveBeenCalledWith('h1');
  });

  it('кнопка «назад» возвращает к списку героев', async () => {
    renderTab([makeOwnedHero()]);
    await openDetail(heroName);
    fireEvent.click(screen.getByTestId('hero-back'));
    expect(screen.queryByTestId('hero-power-banner')).toBeNull();
  });

  it('вкладки рендерят реальные секции: Старс / Скилы / Мастерство', async () => {
    renderTab([makeOwnedHero()]);
    await openDetail(heroName);
    fireEvent.click(screen.getByTestId('hero-nav-stars'));
    expect(document.querySelector('[data-testid="hero-page-stars"] .star-up-wrap, [data-testid="hero-page-stars"] .empty-text')).toBeTruthy();
    fireEvent.click(screen.getByTestId('hero-nav-skills'));
    const skillsPage = document.querySelector('[data-testid="hero-page-skills"] .skills-list');
    expect(skillsPage).toBeTruthy();
    // Способности с именами и описаниями из heroes-config.
    // 2026-09-12: список — компактные строки, всё подробное — в окне навыка.
    const names = [...skillsPage.querySelectorAll('.skill-row__name')].map((el) => el.textContent.trim());
    expect(names.length).toBeGreaterThan(0);
    names.forEach((n) => expect(n.length).toBeGreaterThan(1));
    expect(skillsPage.querySelector('.skill-row__line')?.textContent.trim().length).toBeGreaterThan(3);
    fireEvent.click(skillsPage.querySelector('.skill-row'));
    expect(document.querySelector('.skill-modal__desc p')?.textContent.trim().length).toBeGreaterThan(10);
    fireEvent.click(document.querySelector('.skill-modal__close'));
    expect(document.querySelector('.skill-modal')).toBeNull();
    fireEvent.click(screen.getByTestId('hero-nav-expertise'));
    expect(document.querySelector('[data-testid="hero-page-expertise"] .expertise-wrap')).toBeTruthy();
    fireEvent.click(screen.getByTestId('hero-nav-hero'));
    expect(screen.getByTestId('hero-power-banner')).toBeTruthy();
  });
});
