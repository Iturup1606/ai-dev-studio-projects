// Карты героев: что именно даст разрушение дубликата (2.0.8).
//
// Жалоба владельца: «fix the destroy(+15) make it more understandable».
// Кнопка гласила «Разрушить (+15🧪)» — непонятно, сколько карт уйдёт и во что
// они превратятся, и вдобавок число было жёстко зашито в строку перевода,
// хотя сервер платит по тиру героя (15/20/25/30/40). Здесь стережём главное:
// экран берёт число из общего конфига и не считает его сам.
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

import BackpackModal from './BackpackModal';
import { InfoProvider } from './InfoTooltip';
import { I18nProvider } from '../i18n';
import { HEROES_CATALOG } from '../data/heroesCatalog';

const wrap = (ui) => render(<I18nProvider><InfoProvider>{ui}</InfoProvider></I18nProvider>);

/** Первый герой, дубликаты которого разрешено разрушать. */
const commonHero = HEROES_CATALOG.find((h) => h.rarity === 'common' && h.dustPerCard > 0);
/** Эпик+ разрушать нельзя — только слияние. */
const epicHero = HEROES_CATALOG.find((h) => ['epic', 'legendary', 'mythic'].includes(h.rarity));

describe('модалка карт героев', () => {
  it('показывает, сколько пыли даст разрушение одной карты', () => {
    wrap(<BackpackModal backpack={{ [commonHero.templateId]: 3 }} onClose={() => {}} onDestroy={() => {}} />);

    // Число — из каталога (общий shared/heroes-config.json), а не из строки перевода.
    expect(screen.getByText(new RegExp(`\\+${commonHero.dustPerCard}`))).toBeTruthy();
    // Кнопка больше не обещает конкретное число: она называет действие.
    const btn = screen.getByRole('button', { name: /Разрушить карту|Destroy 1 card|分解 1 张/ });
    expect(btn.textContent).not.toMatch(/\+15/);
  });

  it('число берётся из данных героя, а не одно на всех', () => {
    // Ищем героя с другой ставкой пыли — если такой есть, подпись обязана
    // отличаться. Так ловится возврат жёсткой строки «+15».
    // 2026-09-13: разбирать можно карты любой редкости — ищем по всему каталогу.
    const other = HEROES_CATALOG.find((h) => h.dustPerCard > 0 && h.dustPerCard !== commonHero.dustPerCard);
    if (!other) return; // весь каталог на одной ставке — проверять нечего

    const { unmount } = wrap(<BackpackModal backpack={{ [other.templateId]: 1 }} onClose={() => {}} onDestroy={() => {}} />);
    expect(screen.getByText(new RegExp(`\\+${other.dustPerCard}`))).toBeTruthy();
    expect(screen.queryByText(new RegExp(`\\+${commonHero.dustPerCard}\\D`))).toBeNull();
    unmount();
  });

  // 2026-09-13 (решение владельца): звезда любой редкости стоит только пыль —
  // значит и карты эпика/легенды/мифика разбираются в пыль по своей ставке.
  it('карты эпика+ тоже разбираются в пыль по своей ставке', () => {
    const onDestroy = vi.fn();
    wrap(<BackpackModal backpack={{ [epicHero.templateId]: 5 }} onClose={() => {}} onDestroy={onDestroy} />);

    if (epicHero.dustPerCard > 0) {
      expect(screen.getByText(new RegExp(`\\+${epicHero.dustPerCard}`))).toBeTruthy();
    }
    fireEvent.click(screen.getByRole('button', { name: /Разрушить карту|Destroy 1 card|分解 1 张/ }));
    expect(onDestroy).toHaveBeenCalledWith(epicHero.templateId, 1);
  });

  it('разрушение уходит по одной карте за нажатие', () => {
    const onDestroy = vi.fn();
    wrap(<BackpackModal backpack={{ [commonHero.templateId]: 7 }} onClose={() => {}} onDestroy={onDestroy} />);

    fireEvent.click(screen.getByRole('button', { name: /Разрушить карту|Destroy 1 card|分解 1 张/ }));
    expect(onDestroy).toHaveBeenCalledWith(commonHero.templateId, 1);
  });
});
