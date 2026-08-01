import React, { useCallback, useEffect, useRef } from 'react';

/**
 * Горизонтальный ряд, которым можно пользоваться и мышью.
 *
 * Жалоба десктопных игроков: «иногда не двигается влево-вправо». Ряды чипов
 * (фильтры Сборника и т.п.) — это горизонтальные скроллеры, задуманные под
 * свайп: у них `overflow-x: auto` и спрятанная полоса. На телефоне работает,
 * на десктопе тупик — полосы не видно, а обычное колесо мыши крутит страницу
 * по вертикали. Замер на проде: при ширине 456px вправо спрятано 689px чипов,
 * и добраться до них нечем.
 *
 * Здесь колесо переводится в горизонтальную прокрутку — но ТОЛЬКО когда ряду
 * реально есть куда ехать и только для вертикального жеста. Если ряд уже в
 * крайнем положении, событие не перехватывается: страница продолжает
 * скроллиться, как игрок и ожидает.
 */
export default function ScrollRow({ className = '', children, ...rest }) {
  const ref = useRef(null);

  const onWheel = useCallback((e) => {
    const el = ref.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    if (max <= 1) return;                       // ряд помещается — не мешаем странице
    // Трекпад и «горизонтальное» колесо ряд двигают сами — не вмешиваемся.
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    const next = el.scrollLeft + e.deltaY;
    const clamped = Math.max(0, Math.min(max, next));
    if (clamped === el.scrollLeft) return;      // упёрлись — отдаём жест странице
    el.scrollLeft = clamped;
    e.preventDefault();
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    // preventDefault работает только у НЕпассивного слушателя, а React вешает
    // wheel пассивно — поэтому подписываемся вручную.
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [onWheel]);

  return (
    <div ref={ref} className={className} {...rest}>
      {children}
    </div>
  );
}
