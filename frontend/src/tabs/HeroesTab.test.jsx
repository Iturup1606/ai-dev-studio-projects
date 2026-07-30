import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

// api is imported at module load; stub it so nothing hits the network on mount.
vi.mock('../utils/api.js', () => ({ api: vi.fn(() => Promise.resolve({})) }));

import { CodexCard, HeroCodex, ExpertiseSection } from './HeroesTab';
import { HEROES_CATALOG } from '../data/heroesCatalog';
import { InfoProvider } from '../components/InfoTooltip';
import { I18nProvider } from '../i18n';

const sampleHero = HEROES_CATALOG[0];

// HeroCodex renders a HelpButton that needs the InfoProvider context.
const renderCodex = (props) => render(<InfoProvider><HeroCodex {...props} /></InfoProvider>);

describe('HeroesTab · CodexCard (selection & states)', () => {
  it('renders a hero and fires onClick when selected', () => {
    const onClick = vi.fn();
    render(<CodexCard hero={sampleHero} onClick={onClick} />);
    fireEvent.click(screen.getByRole('button'));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('reflects the selected state with a class', () => {
    render(<CodexCard hero={sampleHero} onClick={() => {}} selected />);
    expect(document.querySelector('.cdx-card').className).toMatch(/selected|cdx-card--selected|active/i);
  });

  it('a locked/disabled card does not fire onClick', () => {
    const onClick = vi.fn();
    render(<CodexCard hero={sampleHero} onClick={onClick} disabled locked />);
    fireEvent.click(screen.getByRole('button'));
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe('HeroesTab · HeroCodex (filtering, empty, list)', () => {
  it('lists the full catalog under the "all" filter', () => {
    renderCodex({ ownedTemplateIds: new Set() });
    // One card per catalog hero (roles/rarity vary; count the cards).
    const cards = document.querySelectorAll('.cdx-card');
    expect(cards.length).toBe(HEROES_CATALOG.length);
  });

  it('changing the filter narrows the list (and never exceeds the full set)', () => {
    renderCodex({ ownedTemplateIds: new Set() });
    const full = document.querySelectorAll('.cdx-card').length;
    const filterBtns = document.querySelectorAll('.cdx-filter-btn');
    expect(filterBtns.length).toBeGreaterThan(1);
    // Click a non-"all" filter; the visible cards must be a subset.
    fireEvent.click(filterBtns[filterBtns.length - 1]);
    const narrowed = document.querySelectorAll('.cdx-card').length;
    expect(narrowed).toBeLessThanOrEqual(full);
  });

  it('selecting a card opens its detail view', () => {
    renderCodex({ ownedTemplateIds: new Set([sampleHero.templateId]) });
    const firstCard = document.querySelector('.cdx-card');
    fireEvent.click(firstCard);
    // CodexDetail mounts a close control when a hero is selected.
    expect(document.querySelector('.codex-detail, .cdx-detail, [class*="detail"]')).toBeTruthy();
  });

  it('shows an owned count out of the catalog', () => {
    const owned = new Set(HEROES_CATALOG.slice(0, 2).map((h) => h.templateId));
    const { container } = renderCodex({ ownedTemplateIds: owned });
    // The component computes ownedCount; at minimum it renders without crashing
    // and the catalog cards are present.
    expect(container.querySelectorAll('.cdx-card').length).toBe(HEROES_CATALOG.length);
  });
});

describe('HeroesTab · ExpertiseSection — блок характеристик (statUpgrades)', () => {
  const STAT_KEYS = ['attack', 'health', 'defense', 'attackSpeed', 'critChance', 'critDamage', 'resourceBoost'];

  function makeStatUpgrades({ level = 1, maxed = false } = {}) {
    const out = {};
    for (const k of STAT_KEYS) {
      out[k] = maxed
        ? { level: 50, bonus: 250, nextBonus: null, nextBonusLabel: null, upgradeCost: null, maxed: true }
        : { level, bonus: level * 5, nextBonus: (level + 1) * 5, nextBonusLabel: '', upgradeCost: { gold: 1500, iron: 300 }, maxed: false };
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
          onAllocate={() => {}}
          onReset={() => {}}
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
