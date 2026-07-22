import { useEffect, useState } from 'react';
import { API_URL } from '../utils/api';
import { useI18n } from '../i18n';
import './MaintenanceScreen.css';

/**
 * Экран «Идёт обновление». Показывается поверх всего, пока сервер отвечает 503
 * MAINTENANCE. Сам опрашивает статус и перезагружает игру, когда админ снял флаг —
 * игроку не нужно ничего нажимать.
 */
export default function MaintenanceScreen({ state, onCleared }) {
  const { t } = useI18n();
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

  // Серверное сообщение в приоритете, иначе — локализованный дефолт.
  const message = state?.message || t('maintenance.defaultMessage');
  const eta = Number.isFinite(state?.etaMinutes) && state.etaMinutes > 0 ? state.etaMinutes : null;

  return (
    <div className="maint-screen">
      <div className="maint-screen__card">
        <div className="maint-screen__gear" aria-hidden="true">⚙️</div>
        <h1>{t('maintenance.title')}</h1>
        <p className="maint-screen__msg">{message}</p>
        {eta && <p className="maint-screen__eta">{t('maintenance.eta', { eta })}</p>}
        <div className="maint-screen__bar"><span /></div>
        <p className="maint-screen__hint">
          {checking ? t('maintenance.checking') : t('maintenance.autoStart')}
        </p>
        <button type="button" className="maint-screen__retry" onClick={() => window.location.reload()}>
          {t('maintenance.checkNow')}
        </button>
        <span className="maint-screen__timer">{t('maintenance.elapsed', { time: `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}` })}</span>
      </div>
    </div>
  );
}
