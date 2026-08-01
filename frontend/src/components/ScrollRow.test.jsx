import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import ScrollRow from './ScrollRow';

// Жалоба: «иногда не двигается влево-вправо». Ряды чипов — горизонтальные
// скроллеры под свайп: полоса спрятана, а колесо мыши на десктопе крутит
// страницу, а не ряд. Замер на проде: при ширине 456px вправо спрятано 689px.
//
// ScrollRow переводит вертикальное колесо в горизонтальную прокрутку, но не
// перехватывает жест там, где ряду ехать некуда — иначе сломалась бы прокрутка
// страницы.

/** jsdom не считает размеры — задаём их вручную. */
function mountRow({ scrollWidth = 1145, clientWidth = 456, scrollLeft = 0 } = {}) {
  const { container } = render(<ScrollRow className="codex-filter-row"><button type="button">чип</button></ScrollRow>);
  const el = container.firstChild;
  Object.defineProperty(el, 'scrollWidth', { value: scrollWidth, configurable: true });
  Object.defineProperty(el, 'clientWidth', { value: clientWidth, configurable: true });
  el.scrollLeft = scrollLeft;
  return el;
}

function wheel(el, { deltaY = 0, deltaX = 0 } = {}) {
  const ev = new WheelEvent('wheel', { deltaY, deltaX, bubbles: true, cancelable: true });
  el.dispatchEvent(ev);
  return ev;
}

describe('ScrollRow — ряд двигается колесом мыши', () => {
  it('вертикальное колесо прокручивает ряд вправо', () => {
    const el = mountRow();
    const ev = wheel(el, { deltaY: 120 });
    expect(el.scrollLeft).toBe(120);
    expect(ev.defaultPrevented).toBe(true); // страница при этом не едет
  });

  it('колесо назад возвращает ряд влево', () => {
    const el = mountRow({ scrollLeft: 300 });
    wheel(el, { deltaY: -100 });
    expect(el.scrollLeft).toBe(200);
  });

  it('ряд, который помещается целиком, жест не перехватывает', () => {
    const el = mountRow({ scrollWidth: 400, clientWidth: 456 });
    const ev = wheel(el, { deltaY: 120 });
    expect(el.scrollLeft).toBe(0);
    expect(ev.defaultPrevented).toBe(false); // страница скроллится как обычно
  });

  it('упёрлись в правый край — жест отдаётся странице', () => {
    const el = mountRow({ scrollWidth: 1145, clientWidth: 456, scrollLeft: 689 });
    const ev = wheel(el, { deltaY: 120 });
    expect(el.scrollLeft).toBe(689);
    expect(ev.defaultPrevented).toBe(false);
  });

  it('упёрлись в левый край — жест отдаётся странице', () => {
    const el = mountRow({ scrollLeft: 0 });
    const ev = wheel(el, { deltaY: -120 });
    expect(el.scrollLeft).toBe(0);
    expect(ev.defaultPrevented).toBe(false);
  });

  it('не проезжает дальше конца ряда', () => {
    const el = mountRow({ scrollLeft: 600 });
    wheel(el, { deltaY: 500 });
    expect(el.scrollLeft).toBe(689); // 1145 − 456
  });

  it('горизонтальный жест трекпада не трогаем — браузер сам справится', () => {
    const el = mountRow();
    const ev = wheel(el, { deltaX: 120, deltaY: 10 });
    expect(el.scrollLeft).toBe(0);
    expect(ev.defaultPrevented).toBe(false);
  });

  it('класс и содержимое остаются прежними (разметка не сломана)', () => {
    const el = mountRow();
    expect(el.className).toBe('codex-filter-row');
    expect(el.textContent).toContain('чип');
  });

  it('слушатель снимается при размонтировании', () => {
    const { container, unmount } = render(<ScrollRow className="r"><i>x</i></ScrollRow>);
    const el = container.firstChild;
    const spy = vi.spyOn(el, 'removeEventListener');
    unmount();
    expect(spy).toHaveBeenCalledWith('wheel', expect.any(Function));
  });
});
