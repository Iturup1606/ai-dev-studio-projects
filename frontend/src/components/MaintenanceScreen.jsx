import { useEffect, useState } from 'react';
import { API_URL } from '../utils/api';
import './MaintenanceScreen.css';

/**
 * Экран «Идёт обновление». Показывается поверх всего, пока сервер отвечает 503
 * MAINTENANCE. Сам опрашивает статус и перезагружает игру, когда админ снял флаг —
 * игроку не нужно ничего нажимать.
 */
export default function MaintenanceScreen({ state, onCleared }) {
  const [checking, setChecking] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const tick = setInterval(() => setElapsed((v) => v + 1), 1000);
    return () => clearInterval(tick);
  }, []);

  useEffect(() => {
    let stopped = false;
    const check = async () => {
      if (stopped) return;
      setChecking(true);
      try {
        const res = await fetch(`${API_URL}/api/maintenance`);
        const data = await res.json();
        if (!stopped && !data?.active) onCleared?.();
      } catch { /* сервер ещё поднимается — просто ждём следующий тик */ }
      if (!stopped) setChecking(false);
    };
    const id = setInterval(check, 15000);
    return () => { stopped = true; clearInterval(id); };
  }, [onCleared]);

  const message = state?.message || 'Идёт обновление игры. Скоро вернёмся — прогресс сохранён.';
  const eta = Number.isFinite(state?.etaMinutes) && state.etaMinutes > 0 ? state.etaMinutes : null;

  return (
    <div className="maint-screen">
      <div className="maint-screen__card">
        <div className="maint-screen__gear" aria-hidden="true">⚙️</div>
        <h1>Идёт обновление</h1>
        <p className="maint-screen__msg">{message}</p>
        {eta && <p className="maint-screen__eta">Ориентировочно — около {eta} мин.</p>}
        <div className="maint-screen__bar"><span /></div>
        <p className="maint-screen__hint">
          {checking ? 'Проверяем сервер…' : 'Игра запустится сама, как только обновление закончится.'}
        </p>
        <button type="button" className="maint-screen__retry" onClick={() => window.location.reload()}>
          Проверить сейчас
        </button>
        <span className="maint-screen__timer">Ожидание: {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')}</span>
      </div>
    </div>
  );
}
