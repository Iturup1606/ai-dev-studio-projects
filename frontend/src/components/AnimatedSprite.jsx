import React, { useEffect, useRef, useState } from 'react';

/**
 * Анимированный спрайт battle-arena: webp-лист с сеткой кадров (cols×rows).
 * Играет лист по fps: idle — зацикленно, attack/super — один раз, с колбэком
 * в hit-кадре (момент нанесения удара) и по окончании.
 *
 * Реализация — canvas + rAF: лист один (загружается один раз), кадры
 * перерисовываются. flip — зеркало для стороны врагов (scaleX(-1)).
 */
export default function AnimatedSprite({
  src,
  cols = 1,
  rows = 1,
  frames = 1,
  fps = 12,
  hit = null,          // номер кадра удара (для attack/super)
  loop = true,         // idle — зацикленно; attack/super — один проход
  flip = false,
  alt = '',
  className = '',
  onHitFrame = null,   // (hit) → void, один раз за проход
  onDone = null,       // конец one-shot прохода
  fallbackSrc = null,  // статичный арт (battleSide/portrait) на случай ошибки загрузки листа
  onError = null,      // (src) → void, колбэк ошибки загрузки листа
}) {
  const canvasRef = useRef(null);
  const imgRef = useRef(null);
  const stateRef = useRef({ raf: 0, start: 0, hitFired: false, doneFired: false, lastIdx: -1 });
  // src СЛОМАВШЕГОСЯ листа (не boolean): смена листа автоматически снимает
  // «сломанность» и даёт новому листу шанс загрузиться.
  const [brokenSrc, setBrokenSrc] = useState(null);
  const broken = brokenSrc === src;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !src || broken) return undefined;
    const ctx = canvas.getContext('2d');
    const img = new Image();
    imgRef.current = img;
    const st = stateRef.current;
    // Сброс при (пере)запуске эффекта: без st.start = 0 смена листа БЕЗ
    // перемонтирования продолжала отсчёт с момента первого кадра старого листа,
    // и one-shot мгновенно доскакивал до последнего кадра.
    st.start = 0;
    st.hitFired = false;
    st.doneFired = false;
    st.lastIdx = -1;

    let dead = false;
    img.onload = () => {
      if (dead) return;
      const fw = img.naturalWidth / cols;
      const fh = img.naturalHeight / rows;
      canvas.width = fw;
      canvas.height = fh;
      const total = Math.max(1, frames || cols * rows);
      const frameDur = 1000 / Math.max(1, fps);

      const draw = (ts) => {
        if (dead) return;
        if (!st.start) st.start = ts;
        const elapsed = ts - st.start;
        let idx = Math.floor(elapsed / frameDur);
        if (idx >= total) {
          if (loop) {
            st.start = ts;
            st.hitFired = false;
            idx = 0;
          } else {
            idx = total - 1;
            if (!st.doneFired) {
              st.doneFired = true;
              onDone?.();
            }
          }
        }
        // Перерисовка только при смене кадра: rAF тикает ~60 раз/с, а кадр листа
        // живёт десятки мс — без пропуска ~80% drawImage рисовали тот же кадр заново.
        if (idx !== st.lastIdx) {
          st.lastIdx = idx;
          const col = idx % cols;
          const row = Math.floor(idx / cols);
          ctx.clearRect(0, 0, fw, fh);
          ctx.save();
          if (flip) {
            ctx.translate(fw, 0);
            ctx.scale(-1, 1);
          }
          ctx.drawImage(img, col * fw, row * fh, fw, fh, 0, 0, fw, fh);
          ctx.restore();
        }
        if (!loop && hit != null && !st.hitFired && idx >= hit) {
          st.hitFired = true;
          onHitFrame?.();
        }
        if (loop || !st.doneFired || idx < total - 1) {
          st.raf = requestAnimationFrame(draw);
        }
      };
      st.raf = requestAnimationFrame(draw);
    };
    img.onerror = () => {
      if (dead) return;
      // Лист не загрузился: вместо невидимого героя (пустой canvas) показываем
      // статичный арт, onDone всё равно зовём — one-shot не должен зависнуть.
      setBrokenSrc(src);
      onError?.(src);
      if (onDone && !st.doneFired) { st.doneFired = true; onDone(); }
    };
    img.src = src;
    return () => {
      dead = true;
      cancelAnimationFrame(st.raf);
    };
    // src/параметры — детерминанты анимации; колбэки в ref не пересоздаём.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, cols, rows, frames, fps, loop, flip, hit, broken]);

  if (broken && fallbackSrc) {
    return (
      <img
        className={['battle-sprite-img', flip ? 'battle-sprite-img--flip' : '', className].filter(Boolean).join(' ')}
        src={fallbackSrc}
        alt={alt}
        draggable={false}
        onError={(e) => {
          // Цепочка как у BattleSprite: фолбэк тоже не загрузился → заглушка героя.
          if (e.currentTarget.dataset.fb) return;
          e.currentTarget.dataset.fb = 'placeholder';
          e.currentTarget.src = '/images/heroes/placeholder.png';
        }}
      />
    );
  }

  return <canvas ref={canvasRef} className={`battle-sprite-img battle-sprite-img--animated ${className}`} role="img" aria-label={alt} />;
}
