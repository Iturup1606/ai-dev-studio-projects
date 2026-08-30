import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { adminLogin, adminLogout, adminSession, AdminAuthError } from '../utils/adminApi';
import { lazyTab } from '../app/lazyWithRetry';
import './AdminLogin.css';

// Панель экономики (~147 КБ) грузится отдельным чанком и только после входа:
// форма логина лёгкая, тяжёлый код игрокам и незалогиненным не нужен.
const AdminEconomyPanel = lazyTab(() => import('./AdminEconomyPanel'), 'admin-panel');

/**
 * Admin entry point. Asks for the key once, hands it straight to the backend and
 * forgets it — the field is cleared on success and nothing is persisted here, so
 * a reload re-checks the cookie session rather than asking again.
 */
export default function AdminGate() {
  const [state, setState] = useState('checking'); // checking | out | in
  const [key, setKey] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const probe = useCallback(async () => {
    try {
      await adminSession();
      setState('in');
    } catch {
      setState('out');
    }
  }, []);

  useEffect(() => { probe(); }, [probe]);

  const submit = async (e) => {
    e.preventDefault();
    if (!key || busy) return;
    setBusy(true);
    setError('');
    try {
      await adminLogin(key);
      setKey(''); // the key leaves the browser's memory the moment it is accepted
      setState('in');
    } catch (err) {
      setError(err.message || 'Не удалось войти');
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    await adminLogout();
    setState('out');
  };

  if (state === 'checking') {
    return <div className="admin-login"><p className="admin-login__wait">Проверка сессии…</p></div>;
  }

  if (state === 'in') {
    return (
      <Suspense fallback={<div className="admin-login"><p className="admin-login__wait">Загрузка панели…</p></div>}>
        <AdminEconomyPanel onLogout={logout} onSessionLost={() => setState('out')} />
      </Suspense>
    );
  }

  return (
    <div className="admin-login">
      <form className="admin-login__card" onSubmit={submit}>
        <span className="admin-login__eyebrow">AGE OF BLOOD · ADMIN</span>
        <h1 className="admin-login__title">Вход в админку</h1>
        <p className="admin-login__lead">
          Ключ используется один раз и не сохраняется в браузере. Дальше работает защищённая сессия.
        </p>
        <label className="admin-login__field">
          <span>ADMIN_API_KEY</span>
          <input
            type="password"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            autoComplete="off"
            autoFocus
            spellCheck="false"
          />
        </label>
        {error && <p className="admin-login__error">{error}</p>}
        <button type="submit" className="admin-login__submit" disabled={!key || busy}>
          {busy ? 'Проверка…' : 'Войти'}
        </button>
      </form>
    </div>
  );
}

export { AdminAuthError };
