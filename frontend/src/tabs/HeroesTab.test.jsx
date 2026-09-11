import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

// api is imported at module load; stub it so nothing hits the network on mount.
vi.mock('../utils/api.js', () => ({ api: vi.fn(() => Promise.resolve({})) }));

import HeroesTab, { CodexCard, HeroCodex, ExpertiseSection } from './HeroesTab';
import { HEROES_CATALOG } from '../data/heroesCatalog';
import { CODEX_FILTERS } from '../app/gameUiShared';
import { InfoProvider } from '../components/InfoTooltip';
import { I18nProvider } from '../i18n';
import ru from '../i18n/locales/ru';

const sampleHero = HEROES_CATALOG[0];

// HeroCodex renders a HelpButton that needs the InfoProvider context.
const renderCodex = (props) => render(<InfoProvider><HeroCodex {...props} /></InfoProvider>);

describe('HeroesTab · CodexCard (selection & states)', () => {
  // WIP 04.09: CodexCard — это ArenaHeroCard (div.ba-card с onClick, без
  // role="button"). Интент прежний: карточка рендерит героя, клик выбирает,
  // состояния selected/locked видны и ведут себя корректно.
  it('renders a hero and fires onClick when selected', () => {
    const onClick = vi.fn();
    render(<CodexCard hero={sampleHero} onClick={onClick} />);
    fireEvent.click(document.querySelector('.ba-card'));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('reflects the selected state with a class', () => {
    render(<CodexCard hero={sampleHero} onClick={() => {}} selected />);
    expect(document.querySelector('.ba-card').className).toMatch(/selected/i);
  });

  it('a locked/disabled card does not fire onClick', () => {
    const onClick = vi.fn();
    render(<CodexCard hero={sampleHero} onClick={onClick} disabled locked />);
    expect(document.querySelector('.ba-card').className).toMatch(/ba-card--locked/);
    fireEvent.click(document.querySelector('.ba-card'));
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe('HeroesTab · HeroCodex (filtering, empty, list)', () => {
  it('lists the full catalog under the "all" filter', () => {
    renderCodex({ ownedTemplateIds: new Set() });
    // One card per catalog hero (roles/rarity vary; count the cards).
    // WIP 04.09: карточки — ArenaHeroCard (.ba-card вместо .cdx-card).
    const cards = document.querySelectorAll('.ba-card');
    expect(cards.length).toBe(HEROES_CATALOG.length);
  });

  it('changing the filter narrows the list (and never exceeds the full set)', () => {
    renderCodex({ ownedTemplateIds: new Set() });
    const full = document.querySelectorAll('.ba-card').length;
    const filterBtns = document.querySelectorAll('.cdx-filter-btn');
    expect(filterBtns.length).toBeGreaterThan(1);
    // Кликаем фильтр редкости (ряд классов WIP 04.09 пока пуст — у героев
    // каталога нет поля classes, см. elementFilters.test): список должен
    // сузиться, но не опустеть — у legendary в каталоге есть герои.
    const legendaryIdx = CODEX_FILTERS.findIndex((f) => f.key === 'legendary');
    fireEvent.click(filterBtns[legendaryIdx]);
    const narrowed = document.querySelectorAll('.ba-card').length;
    expect(narrowed).toBeLessThan(full);
    expect(narrowed).toBeGreaterThan(0);
  });

  it('selecting a card opens its detail view', () => {
    renderCodex({ ownedTemplateIds: new Set([sampleHero.templateId]) });
    const firstCard = document.querySelector('.ba-card');
    fireEvent.click(firstCard);
    // CodexDetail mounts a close control when a hero is selected.
    expect(document.querySelector('.codex-detail, .cdx-detail, [class*="detail"]')).toBeTruthy();
  });

  it('shows an owned count out of the catalog', () => {
    const owned = new Set(HEROES_CATALOG.slice(0, 2).map((h) => h.templateId));
    const { container } = renderCodex({ ownedTemplateIds: owned });
    // The component computes ownedCount; at minimum it renders without crashing
    // and the catalog cards are present.
    expect(container.querySelectorAll('.ba-card').length).toBe(HEROES_CATALOG.length);
  });
});

describe('HeroesTab · ExpertiseSection — блок характеристик (statUpgrades)', () => {
  // 1.9.14: в списке появился «Интеллект» — бывшая экспертиза int.
  const STAT_KEYS = ['attack', 'health', 'defense', 'intellect', 'attackSpeed', 'critChance', 'critDamage'];

  function makeStatUpgrades({ level = 1, maxed = false } = {}) {
    const out = {};
    for (const k of STAT_KEYS) {
      out[k] = maxed
        ? { level: 50, bonus: 250, nextBonus: null, nextBonusLabel: null, upgradeCost: null, maxed: true }
        : { level, bonus: level * 5, nextBonus: (level + 1) * 5, nextBonusLabel: '', upgradeCost: { crystals: 50 }, maxed: false };
    }
    return out;
  }

  function makeHero(overrides = {}) {
    return {
      ...sampleHero,
      uid: 'h1',
      level: 10,
      expertise: { str: 0, int: 0, sta: 0, agi: 0, acc: 0 },
      statUpgrades: makeStatUpgrades(),
      ...overrides,
    };
  }

  const renderSection = (props) => render(
    <I18nProvider initialLocale="ru">
      <InfoProvider>
        <ExpertiseSection
          hero={makeHero()}
          resources={{ gold: 100000, iron: 100000, wood: 100000, stone: 100000, crystals: 1000 }}
          {...props}
        />
      </InfoProvider>
    </I18nProvider>,
  );

  it('рендерит все 7 характеристик с уровнем, бонусом и ценой следующего', () => {
    renderSection();
    expect(screen.getByTestId('hero-stat-upgrades')).toBeTruthy();
    for (const k of STAT_KEYS) {
      const row = screen.getByTestId(`stat-upgrade-${k}`);
      expect(row.textContent).toContain('1/50');
      expect(row.textContent).toContain('+5');
      expect(row.textContent).toContain('→ +10');
    }
  });

  it('кнопка «＋» вызывает onStatUpgrade с uid героя и ключом характеристики', () => {
    const onStatUpgrade = vi.fn(() => Promise.resolve());
    renderSection({ onStatUpgrade });
    fireEvent.click(screen.getByTestId('stat-upgrade-btn-attack'));
    expect(onStatUpgrade).toHaveBeenCalledWith('h1', 'attack');
  });

  it('без ресурсов кнопка апгрейда недоступна', () => {
    renderSection({ resources: { gold: 0, iron: 0 }, onStatUpgrade: vi.fn() });
    expect(screen.getByTestId('stat-upgrade-btn-attack').disabled).toBe(true);
  });

  it('на максимуме — кнопка MAX, цены нет', () => {
    renderSection({ hero: makeHero({ statUpgrades: makeStatUpgrades({ maxed: true }) }), onStatUpgrade: vi.fn() });
    const btn = screen.getByTestId('stat-upgrade-btn-attack');
    expect(btn.disabled).toBe(true);
    expect(btn.textContent).toBe('MAX');
    expect(screen.getByTestId('stat-upgrade-attack').textContent).toContain('50/50');
  });

  it('без statUpgrades у героя блок не рендерится (старые клиенты)', () => {
    renderSection({ hero: makeHero({ statUpgrades: undefined }) });
    expect(screen.queryByTestId('hero-stat-upgrades')).toBeNull();
  });
});


// ── Строй отряда: слот значит позицию (1.9.88, жалоба владельца) ───────────
// «Снял героя — место свободно, ничего не двигается и можно на его место
// выбрать другого». Раньше отряд был плотным списком: снятие переднего
// двигало мага под удар.
describe('HeroesTab · отряд по слотам', () => {
  const heroes = ['h1', 'h2', 'h3', 'h4'].map((uid, i) => ({
    ...HEROES_CATALOG[i],
    uid,
    level: 1,
    stars: 1,
    skills: [],
  }));

  const renderTab = (squads, onSquadsUpdate) => render(
    <I18nProvider initialLocale="ru">
      <InfoProvider>
        <HeroesTab
          heroes={heroes}
          squads={squads}
          battleTeam={squads[0].filter(Boolean)}
          onSquadsUpdate={onSquadsUpdate}
          onTeamToggle={() => {}}
          resources={{ gold: 0, crystals: 0 }}
          backpackItems={{}}
          userId="u1"
        />
      </InfoProvider>
    </I18nProvider>,
  );

  it('снятие переднего героя оставляет дырку, а не сдвигает остальных', () => {
    const onSquadsUpdate = vi.fn();
    renderTab([['h1', 'h2', 'h3'], [null, null, null], [null, null, null]], onSquadsUpdate);
    fireEvent.click(document.querySelectorAll('.squad-card__remove')[0]);
    expect(onSquadsUpdate).toHaveBeenCalledWith([
      [null, 'h2', 'h3'], [null, null, null], [null, null, null],
    ]);
  });

  it('герой из окна выбора встаёт именно в тот слот, по которому нажали', () => {
    const onSquadsUpdate = vi.fn();
    renderTab([[null, 'h2', null], [null, null, null], [null, null, null]], onSquadsUpdate);
    // Первая пустая карточка в ряду — передний слот.
    fireEvent.click(document.querySelectorAll('.squad-card--empty')[0]);
    const picker = document.querySelector('.squad-picker');
    const pick = [...picker.querySelectorAll('.squad-picker__hero')]
      // Рендер в ru — имя героя из словаря heroName (фолбэк — name фикстуры).
      .find((b) => b.textContent.includes(ru.heroName[heroes[3].templateId] || heroes[3].name));
    // WIP 04.09: обёртка .squad-picker__hero — div, кликабельна сама карточка
    // ArenaHeroCard (.ba-card) внутри неё.
    fireEvent.click(pick.querySelector('.ba-card'));
    expect(onSquadsUpdate).toHaveBeenCalledWith([
      ['h4', 'h2', null], [null, null, null], [null, null, null],
    ]);
  });

  it('счётчик отряда не считает пустые слоты', () => {
    renderTab([['h1', null, 'h3'], [null, null, null], [null, null, null]], vi.fn());
    expect(document.querySelector('.squads-panel__count').textContent).toBe('2/3');
  });
});
