// Экраны боя должны просто ОТКРЫВАТЬСЯ (1.9.44).
//
// РЕАЛЬНАЯ АВАРИЯ, из-за которой тест появился. Игрок: «Section temporarily
// unavailable, когда захожу в башню». Причина: в разметке TowerTab остались
// territorySquads и freeSquads — их добавили в подсказку «отряд на шахте», но
// в пропсы самой TowerTab не пробросили. Для отдельного компонента это просто
// НЕОБЪЯВЛЕННЫЕ переменные, то есть ReferenceError при первом же показе.
//
// Почему это не поймали: сборка проходит (ошибка возникает только при
// отрисовке), тест undefinedComponents смотрит лишь <Компоненты>, а не
// переменные, и поломка уехала на прод.
//
// Проверка дешёвая и ловит весь класс: каждый экран боя рендерится, и любое
// обращение к необъявленной переменной валит тест.
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';

vi.mock('../utils/api.js', () => ({ api: vi.fn(() => Promise.resolve({})) }));

import { TowerTab, BattleTeamPanel, BattleModeSwitcher, WorldMapTab } from './BattleTab';
import { InfoProvider } from '../components/InfoTooltip';
import { I18nProvider } from '../i18n';

const HERO = {
  uid: 'h1', templateId: 'bloodline_militia_spearman', name: 'Test Hero',
  level: 5, stars: 2, maxStars: 5, elementKey: 'fire',
  stats: { str: 10, int: 10, sta: 10, agi: 10, acc: 10 }, maxHp: 1000,
};

const wrap = (ui) => render(<I18nProvider><InfoProvider>{ui}</InfoProvider></I18nProvider>);

describe('экраны боя открываются без падения', () => {
  it('башня рендерится, когда про отряд на шахте ничего не передали', () => {
    expect(() => wrap(
      <TowerTab heroes={[HERO]} userId="u1" towerFloor={3} battleTeam={[HERO.uid]} energy={5} />,
    )).not.toThrow();
  });

  it('ОТКРЫТИЕ ЭТАЖА не роняет башню', () => {
    // Именно здесь падал игрок: разметка этажа появляется только после клика,
    // и до неё не доходил ни один прежний тест. Пропсы про шахту НЕ передаём —
    // ровно как это делал BattleTab до починки.
    const { container } = wrap(
      // lordLevel обязателен: ниже 2 башня закрыта и список этажей не рисуется.
      <TowerTab heroes={[HERO]} userId="u1" towerFloor={3} battleTeam={[HERO.uid]} energy={5} lordLevel={20} />,
    );
    // Пройденные этажи заблокированы — берём следующий доступный.
    const floor = container.querySelector('.tower-floor-next');
    expect(floor, 'в башне должен быть доступный этаж').toBeTruthy();
    expect(() => fireEvent.click(floor)).not.toThrow();
    // Карточка этажа уходит порталом в body — в container её нет.
    expect(document.querySelector('.monsters-floor-detail'), 'карточка этажа открылась').toBeTruthy();
  });

  it('башня рендерится и с переданным отрядом на шахте', () => {
    expect(() => wrap(
      <TowerTab
        heroes={[HERO]} userId="u1" towerFloor={3} battleTeam={[HERO.uid]} energy={5}
        territorySquads={{ 0: 'iron' }} freeSquads={[1]}
      />,
    )).not.toThrow();
  });

  it('панель отряда рендерится без данных о шахтах', () => {
    expect(() => wrap(<BattleTeamPanel heroes={[HERO]} battleTeam={[HERO.uid]} />)).not.toThrow();
  });

  it('панель отряда показывает причину, когда боевой отряд на шахте', () => {
    const { container } = wrap(
      <BattleTeamPanel heroes={[HERO]} battleTeam={[HERO.uid]} territorySquads={{ 0: 'iron' }} />,
    );
    expect(container.querySelector('.arena-hero-picker__hint--warn')).toBeTruthy();
  });

  it('переключатель режимов рендерится на любом уровне лорда', () => {
    for (const lordLevel of [1, 2, 6, 20]) {
      expect(() => wrap(
        <BattleModeSwitcher battleMode="tower" onChange={() => {}} lordLevel={lordLevel} />,
      )).not.toThrow();
    }
  });

  // Жалоба игрока: «с карты нельзя уйти на арену — сначала надо переключиться
  // в подземелье или башню». Причина: WorldMapTab не пробрасывал lordLevel в
  // переключатель, тот брал значение по умолчанию (1) и держал PvP закрытым
  // независимо от реального уровня.
  it('с карты можно переключиться на арену, когда лорд её открыл', () => {
    const onChange = vi.fn();
    const { container } = wrap(
      <WorldMapTab
        userId="u1"
        mapProgress={{}}
        battleMode="world"
        onBattleModeChange={onChange}
        lordLevel={9}
      />,
    );
    const pvp = [...container.querySelectorAll('.battle-mode-tab')]
      .find((b) => !b.className.includes('locked') && /арен|arena|pvp/i.test(b.textContent));
    expect(pvp, 'кнопка арены на карте не должна быть под замком').toBeTruthy();
    fireEvent.click(pvp);
    expect(onChange).toHaveBeenCalledWith('pvp');
  });

  it('на карте арена остаётся закрытой, пока лорд не дорос', () => {
    const onChange = vi.fn();
    const { container } = wrap(
      <WorldMapTab userId="u1" mapProgress={{}} battleMode="world" onBattleModeChange={onChange} lordLevel={2} />,
    );
    const locked = container.querySelector('.battle-mode-tab--locked');
    expect(locked).toBeTruthy();
    fireEvent.click(locked);
    expect(onChange).not.toHaveBeenCalled();
  });
});
