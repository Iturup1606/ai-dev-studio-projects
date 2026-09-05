import React from 'react';

/**
 * ArenaEmbed — точь-в-точь боевой движок из battle-arena, вложенный как
 * самодостаточный canvas-модуль (frontend/public/arena/*). Рендерится
 * во весь экран через iframe; данные (команда/результат) позже проксируются
 * через postMessage. Открывается по ?arena=1 (не трогает основную навигацию).
 */
export default function ArenaEmbed() {
  // Пробрасываем команды в arena-движок: ?arena=1&teamL=..&teamR=.. (id battle-arena).
  const outer = new URLSearchParams(window.location.search);
  const q = new URLSearchParams();
  if (outer.get('teamL')) q.set('teamL', outer.get('teamL'));
  if (outer.get('teamR')) q.set('teamR', outer.get('teamR'));
  const src = '/arena/index.html' + (q.toString() ? '?' + q.toString() : '');
  const back = () => {
    const u = new URL(window.location.href);
    ['arena', 'teamL', 'teamR'].forEach((k) => u.searchParams.delete(k));
    window.location.href = u.pathname + u.search;
  };
  return (
    <div style={{ position: 'fixed', inset: 0, background: '#0c0e14', zIndex: 9999 }}>
      <button
        onClick={back}
        style={{
          position: 'absolute', top: 10, left: 10, zIndex: 2,
          padding: '6px 12px', borderRadius: 8, border: '1px solid #3a4256',
          background: 'rgba(18,22,32,.85)', color: '#e6ecff', fontWeight: 700,
          fontFamily: 'Manrope, sans-serif', cursor: 'pointer',
        }}
      >← Назад</button>
      <iframe
        title="Battle Arena"
        src={src}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0 }}
        allow="autoplay; fullscreen"
      />
    </div>
  );
}
