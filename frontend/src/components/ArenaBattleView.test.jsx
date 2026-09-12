import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, act, screen, fireEvent } from '@testing-library/react';
import { I18nProvider } from '../i18n';
import ArenaBattleView, { __resetArenaEngineForTests, isArenaEngineReady } from './ArenaBattleView';

// Рукопожатие готовности движка: реплей не уходит в iframe до ba:ready,
// переотправляется до ack ba:battleStarted; watchdog пересоздаёт движок и
// вместо вечного чёрного экрана показывает оверлей с «Повторить».

function mkBattleResult() {
  return {
    winner: 'A',
    teamAResult: [
      { templateId: 'ba_dawnguard', combatantId: 'A-a-0', maxHp: 5000, startHp: 4200, hpLeft: 100 },
      { templateId: 'ba_silverwind', combatantId: 'A-b-1' },
    ],
    teamBResult: [
      { templateId: 'ba_inferno', combatantId: 'B-c-0' },
      { templateId: 'ba_timewarden', combatantId: 'B-d-1' },
    ],
    log: [
      { actionType: 'attack', kind: 'attack', attackerId: 'A-a-0', targetId: 'B-c-0', damage: 42, round: 1 },
    ],
  };
}

const engineFrame = () => document.querySelector('.arena-engine-host iframe');
const sendToWindow = (data) => act(() => {
  window.dispatchEvent(new MessageEvent('message', { data }));
});

function renderView() {
  return render(
    <I18nProvider initialLocale="ru">
      <ArenaBattleView battleResult={mkBattleResult()} outcomeContext={{ mode: 'dungeon', floor: 1 }} onDone={() => {}} />
    </I18nProvider>,
  );
}

describe('ArenaBattleView — рукопожатие движка (чёрный экран)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    __resetArenaEngineForTests();
  });
  afterEach(() => {
    __resetArenaEngineForTests();
    vi.useRealTimers();
  });

  it('реплей не уходит до ba:ready, уходит после, останавливается по ack', () => {
    renderView();
    const frame = engineFrame();
    expect(frame).toBeTruthy();
    const posts = [];
    frame.contentWindow.postMessage = (msg) => posts.push(msg);

    // Движок молчит — реплей не отправляется, флаг готовности не поднят.
    act(() => { vi.advanceTimersByTime(2000); });
    expect(posts.filter((m) => m.type === 'ba:replay')).toHaveLength(0);
    expect(isArenaEngineReady()).toBe(false);

    // Движок поднялся и сигналит готовность → реплей уходит, дальше — ретраи до ack.
    sendToWindow({ type: 'ba:ready' });
    expect(isArenaEngineReady()).toBe(true);
    act(() => { vi.advanceTimersByTime(1200); });
    const replays = posts.filter((m) => m.type === 'ba:replay');
    expect(replays.length).toBeGreaterThanOrEqual(2); // старт + переотправка раз в 500мс
    expect(replays[0].teamL).toEqual(['dawnguard', 'silverwind']);
    expect(replays[0].nonce).toBeTruthy();
    // Серверная шкала HP: старт — startHp, а НЕ hpLeft (остаток после боя);
    // бойцы без maxHp (старый сервер) в карту не попадают — движок на фолбэке.
    expect(replays[0].hpById).toEqual({ 'A-a-0': { maxHp: 5000, hp: 4200 } });

    // ack со своим nonce → переотправки прекращаются.
    const nonce = replays[0].nonce;
    const before = posts.length;
    sendToWindow({ type: 'ba:battleStarted', replay: true, nonce });
    act(() => { vi.advanceTimersByTime(2000); });
    expect(posts.length).toBe(before);
  });

  it('до первого кадра висит заставка, а не чёрный экран', () => {
    // Жалоба владельца: «при нажатии на бой должно сразу заходить, а не чёрный
    // экран». Ack (ba:battleStarted) движок шлёт СРАЗУ, до прогрузки спрайтов —
    // по нему судить о готовности картинки нельзя. Заставку снимает отдельный
    // сигнал ba:battleFirstFrame, который движок шлёт после первой отрисовки.
    renderView();
    sendToWindow({ type: 'ba:ready' });
    expect(screen.getByText('Загрузка боя…')).toBeTruthy();

    sendToWindow({ type: 'ba:battleStarted', nonce: null });
    expect(screen.queryByText('Загрузка боя…'), 'ack приходит до спрайтов — заставку он снимать не должен').toBeTruthy();

    sendToWindow({ type: 'ba:battleFirstFrame', nonce: null });
    expect(screen.queryByText('Загрузка боя…')).toBeNull();
  });

  it('watchdog: 30с без ack → движок пересоздан, 60с → оверлей с «Повторить»', () => {
    renderView();
    const firstFrame = engineFrame();
    sendToWindow({ type: 'ba:ready' }); // доставка пошла, но ack не приходит

    act(() => { vi.advanceTimersByTime(30000); });
    const secondFrame = engineFrame();
    expect(secondFrame).not.toBe(firstFrame);
    expect(secondFrame.src).toContain('retry=1');

    act(() => { vi.advanceTimersByTime(30000); });
    expect(screen.getByText(/Бой не загрузился/)).toBeTruthy();
    expect(screen.getByText(/Повторить/)).toBeTruthy();
  });

  it('реплей несёт подписи канваса и переводы имён навыков в локали игрока', () => {
    // У движка нет своего i18n: «КОНТРА»/«СЛАБОСТЬ»/причины пропуска и имена
    // навыков монстров по skillNameKey хост передаёт вместе с реплеем.
    const br = mkBattleResult();
    br.log.push({ actionType: 'power', kind: 'power', attackerId: 'B-c-0', targetId: 'A-a-0', damage: 10, round: 1, skillName: 'Rusty Lunge', skillNameKey: 'monster.skill.goblin.1' });
    br.log.push({ actionType: 'power', kind: 'power', attackerId: 'B-c-0', targetId: 'A-a-0', damage: 10, round: 2, skillName: 'X', skillNameKey: 'monster.skill.__нет_такого__.1' });
    render(
      <I18nProvider initialLocale="ru">
        <ArenaBattleView battleResult={br} onDone={() => {}} />
      </I18nProvider>,
    );
    const posts = [];
    engineFrame().contentWindow.postMessage = (msg) => posts.push(msg);
    sendToWindow({ type: 'ba:ready' });
    const rp = posts.find((m) => m.type === 'ba:replay');
    expect(rp.strings.counter).toBe('КОНТРА');
    expect(rp.strings.weak).toBe('СЛАБОСТЬ');
    expect(rp.strings.draw).toBe('НИЧЬЯ');
    // раньше зашиты на канвасе английским мимо перевода
    expect(rp.strings.round).toBe('РАУНД');
    expect(rp.strings.super).toBe('СУПЕР');
    expect(rp.strings.dodge).toBe('УКЛОН');
    expect(rp.strings.block).toBe('БЛОК');
    expect(rp.skillNames).toEqual({ 'monster.skill.goblin.1': 'Ржавый Выпад' }); // ключ без перевода — не шлём
  });

  it('пустой лог: без локальной симуляции движка — сразу итог', () => {
    // Раньше без лога движок разыгрывал СВОЙ бой по составам (с другим исходом)
    // и начислял за него награды арены в localStorage.
    const br = { ...mkBattleResult(), log: [] };
    render(
      <I18nProvider initialLocale="ru">
        <ArenaBattleView battleResult={br} outcomeContext={{ mode: 'dungeon', floor: 1 }} onDone={() => {}} />
      </I18nProvider>,
    );
    expect(document.querySelector('iframe')).toBeNull();
    expect(screen.queryByText('Загрузка боя…')).toBeNull();
    expect(screen.getByText('🏆 Победа!')).toBeTruthy();
    expect(screen.queryByText('Пропустить')).toBeNull();
  });

  it('«Повторить» пересоздаёт движок и прячет оверлей', () => {
    renderView();
    sendToWindow({ type: 'ba:ready' });
    act(() => { vi.advanceTimersByTime(60000); });
    expect(screen.getByText(/Бой не загрузился/)).toBeTruthy();

    const before = engineFrame();
    act(() => { screen.getByText(/Повторить/).click(); });
    expect(screen.queryByText(/Бой не загрузился/)).toBeNull();
    expect(engineFrame()).not.toBe(before);
  });
});

describe('ArenaBattleView — скрытый движок, сеть и чужие сигналы (аудит 2026-09)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    __resetArenaEngineForTests();
  });
  afterEach(() => {
    __resetArenaEngineForTests();
    vi.useRealTimers();
  });

  // Готовность + ack; возвращает перехваченные сообщения и nonce реплея.
  function startBattle() {
    const view = renderView();
    const posts = [];
    engineFrame().contentWindow.postMessage = (msg) => posts.push(msg);
    sendToWindow({ type: 'ba:ready' });
    const nonce = posts.find((m) => m.type === 'ba:replay').nonce;
    sendToWindow({ type: 'ba:battleStarted', replay: true, nonce });
    return { view, posts, nonce };
  }

  it('скрыли бой → движку ba:pause, показали новый → ba:resume', () => {
    // Раньше скрытый движок рисовал 60 кадров в секунду всю сессию под городом.
    const { view, posts } = startBattle();
    view.rerender(
      <I18nProvider initialLocale="ru">
        <ArenaBattleView battleResult={mkBattleResult()} outcomeContext={{ mode: 'dungeon', floor: 1 }} onDone={() => {}} />
      </I18nProvider>,
    );
    const types = posts.map((m) => m.type);
    expect(types.lastIndexOf('ba:pause')).toBeGreaterThan(-1);
    expect(types.lastIndexOf('ba:resume')).toBeGreaterThan(types.lastIndexOf('ba:pause'));
    posts.length = 0;
    view.unmount();
    expect(posts.map((m) => m.type)).toContain('ba:pause');
  });

  it('сеть не дала первый кадр за 15 с → итог боя вместо вечной заставки', () => {
    const { posts, nonce } = startBattle();
    act(() => { vi.advanceTimersByTime(14000); });
    expect(screen.getByText('Загрузка боя…')).toBeTruthy();
    act(() => { vi.advanceTimersByTime(1500); });
    expect(screen.queryByText('Загрузка боя…')).toBeNull();
    expect(screen.getByText('🏆 Победа!')).toBeTruthy();
    expect(posts.find((m) => m.type === 'ba:abort')?.nonce).toBe(nonce);
  });

  it('первый кадр пришёл вовремя — сторож молчит', () => {
    const { nonce } = startBattle();
    sendToWindow({ type: 'ba:battleFirstFrame', nonce });
    act(() => { vi.advanceTimersByTime(20000); });
    expect(screen.queryByText('🏆 Победа!')).toBeNull();
  });

  it('«Пропустить» во время загрузки сразу показывает итог', () => {
    const { posts, nonce } = startBattle();
    act(() => { screen.getByText('Пропустить').click(); });
    expect(screen.getByText('🏆 Победа!')).toBeTruthy();
    expect(posts.find((m) => m.type === 'ba:abort')?.nonce).toBe(nonce);
    expect(posts.find((m) => m.type === 'ba:skip')).toBeUndefined();
  });

  it('лог новее движка: старый движок пересоздаём, реплей шлём только новому', () => {
    // Движок поднят до деплоя сервера (ba:ready без logVersion = 0), а бой
    // пришёл в формате 1 — старый реплей показал бы его неверно.
    const br = { ...mkBattleResult(), logVersion: 1 };
    render(
      <I18nProvider initialLocale="ru">
        <ArenaBattleView battleResult={br} outcomeContext={{ mode: 'dungeon', floor: 1 }} onDone={() => {}} />
      </I18nProvider>,
    );
    const oldFrame = engineFrame();
    const oldPosts = [];
    oldFrame.contentWindow.postMessage = (msg) => oldPosts.push(msg);
    sendToWindow({ type: 'ba:ready' });
    act(() => { vi.advanceTimersByTime(1500); });
    expect(oldPosts.filter((m) => m.type === 'ba:replay')).toHaveLength(0);
    const fresh = engineFrame();
    expect(fresh).not.toBe(oldFrame);
    expect(fresh.src).toContain('retry=1');

    const posts = [];
    fresh.contentWindow.postMessage = (msg) => posts.push(msg);
    sendToWindow({ type: 'ba:ready', logVersion: 1 });
    const rp = posts.find((m) => m.type === 'ba:replay');
    expect(rp && rp.logVersion).toBe(1);
  });

  it('лог новее и после пересоздания — итог без анимации, а не битый реплей', () => {
    const br = { ...mkBattleResult(), logVersion: 2 };
    render(
      <I18nProvider initialLocale="ru">
        <ArenaBattleView battleResult={br} outcomeContext={{ mode: 'dungeon', floor: 1 }} onDone={() => {}} />
      </I18nProvider>,
    );
    sendToWindow({ type: 'ba:ready', logVersion: 1 });
    sendToWindow({ type: 'ba:ready', logVersion: 1 });   // кэш отдал тот же старый движок
    expect(screen.getByText('🏆 Победа!')).toBeTruthy();
  });

  it('тап по сцене спрашивает движок, ответ со статусом — подсказка на языке игрока', () => {
    // Раньше тап до бейджа статуса не доходил: слой приложения лежит над движком.
    const { posts, nonce } = startBattle();
    expect(document.querySelector('.arena-tap-layer')).toBeNull();   // до первого кадра слоя нет
    sendToWindow({ type: 'ba:battleFirstFrame', nonce });
    const layer = document.querySelector('.arena-tap-layer');
    expect(layer).toBeTruthy();
    act(() => { fireEvent.click(layer, { clientX: 120, clientY: 300 }); });
    const tap = posts.find((m) => m.type === 'ba:tap');
    expect(tap).toMatchObject({ x: 120, y: 300 });

    sendToWindow({ type: 'ba:statusTip', nonce, status: 'bleed', n: 2, x: 120, y: 300 });
    expect(screen.getByText('Кровотечение')).toBeTruthy();
    expect(screen.getByText('Осталось ходов: 2')).toBeTruthy();
    act(() => { vi.advanceTimersByTime(3600); });
    expect(screen.queryByText('Кровотечение')).toBeNull();   // сама прячется

    sendToWindow({ type: 'ba:statusTip', nonce, status: 'неизвестный', x: 1, y: 1 });
    expect(document.querySelector('.arena-status-tip')).toBeNull();
  });

  it('чужой ba:battleEnded не показывает итог, свой — показывает', () => {
    const { nonce } = startBattle();
    sendToWindow({ type: 'ba:battleFirstFrame', nonce });
    sendToWindow({ type: 'ba:battleEnded', winner: 'left', nonce: 'прошлый-бой' });
    act(() => { vi.advanceTimersByTime(2000); });
    expect(screen.queryByText('🏆 Победа!')).toBeNull();
    sendToWindow({ type: 'ba:battleEnded', winner: 'left', nonce });
    act(() => { vi.advanceTimersByTime(1300); });
    expect(screen.getByText('🏆 Победа!')).toBeTruthy();
  });
});
