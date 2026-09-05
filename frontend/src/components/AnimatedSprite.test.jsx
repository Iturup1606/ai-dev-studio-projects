import React from 'react';
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import AnimatedSprite from './AnimatedSprite';

// rAF вручную: колбэки копим в очередь и дёргаем с нужным timestamp — так
// проверяем покадровую логику без реальных таймеров браузера.
let rafQueue = [];
let rafSeq = 0;

// Image-заглушка: присвоение src синхронно дёргает onload (или onerror, если
// взведён failNextImage). Размер 100×100: при сетке 2×2 кадр — 50×50.
let failNextImage = false;
class FakeImage {
  constructor() {
    this.naturalWidth = 100;
    this.naturalHeight = 100;
    this.onload = null;
    this.onerror = null;
  }
  set src(v) {
    this._src = v;
    if (failNextImage) {
      failNextImage = false;
      this.onerror?.();
    } else {
      this.onload?.();
    }
  }
  get src() { return this._src; }
}

const drawCalls = [];
const fakeCtx = {
  clearRect: () => {},
  save: () => {},
  restore: () => {},
  translate: () => {},
  scale: () => {},
  drawImage: (...args) => { drawCalls.push(args); },
};

beforeEach(() => {
  rafQueue = [];
  rafSeq = 0;
  drawCalls.length = 0;
  failNextImage = false;
  vi.stubGlobal('Image', FakeImage);
  vi.stubGlobal('requestAnimationFrame', (cb) => { rafQueue.push(cb); return ++rafSeq; });
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeCtx);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function tick(ts) {
  const q = rafQueue;
  rafQueue = [];
  q.forEach((cb) => cb(ts));
}

describe('AnimatedSprite · one-shot проход', () => {
  it('доигрывает до конца, onDone один раз, без смены кадра canvas не перерисовывается', () => {
    const onDone = vi.fn();
    render(<AnimatedSprite src="/sheet.webp" cols={2} rows={2} frames={4} fps={10} loop={false} onDone={onDone} />);
    // frameDur = 100 мс. Отсчёт от ts=1000: st.start=0 трактуется как «ещё не
    // стартовали» (falsy), поэтому первый тик должен быть с ненулевым ts.
    act(() => tick(1000)); // start=1000, idx 0 → кадр 0
    expect(drawCalls.length).toBe(1);
    act(() => tick(1050)); // idx 0 — тот же кадр: перерисовки НЕТ (раньше рисовал каждый rAF-тик)
    expect(drawCalls.length).toBe(1);
    act(() => tick(1120)); // idx 1 → кадр 1
    expect(drawCalls.length).toBe(2);
    act(() => tick(1230)); // idx 2
    act(() => tick(1350)); // idx 3 (последний)
    expect(drawCalls.length).toBe(4);
    act(() => tick(1450)); // idx 4 >= total → зажимаем на 3 (кадр тот же), onDone
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(drawCalls.length).toBe(4);
    act(() => tick(1600)); // после onDone rAF не перезапускается — ничего не происходит
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(drawCalls.length).toBe(4);
  });

  it('hit-кадр: onHitFrame срабатывает один раз при достижении кадра удара', () => {
    const onHit = vi.fn();
    render(<AnimatedSprite src="/s.webp" cols={2} rows={2} frames={4} fps={10} loop={false} hit={2} onHitFrame={onHit} />);
    act(() => tick(1000)); // idx 0
    act(() => tick(1120)); // idx 1 < hit
    expect(onHit).not.toHaveBeenCalled();
    act(() => tick(1230)); // idx 2 >= hit
    expect(onHit).toHaveBeenCalledTimes(1);
    act(() => tick(1350));
    act(() => tick(1450));
    expect(onHit).toHaveBeenCalledTimes(1);
  });

  it('смена src без перемонтирования: проход начинается с первого кадра, а не доскакивает до конца', () => {
    const onDone = vi.fn();
    const { rerender } = render(
      <AnimatedSprite src="/a.webp" cols={2} rows={2} frames={4} fps={10} loop={false} onDone={onDone} />,
    );
    act(() => tick(1000));
    act(() => tick(1450)); // первый лист доиграл
    expect(onDone).toHaveBeenCalledTimes(1);
    const callsBefore = drawCalls.length;
    // Тот же компонент (без key), но новый лист — старый st.start не должен
    // мгновенно докручивать новый лист до последнего кадра.
    rerender(<AnimatedSprite src="/b.webp" cols={2} rows={2} frames={4} fps={10} loop={false} onDone={onDone} />);
    act(() => tick(2000)); // start=2000, idx 0 → первый кадр нового листа
    expect(drawCalls.length).toBe(callsBefore + 1);
    const last = drawCalls[drawCalls.length - 1];
    expect(last[1]).toBe(0); // sx = 0 — первый кадр сетки, а не последний
    expect(onDone).toHaveBeenCalledTimes(1); // и «мгновенного конца» не было
  });

  it('ошибка загрузки листа: статичный fallback вместо пустого canvas, onDone не зависает', () => {
    const onDone = vi.fn();
    const onError = vi.fn();
    failNextImage = true;
    const { container } = render(
      <AnimatedSprite
        src="/missing.webp"
        cols={2}
        rows={2}
        frames={4}
        loop={false}
        fallbackSrc="/stance.webp"
        onDone={onDone}
        onError={onError}
        alt="Hero"
      />,
    );
    expect(onError).toHaveBeenCalledWith('/missing.webp');
    expect(onDone).toHaveBeenCalledTimes(1); // one-shot не висит на сломанном листе
    const img = container.querySelector('img');
    expect(img).toBeTruthy(); // герой виден (статичная стойка), а не невидимый canvas
    expect(img.getAttribute('src')).toBe('/stance.webp');
    expect(container.querySelector('canvas')).toBeNull();
  });
});

describe('AnimatedSprite · loop', () => {
  it('зацикливается и держит rAF живым', () => {
    render(<AnimatedSprite src="/idle.webp" cols={2} rows={2} frames={4} fps={10} loop />);
    act(() => tick(1000)); // idx 0
    act(() => tick(1120)); // idx 1
    act(() => tick(1450)); // idx 4 >= total → loop → снова кадр 0
    expect(drawCalls.length).toBe(3);
    expect(rafQueue.length).toBeGreaterThan(0);
  });
});
