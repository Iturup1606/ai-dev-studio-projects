import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, act, screen } from '@testing-library/react';

// Telegram внутри боя: системная «Назад» и вибрация.
// SDK подменяем — в jsdom настоящего Telegram нет (initData пустой).
const tg = vi.hoisted(() => ({
  initData: 'query_id=test',
  isVersionAtLeast: () => true,
  BackButton: { show: vi.fn(), hide: vi.fn(), onClick: vi.fn(), offClick: vi.fn() },
  HapticFeedback: { impactOccurred: vi.fn(), notificationOccurred: vi.fn() },
}));
vi.mock('@twa-dev/sdk', () => ({ default: tg }));

// eslint-disable-next-line import/first
import { I18nProvider } from '../i18n';
// eslint-disable-next-line import/first
import ArenaBattleView, { __resetArenaEngineForTests } from './ArenaBattleView';

function mkBattleResult(winner = 'A') {
  return {
    winner,
    teamAResult: [{ templateId: 'ba_dawnguard', combatantId: 'A-a-0', maxHp: 5000, startHp: 5000 }],
    teamBResult: [{ templateId: 'ba_inferno', combatantId: 'B-c-0' }],
    log: [{ actionType: 'attack', kind: 'attack', attackerId: 'A-a-0', targetId: 'B-c-0', damage: 42, round: 1 }],
  };
}
const engineFrame = () => document.querySelector('.arena-engine-host iframe');
const sendToWindow = (data) => act(() => { window.dispatchEvent(new MessageEvent('message', { data })); });

function start(winner) {
  const view = render(
    <I18nProvider initialLocale="ru">
      <ArenaBattleView battleResult={mkBattleResult(winner)} outcomeContext={{ mode: 'dungeon', floor: 1 }} onDone={() => {}} />
    </I18nProvider>,
  );
  const posts = [];
  engineFrame().contentWindow.postMessage = (msg) => posts.push(msg);
  sendToWindow({ type: 'ba:ready' });
  const replay = posts.find((m) => m.type === 'ba:replay');
  sendToWindow({ type: 'ba:battleStarted', replay: true, nonce: replay.nonce });
  return { view, posts, replay };
}

describe('ArenaBattleView — Telegram внутри боя', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    __resetArenaEngineForTests();
    vi.clearAllMocks();
  });
  afterEach(() => {
    __resetArenaEngineForTests();
    vi.useRealTimers();
  });

  it('«Назад» в бою не закрывает игру, а ведёт к итогу; при выходе кнопка убирается', () => {
    const { view, posts } = start();
    expect(tg.BackButton.show).toHaveBeenCalled();
    const handler = tg.BackButton.onClick.mock.calls[0][0];
    act(() => { handler(); });   // первого кадра ещё нет — сразу итог
    expect(screen.getByText('🏆 Победа!')).toBeTruthy();
    expect(posts.find((m) => m.type === 'ba:abort')).toBeTruthy();
    view.unmount();
    expect(tg.BackButton.offClick).toHaveBeenCalledWith(handler);
    expect(tg.BackButton.hide).toHaveBeenCalled();
  });

  it('вибрация: удар от движка — impact, свой конец боя — success/error', () => {
    const { replay } = start('B');
    sendToWindow({ type: 'ba:battleFirstFrame', nonce: replay.nonce });
    sendToWindow({ type: 'ba:haptic', style: 'medium', nonce: replay.nonce });
    sendToWindow({ type: 'ba:haptic', style: 'чужое', nonce: replay.nonce });
    sendToWindow({ type: 'ba:haptic', style: 'heavy', nonce: 'прошлый-бой' });
    expect(tg.HapticFeedback.impactOccurred.mock.calls).toEqual([['medium']]);
    sendToWindow({ type: 'ba:battleEnded', winner: 'right', nonce: replay.nonce });
    expect(tg.HapticFeedback.notificationOccurred).toHaveBeenCalledWith('error');
  });
});
