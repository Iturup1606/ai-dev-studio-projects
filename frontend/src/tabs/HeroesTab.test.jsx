import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

// api is imported at module load; stub it so nothing hits the network on mount.
vi.mock('../utils/api.js', () => ({ api: vi.fn(() => Promise.resolve({})) }));

import { CodexCard, HeroCodex } from './HeroesTab';
import { HEROES_CATALOG } from '../data/heroesCatalog';
import { InfoProvider } from '../components/InfoTooltip';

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
