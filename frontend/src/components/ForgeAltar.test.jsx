// Кузница-алтарь «случайный предмет 1 из 3» + листание разделов (1.9.0).
//
// Проверяем то, что ломает экран для игрока: показ ровно трёх кандидатов
// выбранной пары слот+редкость, цену пула (среднее, а не цену одного предмета),
// блокировку по уровню кузницы, ковку случайного предмета и листание
// разделов кузницы стрелками/свайпом.
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('../utils/api.js', () => ({
  api: vi.fn(() => Promise.resolve({})),
  makeRequestId: () => 'req_test_fixed',
}));

import ForgeAltar from './ForgeAltar';
import ForgeTab from '../tabs/ForgeTab';
import { I18nProvider } from '../i18n';
import { InfoProvider } from '../components/InfoTooltip';
import { ConfirmProvider } from '../components/ConfirmDialog';
import { poolCost } from '../utils/craftPool';

const RECIPES = [
  { id: 'w_c1', slot: 'weapon', rarity: 'common', name: 'Меч 1', cost: { gold: 100 }, image: '/images/equipment/w1.webp' },
  { id: 'w_c2', slot: 'weapon', rarity: 'common', name: 'Меч 2', cost: { gold: 200 }, image: '/images/equipment/w2.webp' },
  { id: 'w_c3', slot: 'weapon', rarity: 'common', name: 'Меч 3', cost: { gold: 301 }, image: '/images/equipment/w3.webp' },
  { id: 'w_l1', slot: 'weapon', rarity: 'legendary', name: 'Лег 1', cost: { gold: 9000 }, image: '/images/equipment/w4.webp' },
  { id: 'a_c1', slot: 'armor', rarity: 'common', name: 'Броня 1', cost: { gold: 500 }, image: '/images/equipment/a1.webp' },
];

const wrap = (node) => render(
  <I18nProvider initialLocale="ru">
    <InfoProvider><ConfirmProvider>{node}</ConfirmProvider></InfoProvider>
  </I18nProvider>,
);

describe('ForgeAltar — алтарь случайного крафта', () => {
  it('показывает три кандидата выбранной группы и среднюю цену пула', () => {
    wrap(<ForgeAltar recipes={RECIPES} resources={{ gold: 10_000_000 }} kuznitsaLevel={1} />);

    expect(screen.getByTitle('Меч 1')).toBeTruthy();
    expect(screen.getByTitle('Меч 2')).toBeTruthy();
    expect(screen.getByTitle('Меч 3')).toBeTruthy();
    // Броня — другая вкладка слота, её кандидатов быть не должно.
    expect(screen.queryByTitle('Броня 1')).toBeNull();

    expect(poolCost(RECIPES.slice(0, 3))).toEqual({ gold: 201 });
    expect(screen.getByText('201')).toBeTruthy();
    expect(screen.getByText(/1 из 3/i)).toBeTruthy();
  });

  it('смена слота меняет пул кандидатов', () => {
    wrap(<ForgeAltar recipes={RECIPES} resources={{ gold: 10_000_000 }} kuznitsaLevel={1} />);
    fireEvent.click(screen.getByRole('tab', { name: /броня/i }));
    expect(screen.getByTitle('Броня 1')).toBeTruthy();
    expect(screen.queryByTitle('Меч 1')).toBeNull();
  });

  it('легендарка закрыта, пока кузница ниже 15 уровня', () => {
    wrap(<ForgeAltar recipes={RECIPES} resources={{ gold: 10_000_000 }} kuznitsaLevel={5} />);
    fireEvent.click(screen.getByText('Легендарное'));
    const cta = screen.getByRole('button', { name: /Кузница 15 ур/ });
    expect(cta.disabled).toBe(true);
  });

  it('без материалов кнопка ковки не нажимается', () => {
    // 2.0.23: мягких ресурсов в ковке нет — не хватить может материалов
    // (или рубинов, см. ниже). Кнопка обязана называть, чего именно.
    const onCraftRandom = vi.fn();
    const matRecipes = RECIPES.map((r) => ({ ...r, cost: {}, materials: { boss_heart: 8 } }));
    wrap(<ForgeAltar
      recipes={matRecipes}
      resources={{ gold: 10_000_000 }}
      materials={{ boss_heart: 1 }}
      bloodRubies={9999}
      kuznitsaLevel={1}
      onCraftRandom={onCraftRandom}
    />);
    const cta = screen.getByRole('button', { name: /Не хватает материалов/i });
    expect(cta.disabled).toBe(true);
    fireEvent.click(cta);
    expect(onCraftRandom).not.toHaveBeenCalled();
  });

  /**
   * Кровавые рубины (2.0.23): нужны каждому рецепту и лежат ОТДЕЛЬНЫМ полем
   * профиля, а не в resources. Экран обязан и показать цену, и закрыть кнопку —
   * иначе игрок жмёт «Скрафтить», а сервер отвечает отказом.
   */
  const RUBY_RECIPES = RECIPES.map((r) => ({ ...r, cost: {}, bloodRubies: 30 }));

  it('показывает цену в рубинах остатком к нужному', () => {
    wrap(<ForgeAltar recipes={RUBY_RECIPES} resources={{}} bloodRubies={12} kuznitsaLevel={1} />);
    expect(screen.getByText('12/30')).toBeTruthy();
  });

  it('без рубинов кнопка ковки не нажимается, даже когда ресурсов вдоволь', () => {
    const onCraftRandom = vi.fn();
    wrap(<ForgeAltar
      recipes={RUBY_RECIPES}
      resources={{ gold: 10_000_000 }}
      bloodRubies={0}
      kuznitsaLevel={1}
      onCraftRandom={onCraftRandom}
    />);
    const cta = screen.getByRole('button', { name: /Не хватает рубинов/i });
    expect(cta.disabled).toBe(true);
    fireEvent.click(cta);
    expect(onCraftRandom).not.toHaveBeenCalled();
  });

  it('рубинов хватает — ковка открыта', () => {
    wrap(<ForgeAltar recipes={RUBY_RECIPES} resources={{}} bloodRubies={30} kuznitsaLevel={1} />);
    expect(screen.getByRole('button', { name: /^Скрафтить$/i }).disabled).toBe(false);
  });

  it('ковка зовёт сервер со слотом и редкостью и показывает выпавший предмет', async () => {
    const item = { id: 'w_c2', name: 'Меч 2', rarity: 'common' };
    const onCraftRandom = vi.fn(() => Promise.resolve({ item, pickedId: 'w_c2' }));
    const onReveal = vi.fn();
    wrap(<ForgeAltar recipes={RECIPES} resources={{ gold: 10_000_000 }} kuznitsaLevel={1} onCraftRandom={onCraftRandom} onReveal={onReveal} />);

    // 2.0.22: кнопка открывает окно выбора камня, ковка начинается уже оттуда.
    fireEvent.click(screen.getByRole('button', { name: /^Скрафтить$/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Без камня/i }));
    await waitFor(() => expect(onCraftRandom).toHaveBeenCalledWith('weapon', 'common', false, 'req_test_fixed'));
    await waitFor(() => expect(onReveal).toHaveBeenCalledWith(item), { timeout: 4000 });
  });

  // БАГ 6: провал ковки (ресурсы и камень сгорели, предмета нет) обязан
  // сказать об этом игроку — молчание читалось как «игра съела клик».
  it('провал ковки показывает сообщение и не открывает карточку предмета', async () => {
    const onCraftRandom = vi.fn(() => Promise.resolve({ item: null, failed: true, chance: 0.75, pickedId: 'w_c2' }));
    const onReveal = vi.fn();
    wrap(<ForgeAltar recipes={RECIPES} resources={{ gold: 10_000_000 }} kuznitsaLevel={1} onCraftRandom={onCraftRandom} onReveal={onReveal} />);

    fireEvent.click(screen.getByRole('button', { name: /^Скрафтить$/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Без камня/i }));
    await waitFor(() => expect(screen.getByText(/Ковка не удалась/)).toBeTruthy(), { timeout: 4000 });
    expect(onReveal).not.toHaveBeenCalled();
  });

  it('провал ковки — явная карточка с шансом и списанным, а не тишина', async () => {
    // Жалоба игрока: при неудаче «ничего не пишет» — непонятно, куда делись рубины.
    const onCraftRandom = vi.fn(() => Promise.resolve({
      failed: true, chance: 0.65, pickedId: 'w_c2',
      rubiesPaid: 1763, materialsPaid: { boss_heart: 8 }, usedLuckStone: false,
    }));
    const onReveal = vi.fn();
    wrap(<ForgeAltar recipes={RECIPES} resources={{ gold: 10_000_000 }} kuznitsaLevel={1} onCraftRandom={onCraftRandom} onReveal={onReveal} />);

    fireEvent.click(screen.getByRole('button', { name: /^Скрафтить$/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Без камня/i }));
    expect(await screen.findByText('Ковка не удалась', {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.getByText(/Шанс был 65%/)).toBeTruthy();
    expect(screen.getByText(/−1\.8/)).toBeTruthy(); // рубины (fmt: 1763 → «1.8К»)
    expect(screen.getByText('−8')).toBeTruthy(); // материалы
    expect(onReveal).not.toHaveBeenCalled();
    // Карточка закрывается — игрок возвращается к алтарю.
    fireEvent.click(screen.getByRole('button', { name: /^Понятно$/i }));
    expect(screen.queryByText('Ковка не удалась')).toBeNull();
  });

  // БАГ 6: повтор requestId при вытесненном replay-кэше — сервер отвечает
  // idempotentReplay без предмета. Раньше фронт молчал, и игрок решал, что
  // ресурсы сгорели впустую; теперь — явное сообщение.
  it('idempotentReplay сообщает об уже обработанном запросе, а не молчит', async () => {
    const onCraftRandom = vi.fn(() => Promise.resolve({ item: null, idempotentReplay: true }));
    const onReveal = vi.fn();
    wrap(<ForgeAltar recipes={RECIPES} resources={{ gold: 10_000_000 }} kuznitsaLevel={1} onCraftRandom={onCraftRandom} onReveal={onReveal} />);

    fireEvent.click(screen.getByRole('button', { name: /^Скрафтить$/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Без камня/i }));
    await waitFor(() => expect(screen.getByText(/уже обработан/i)).toBeTruthy(), { timeout: 4000 });
    expect(onReveal).not.toHaveBeenCalled();
  });


  it('недельная гарантия легендарной: бейдж 100% при доступной бесплатной ковке', async () => {
    // «Мастерская легенд» (02.09): первая легендарная ковка недели — 100%.
    // Сервер отдаёт weeklyLegendaryFree; алтарь обязан показать гарантию,
    // иначе игрок про неё не узнает.
    wrap(<ForgeAltar
      recipes={RECIPES} resources={{ gold: 10_000_000 }} bloodRubies={100_000}
      kuznitsaLevel={15} weeklyLegendaryFree
    />);
    // Легендарный ярус с кузницы 15 — кнопка редкости без замка.
    fireEvent.click(screen.getByRole('button', { name: /^Легендарное$/i }));
    expect(await screen.findByText(/Первая легендарная ковка недели/)).toBeTruthy();
    // В окне выбора камня шанс — 100%, и камень не предлагается тратить зря.
    fireEvent.click(screen.getByRole('button', { name: /^Скрафтить$/i }));
    expect((await screen.findAllByText('100%')).length).toBeGreaterThan(0);
  });

  // 1.9.71: ограничение «предмет уже есть» снято — наличие предмета больше не
  // сужает пул и не меняет цену.
  it('уже скованный предмет остаётся в пуле, цена не меняется', () => {
    wrap(<ForgeAltar recipes={RECIPES} resources={{ gold: 10_000_000 }} kuznitsaLevel={1} ownedIds={['w_c1']} />);
    expect(screen.getByText(/1 из 3/i)).toBeTruthy();
    // среднее по всем трём: 100, 200, 301 → 201 (вверх)
    expect(screen.getByText('201')).toBeTruthy();
  });

  it('когда скованы все три — ковать по-прежнему можно', () => {
    wrap(<ForgeAltar recipes={RECIPES} resources={{ gold: 10_000_000 }} kuznitsaLevel={1} ownedIds={['w_c1', 'w_c2', 'w_c3']} />);
    expect(screen.getByRole('button', { name: /^Скрафтить$/i }).disabled).toBe(false);
  });
});

describe('ForgeTab — листание разделов кузницы', () => {
  const tab = () => wrap(
    <ForgeTab
      resources={{ gold: 100 }}
      recipes={RECIPES}
      materials={{}}
      kuznitsaLevel={1}
      userId="u1"
      lordLevel={1}
      onMaterialCraft={vi.fn()}
      onUserUpdate={vi.fn()}
    />,
  );

  it('каталога снаряжения в кузнице больше нет (решение владельца)', () => {
    // Раздел «Снаряжение» — это алтарь случайного крафта. Список рецептов с
    // фильтрами дублировал его и был лишним: игрок кузнечит «1 из 3», а не
    // выбирает предмет из витрины.
    const { container } = tab();
    expect(screen.queryByText(/Показать каталог|Скрыть каталог/i)).toBeNull();
    expect(container.querySelector('.forge-catalog-toggle')).toBeNull();
    expect(container.querySelector('.forge-list')).toBeNull();
    expect(container.querySelector('.forge-filter')).toBeNull();
  });

  it('шапка показывает кузницу и текущий раздел', () => {
    tab();
    expect(screen.getAllByText('Кузница').length).toBeGreaterThan(0);
    expect(screen.getByText('Снаряжение')).toBeTruthy();
  });

  // 1.9.38: между «Снаряжением» и «Материалами» встала «Ковка».
  it('стрелка вправо листает разделы по кругу', () => {
    tab();
    const next = screen.getByRole('button', { name: 'Следующий раздел' });
    fireEvent.click(next);
    expect(screen.getByText('Ковка')).toBeTruthy();
    // 2.0.16: сразу за «Ковкой» идут «Камни» — их собирают ради неё же.
    fireEvent.click(next);
    expect(screen.getByText('Камни')).toBeTruthy();
    // 1.9.71: между «Ковкой» и «Материалами» встала «Перековка».
    fireEvent.click(next);
    expect(screen.getByText('Перековка')).toBeTruthy();
    fireEvent.click(next);
    expect(screen.getByText('Материалы')).toBeTruthy();
    fireEvent.click(next);
    expect(screen.getByText('Амулеты')).toBeTruthy();
    fireEvent.click(next);
    expect(screen.getByText('Снаряжение')).toBeTruthy();
  });

  it('свайп влево листает вперёд, вертикальная прокрутка раздел не меняет', () => {
    const { container } = tab();
    const swipe = container.querySelector('.forge-swipe');

    fireEvent.touchStart(swipe, { touches: [{ clientX: 240, clientY: 300 }] });
    fireEvent.touchEnd(swipe, { changedTouches: [{ clientX: 120, clientY: 310 }] });
    expect(screen.getByText('Ковка')).toBeTruthy();

    // вертикальный жест — раздел остаётся прежним
    fireEvent.touchStart(swipe, { touches: [{ clientX: 240, clientY: 300 }] });
    fireEvent.touchEnd(swipe, { changedTouches: [{ clientX: 210, clientY: 60 }] });
    expect(screen.getByText('Ковка')).toBeTruthy();
  });
});
