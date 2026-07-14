import React, { useState, useCallback } from 'react';
import { api, setSessionToken } from '../utils/api.js';
import { setCanonicalUserId } from '../platform';
import './AuthGate.css';

const USERNAME_MIN = 3;
const USERNAME_MAX = 20;
const PASSWORD_MIN = 6;

/**
 * Full-screen login / registration gate shown before the game.
 * Registration is mandatory for new players.
 *
 * @param {(data: { user: object, sessionToken: string, userId: string }) => void} onAuthed
 */
export default function AuthGate({ onAuthed }) {
  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const isRegister = mode === 'register';

  const validate = useCallback(() => {
    const u = username.trim();
    if (!u) return 'Please enter a username';
    if (u.length < USERNAME_MIN) return `Username must be at least ${USERNAME_MIN} characters`;
    if (u.length > USERNAME_MAX) return `Username must be at most ${USERNAME_MAX} characters`;
    if (!/^[a-zA-Z0-9_]+$/.test(u)) return 'Use only letters, numbers and underscore';
    if (!password) return 'Please enter a password';
    if (password.length < PASSWORD_MIN) return `Password must be at least ${PASSWORD_MIN} characters`;
    return '';
  }, [username, password]);

  const mapServerError = useCallback((e) => {
    const code = (e?.code || '').toString().toUpperCase();
    const raw = (e?.message || '').toString();
    const low = raw.toLowerCase();
    if (code === 'USERNAME_TAKEN' || low.includes('taken') || low.includes('exists') || low.includes('already')) {
      return 'Username already taken';
    }
    if (code === 'INVALID_CREDENTIALS' || e?.status === 401 || low.includes('invalid') || low.includes('password') || low.includes('not found')) {
      return 'Invalid username or password';
    }
    if (code === 'USERNAME_INVALID') return 'That username is not allowed';
    if (code === 'WEAK_PASSWORD') return `Password must be at least ${PASSWORD_MIN} characters`;
    // Fall back to whatever the server said, or a generic English message.
    return raw || 'Something went wrong. Please try again.';
  }, []);

  const submit = useCallback(async () => {
    if (busy) return;
    const validationError = validate();
    if (validationError) { setError(validationError); return; }
    setError('');
    setBusy(true);
    try {
      const endpoint = isRegister ? '/api/auth/register' : '/api/auth/login';
      const data = await api(endpoint, { username: username.trim(), password });
      if (!data?.sessionToken || !data?.userId) {
        throw new Error('Unexpected server response. Please try again.');
      }
      setSessionToken(data.sessionToken);
      setCanonicalUserId(data.userId);
      if (navigator.vibrate) navigator.vibrate(40);
      onAuthed?.(data);
    } catch (e) {
      setError(mapServerError(e));
    } finally {
      setBusy(false);
    }
  }, [busy, validate, isRegister, username, password, onAuthed, mapServerError]);

  function toggleMode() {
    setMode((m) => (m === 'login' ? 'register' : 'login'));
    setError('');
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter') submit();
  }

  return (
    <div className="auth-gate">
      <div className="auth-gate__embers" aria-hidden="true">
        {Array.from({ length: 18 }, (_, i) => (
          <span
            key={i}
            className="auth-gate__ember"
            style={{ left: `${(i * 5.5) % 100}%`, animationDelay: `${i * 0.35}s`, animationDuration: `${5 + (i % 5)}s` }}
          />
        ))}
      </div>

      <div className="auth-gate__panel" role="dialog" aria-label="Sign in to Age of Blood">
        <div className="auth-gate__logo">
          <h1 className="auth-gate__title">Age of<br />Blood</h1>
          <p className="auth-gate__subtitle">⚔ Battle for Eradon ⚔</p>
        </div>

        <p className="auth-gate__lead">
          {isRegister
            ? 'Forge your legend — create your commander account.'
            : 'Welcome back, commander. Sign in to continue.'}
        </p>

        <div className="auth-gate__form">
          <label className="auth-gate__field">
            <span className="auth-gate__label">Username</span>
            <input
              className="auth-gate__input"
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={USERNAME_MAX}
              placeholder="Your commander name"
              value={username}
              disabled={busy}
              onChange={(e) => { setUsername(e.target.value); setError(''); }}
              onKeyDown={handleKeyDown}
              autoFocus
            />
          </label>

          <label className="auth-gate__field">
            <span className="auth-gate__label">Password</span>
            <div className="auth-gate__password-wrap">
              <input
                className="auth-gate__input"
                type={showPassword ? 'text' : 'password'}
                autoComplete={isRegister ? 'new-password' : 'current-password'}
                placeholder="Your secret passphrase"
                value={password}
                disabled={busy}
                onChange={(e) => { setPassword(e.target.value); setError(''); }}
                onKeyDown={handleKeyDown}
              />
              <button
                type="button"
                className="auth-gate__reveal"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                tabIndex={-1}
              >
                {showPassword ? '🙈' : '👁'}
              </button>
            </div>
          </label>

          {error && <p className="auth-gate__error" role="alert">{error}</p>}

          <div className="auth-gate__actions">
            <button
              type="button"
              className="auth-gate__btn auth-gate__btn--primary"
              onClick={submit}
              disabled={busy}
            >
              {busy
                ? (isRegister ? 'Creating…' : 'Signing in…')
                : (isRegister ? 'Register' : 'Login')}
            </button>
            <button
              type="button"
              className="auth-gate__btn auth-gate__btn--secondary"
              onClick={toggleMode}
              disabled={busy}
            >
              {isRegister ? 'Login' : 'Register'}
            </button>
          </div>

          <p className="auth-gate__hint">
            {isRegister
              ? 'Already have an account? Tap Login.'
              : 'New to Eradon? Tap Register to create an account.'}
          </p>
        </div>
      </div>
    </div>
  );
}
