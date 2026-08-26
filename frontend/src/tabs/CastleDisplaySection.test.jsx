import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent, within } from '@testing-library/react';
import { I18nProvider } from '../i18n';
import { CastleDisplaySection } from './CastleTab';

/**
 * Баг витрины Замка (2026-08-26, жалоба AuroKai "Placed 4/3"): основной фикс
 * (2.0.27) — ensureDisplaySlots на сервере + placedCount по видимому на
 * клиенте — уже в проде (см. backend/tests/castle-display-slots.test.js).
 *
 * Этот файл закрывает ОСТАВШИЙСЯ зазор: между свежими чтениями профиля
 * (findUser fresh:true) тёплый serverless-инстанс может недолго отдавать uid,
 * которого уже нет в user.heroes (см. правку в fuseHeroWithSacrifices). Раньше
 * такой слот считался пустым (!assignedHero) и запирался вместе с atLimit —
 * "Убрать" не нажать. Теперь блокировка смотрит на assignedUid, а не на
 * assignedHero: слот с мёртвым uid никогда не запирается.
 */
const wrap = (node) => render(<I18nProvider initialLocale="ru">{node}</I18nProvider>);

const HERO_1 = { uid: 'h1', templateId: 'tpl1', name: 'Живой', level: 10, stars: 1, maxStars: 5, stats: { acc: 100 } };
const HERO_2 = { uid: 'h2', templateId: 'tpl2', name: 'Второй', level: 10, stars: 1, maxStars: 5, stats: { int: 100 } };

describe('CastleDisplaySection · слот с мёртвым uid не блокирует витрину', () => {
  it('слот с мёртвым uid НЕ заблокирован даже при atLimit=true — "Убрать" доступно', () => {
    const onAssign = vi.fn();
    // 2 живых героя в 2 открытых слотах (замок 1 → unlocked=2) — лимит реально
    // достигнут (atLimit=true), плюс третья запись — мёртвый uid в открытом
    // слоте (тот самый переходный зазор между свежими чтениями профиля).
    const displaySlots = { slot_prod: 'h1', slot_int: 'dead1' };
    wrap(
      <CastleDisplaySection
        heroes={[HERO_1]}
        displaySlots={displaySlots}
        onAssign={onAssign}
        castleLevel={1}
        displayInfo={{ unlockedSlots: 2, heroLimit: 2, divisor: 10 }}
      />,
    );

    // slot_int ссылается на несуществующего героя ("dead1") — визуально пуст,
    // но assignedUid всё ещё стоит.
    const slotButtons = [...document.querySelectorAll('.cds-slot')].filter((el) => !el.classList.contains('cds-slot-locked'));
    const deadSlotButton = slotButtons.find((el) => el.querySelector('.cds-slot-plus'));
    expect(deadSlotButton).toBeTruthy();
    expect(deadSlotButton.disabled).toBe(false);

    fireEvent.click(deadSlotButton);
    const sheet = document.querySelector('.sheet');
    expect(sheet).toBeTruthy();
    const removeBtn = within(sheet).getByText(/Убрать|Remove/i);
    expect(removeBtn.closest('button').disabled).toBeFalsy();
    fireEvent.click(removeBtn);
    expect(onAssign).toHaveBeenCalledWith('slot_int', null);
  });

  it('по-настоящему пустой слот при atLimit=true остаётся заблокированным (поведение не сломано)', () => {
    // Замок 4 → открыто 3 слота. 2 живые записи, лимит = 2 (искусственно ниже
    // unlockedSlots, как бывает сразу после отката замка) — третий слот открыт,
    // но пуст и не должен быть кликабелен без снятия кого-то другого.
    const displaySlots = { slot_prod: 'h1', slot_int: 'h2' };
    wrap(
      <CastleDisplaySection
        heroes={[HERO_1, HERO_2]}
        displaySlots={displaySlots}
        onAssign={() => {}}
        castleLevel={4}
        displayInfo={{ unlockedSlots: 3, heroLimit: 2, divisor: 10 }}
      />,
    );
    const slotButtons = [...document.querySelectorAll('.cds-slot')].filter((el) => !el.classList.contains('cds-slot-locked'));
    const emptySlot = slotButtons.find((el) => el.querySelector('.cds-slot-plus') && !el.classList.contains('cds-slot-filled'));
    expect(emptySlot).toBeTruthy();
    expect(emptySlot.disabled).toBe(true);
  });
});
