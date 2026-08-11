import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { I18nProvider, useI18n } from '../i18n';
import { PvpHistoryPanel } from './BattleTab';

/**
 * История боёв арены.
 *
 * Баг, который тут стережётся: ряд из шести карт фиксированной ширины (46px)
 * занимал 390px при ~355px доступных. Правая сторона с justify-content:
 * flex-end уезжала влево, карты наезжали друг на друга, а исход в центре
 * прятался под ними. Ширины теперь резиновые — проверяем разметку и то, ради
 * чего запись открывают: состав обеих сторон.
 */
const hero = (name, power, stars) => ({ name, power, stars, rarity: 'epic', templateId: 'x' });

const LOG = [
  {
    ts: Date.now(), dir: 'attack', name: 'Zver', won: true, ratingDelta: 18,
    myTeam: [hero('Мой боец', 4200, 4)], foeTeam: [hero('Чужой боец', 3900, 5)],
    myPower: 9900, foePower: 10200,
  },
  {
    ts: Date.now() - 1000, dir: 'attack', name: 'Токарь-2', won: false, ratingDelta: -9,
    myTeam: [hero('Второй мой', 2000, 2)], foeTeam: [hero('Второй чужой', 2500, 3)],
  },
  { ts: Date.now(), dir: 'defense', name: 'cutieME', won: false, ratingDelta: -12,
    myTeam: [hero('Защитник', 3000, 3)], foeTeam: [hero('Нападавший', 5000, 5)] },
  // Запись до появления составов — обязана остаться прежней строкой.
  { ts: Date.now(), dir: 'attack', name: 'Токарь', won: true },
];

function Harness({ log }) {
  const { t } = useI18n();
  return <PvpHistoryPanel pvpLog={log} t={t} />;
}
const wrap = (log) => render(
  <I18nProvider initialLocale="ru"><Harness log={log} /></I18nProvider>,
);

describe('История боёв арены', () => {
  it('исход стоит между составами — отдельным блоком, а не поверх карт', () => {
    wrap(LOG);
    const verdict = document.querySelector('.pvp-report__verdict');
    expect(verdict.textContent).toContain('ПОБЕДА');
    const body = document.querySelector('.pvp-report__body');
    // Порядок в ряду: свои → исход → чужие.
    const order = [...body.children].map((el) => el.className.split(' ')[0]);
    expect(order).toEqual(['pvp-report__side', 'pvp-report__verdict', 'pvp-report__side']);
  });

  it('карты не имеют фиксированной ширины — иначе ряд не влезает в телефон', () => {
    wrap(LOG);
    const hero = document.querySelector('.pvp-report__hero');
    // Ширину задаёт CSS (flex + max-width); инлайновой фиксированной быть не должно.
    expect(hero.style.width).toBe('');
  });

  it('нажатие раскрывает состав обеих сторон и суммарную силу', () => {
    wrap(LOG);
    expect(document.querySelector('.pvp-report__details')).toBeNull();
    fireEvent.click(document.querySelectorAll('.pvp-report__open')[0]);
    const details = document.querySelector('.pvp-report__details');
    expect(details).toBeTruthy();
    expect(details.textContent).toContain('Мой боец');
    expect(details.textContent).toContain('Чужой боец');
    expect(details.textContent).toContain('Твой отряд');
    expect(details.textContent).toContain('Отряд соперника');
  });

  it('раскрыта одна запись за раз', () => {
    wrap(LOG);
    const buttons = document.querySelectorAll('.pvp-report__open');
    fireEvent.click(buttons[0]);
    fireEvent.click(buttons[1]);
    expect(document.querySelectorAll('.pvp-report__details').length).toBe(1);
  });

  it('повторное нажатие закрывает', () => {
    wrap(LOG);
    const btn = document.querySelectorAll('.pvp-report__open')[0];
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(document.querySelector('.pvp-report__details')).toBeNull();
  });

  it('запись без составов остаётся прежней строкой и не раскрывается', () => {
    wrap(LOG.filter((e) => e.name === 'Токарь'));
    expect(screen.getByText(/Победа над Токарь/)).toBeTruthy();
    fireEvent.click(document.querySelector('.pvp-report__open'));
    expect(document.querySelector('.pvp-report__details')).toBeNull();
  });

  it('во вкладке обороны своей стороной остаётся МОЙ отряд', () => {
    wrap(LOG);
    fireEvent.click(screen.getByText('Атаковали меня'));
    fireEvent.click(document.querySelector('.pvp-report__open'));
    const details = document.querySelector('.pvp-report__details');
    expect(details.textContent).toContain('Защитник');
    expect(details.textContent).toContain('Нападавший');
  });
});
