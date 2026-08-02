import React, { useState, useCallback, useEffect, useRef } from 'react';
import { api, setSessionToken } from '../utils/api.js';
import { setCanonicalUserId, getReferralFromStartParam, startFreshGuest } from '../platform';
import { forgetPreviousAccountState } from '../utils/resetSession';
import { buildInitPayload } from '../app/buildInitPayload';
import { useI18n } from '../i18n';
import './AuthGate.css';

const REASON_KEY = {
  SESSION_REVOKED: 'sessionRevoked',
  ACCOUNT_NOT_FOUND: 'accountNotFound',
  AUTH_REQUIRED: 'authRequired',
};

const PASSWORD_MIN = 6;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESEND_COOLDOWN_SEC = 60;

/**
 * Full-screen login / registration gate shown before the game.
 * Registration is mandatory for new players and requires EMAIL verification —
 * an account is inactive until the emailed 6-digit code is confirmed.
 *
 * @param {(data: { user: object, sessionToken: string, userId: string }) => void} onAuthed
 */

/**
 * Переключение устройства на другой аккаунт (1.9.39).
 *
 * Жалоба владельца: «на телефоне выдаёт имя старого аккаунта, хотя я ввёл
 * другой логин и пароль». Вход менял сессию и id, но локальное состояние
 * ПРОФИЛЯ на устройстве оставалось от прошлого аккаунта — и загрузчик игры,
 * увидев у нового профиля автогенерат «Лорд AB12», подставлял старый ник и
 * записывал его на сервер. Поэтому при смене владельца устройства состояние
 * прошлого аккаунта снимаем ДО того, как игра начнёт грузиться.
 */
function switchToAccount(userId, sessionToken, remember) {
  let previous = null;
  try { previous = localStorage.getItem('eradon_canonical_user_id'); } catch { /* ignore */ }
  if (previous && String(previous) !== String(userId)) forgetPreviousAccountState();
  setSessionToken(sessionToken, remember);
  setCanonicalUserId(userId);
}

export default function AuthGate({ onAuthed, reason }) {
  const { t } = useI18n();
  const [mode, setMode] = useState('login'); // login | register | verify | reset-request | reset-verify
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [remember, setRemember] = useState(true);
  const [resetCode, setResetCode] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const reasonText = reason ? t(`authGate.${REASON_KEY[reason] || 'authRequired'}`) : '';

  // Verify step
  const [code, setCode] = useState('');
  const [pendingEmail, setPendingEmail] = useState('');
  const [devCode, setDevCode] = useState('');
  const [notice, setNotice] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const cooldownRef = useRef(null);

  const isRegister = mode === 'register';
  const isVerify = mode === 'verify';
  const isResetVerify = mode === 'reset-verify';

  useEffect(() => () => { if (cooldownRef.current) clearInterval(cooldownRef.current); }, []);

  const startCooldown = useCallback(() => {
    setCooldown(RESEND_COOLDOWN_SEC);
    if (cooldownRef.current) clearInterval(cooldownRef.current);
    cooldownRef.current = setInterval(() => {
      setCooldown((s) => {
        if (s <= 1) { clearInterval(cooldownRef.current); return 0; }
        return s - 1;
      });
    }, 1000);
  }, []);

  const validateCredentials = useCallback(() => {
    const e = email.trim().toLowerCase();
    if (!e) return t('authGate.errEmailRequired');
    if (e.length > 254 || !EMAIL_RE.test(e)) return t('authGate.errEmailInvalid');
    if (!password) return t('authGate.errPasswordRequired');
    if (password.length < PASSWORD_MIN) return t('authGate.errPasswordMin', { min: PASSWORD_MIN });
    return '';
  }, [email, password, t]);

  const mapServerError = useCallback((e) => {
    const code = (e?.code || '').toString().toUpperCase();
    const raw = (e?.message || '').toString();
    const low = raw.toLowerCase();
    if (code === 'EMAIL_NOT_VERIFIED' || low.includes('verify your email')) {
      return t('authGate.errVerifyFirst');
    }
    if (low.includes('disposable')) return t('authGate.errDisposable');
    if (e?.status === 409 || low.includes('already registered') || low.includes('already')) {
      return t('authGate.errEmailTaken');
    }
    if (e?.status === 401 || low.includes('invalid email or password')) {
      return t('authGate.errInvalidCredentials');
    }
    if (low.includes('valid email')) return t('authGate.errEmailInvalid');
    if (low.includes('password must')) return t('authGate.errPasswordMin', { min: PASSWORD_MIN });
    return raw || t('authGate.errGeneric');
  }, [t]);

  // Move to the verify step for a given email, optionally prefilling a dev code.
  const goToVerify = useCallback((forEmail, dev) => {
    setPendingEmail(forEmail);
    setCode(dev || '');
    setDevCode(dev || '');
    setMode('verify');
    setError('');
    setNotice(dev ? '' : t('authGate.noticeCodeSent'));
    startCooldown();
  }, [startCooldown, t]);

  const submit = useCallback(async () => {
    if (busy) return;
    const validationError = validateCredentials();
    if (validationError) { setError(validationError); return; }
    setError('');
    setBusy(true);
    const cleanEmail = email.trim().toLowerCase();
    try {
      if (isRegister) {
        const ref = getReferralFromStartParam();
        const data = await api('/api/auth/register', { email: cleanEmail, password, ...(ref ? { ref } : {}) });
        if (data?.pendingVerification) {
          goToVerify(cleanEmail, data.devCode || '');
          return;
        }
        // Fallback: server returned a session directly (shouldn't happen with verification on).
        if (data?.sessionToken && data?.userId) {
          switchToAccount(data.userId, data.sessionToken, remember);
          onAuthed?.(data);
          return;
        }
        throw new Error(t('authGate.errUnexpected'));
      }

      // Login
      const data = await api('/api/auth/login', { email: cleanEmail, password });
      if (!data?.sessionToken || !data?.userId) {
        throw new Error(t('authGate.errUnexpected'));
      }
      switchToAccount(data.userId, data.sessionToken, remember);
      if (navigator.vibrate) navigator.vibrate(40);
      onAuthed?.(data);
    } catch (e) {
      // An unverified account trying to log in is routed to the verify step.
      if (!isRegister && (e?.code === 'EMAIL_NOT_VERIFIED' || e?.status === 403)) {
        try {
          const r = await api('/api/auth/resend-code', { email: cleanEmail });
          goToVerify(cleanEmail, r?.devCode || '');
        } catch {
          goToVerify(cleanEmail, '');
        }
        return;
      }
      setError(mapServerError(e));
    } finally {
      setBusy(false);
    }
  }, [busy, validateCredentials, isRegister, email, password, onAuthed, mapServerError, goToVerify, remember, t]);

  const submitVerify = useCallback(async () => {
    if (busy) return;
    const c = code.trim();
    if (!/^\d{6}$/.test(c)) { setError(t('authGate.errCodeFormat')); return; }
    setError('');
    setBusy(true);
    try {
      const data = await api('/api/auth/verify', { email: pendingEmail, code: c });
      if (!data?.sessionToken || !data?.userId) {
        throw new Error(t('authGate.errUnexpected'));
      }
      switchToAccount(data.userId, data.sessionToken, remember);
      if (navigator.vibrate) navigator.vibrate(40);
      onAuthed?.(data);
    } catch (e) {
      const raw = (e?.message || '').toString();
      const low = raw.toLowerCase();
      if (e?.code === 'CODE_EXPIRED' || low.includes('expired')) {
        setError(t('authGate.errCodeExpiredResend'));
      } else if (e?.code === 'TOO_MANY_ATTEMPTS' || e?.status === 429) {
        setError(t('authGate.errTooManyResend'));
      } else if (low.includes('incorrect')) {
        setError(t('authGate.errCodeIncorrect'));
      } else {
        setError(raw || t('authGate.errCodeVerifyFailed'));
      }
    } finally {
      setBusy(false);
    }
  }, [busy, code, pendingEmail, onAuthed, remember, t]);

  const resendCode = useCallback(async () => {
    if (busy || cooldown > 0) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const r = await api('/api/auth/resend-code', { email: pendingEmail });
      if (r?.devCode) { setCode(r.devCode); setDevCode(r.devCode); }
      setNotice(t('authGate.noticeNewCode'));
      startCooldown();
    } catch (e) {
      if (e?.status === 429 && e?.meta?.retryAfter) {
        setCooldown(Number(e.meta.retryAfter) || RESEND_COOLDOWN_SEC);
        setError(t('authGate.errResendWait'));
      } else {
        setError(e?.message || t('authGate.errResendFailed'));
      }
    } finally {
      setBusy(false);
    }
  }, [busy, cooldown, pendingEmail, startCooldown, t]);

  const playAsGuest = useCallback(async () => {
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      // Explicit guest: mint a BRAND-NEW guest account (never resurrect an old one).
      const id = startFreshGuest();
      const data = await api('/api/init', { ...buildInitPayload(id), createGuest: true });
      if (data?.sessionToken && data?.user?.id) switchToAccount(data.user.id, data.sessionToken, remember);
      else if (data?.sessionToken) setSessionToken(data.sessionToken, remember);
      onAuthed?.(data);
    } catch (e) {
      setError(mapServerError(e));
    } finally {
      setBusy(false);
    }
  }, [busy, remember, onAuthed, mapServerError]);

  const requestReset = useCallback(async () => {
    if (busy) return;
    const cleanEmail = email.trim().toLowerCase();
    if (!EMAIL_RE.test(cleanEmail)) { setError(t('authGate.errEmailInvalid')); return; }
    setError('');
    setBusy(true);
    try {
      const r = await api('/api/auth/request-reset', { email: cleanEmail });
      setPendingEmail(cleanEmail);
      setResetCode(r?.devCode || '');
      setDevCode(r?.devCode || '');
      setResetPassword('');
      setMode('reset-verify');
      setNotice(r?.devCode ? '' : t('authGate.noticeResetSent'));
      startCooldown();
    } catch (e) {
      if (e?.status === 429 && e?.meta?.retryAfter) {
        setCooldown(Number(e.meta.retryAfter) || RESEND_COOLDOWN_SEC);
        setError(t('authGate.errResendWait'));
      } else {
        setError(mapServerError(e));
      }
    } finally {
      setBusy(false);
    }
  }, [busy, email, mapServerError, startCooldown, t]);

  const submitReset = useCallback(async () => {
    if (busy) return;
    const c = resetCode.trim();
    if (!/^\d{6}$/.test(c)) { setError(t('authGate.errCodeFormat')); return; }
    if (!resetPassword || resetPassword.length < PASSWORD_MIN) {
      setError(t('authGate.errPasswordMin', { min: PASSWORD_MIN })); return;
    }
    setError('');
    setBusy(true);
    try {
      const data = await api('/api/auth/reset-password', { email: pendingEmail, code: c, newPassword: resetPassword });
      if (!data?.sessionToken || !data?.userId) throw new Error(t('authGate.errUnexpected'));
      switchToAccount(data.userId, data.sessionToken, remember);
      onAuthed?.(data);
    } catch (e) {
      const low = (e?.message || '').toLowerCase();
      if (e?.code === 'CODE_EXPIRED' || low.includes('expired')) {
        setError(t('authGate.errCodeExpiredRequest'));
      } else if (e?.code === 'TOO_MANY_ATTEMPTS' || e?.status === 429) {
        setError(t('authGate.errTooManyRequest'));
      } else {
        setError(mapServerError(e));
      }
    } finally {
      setBusy(false);
    }
  }, [busy, resetCode, resetPassword, pendingEmail, remember, onAuthed, mapServerError, t]);

  function toggleMode() {
    setMode((m) => (m === 'login' ? 'register' : 'login'));
    setError('');
    setNotice('');
  }

  function backToLogin() {
    setMode('login');
    setError('');
    setNotice('');
    setCode('');
    setDevCode('');
    setResetCode('');
    setResetPassword('');
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter') submit();
  }

  function handleVerifyKeyDown(e) {
    if (e.key === 'Enter') submitVerify();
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

      <div className="auth-gate__panel" role="dialog" aria-label={t('authGate.ariaSignIn')}>
        <div className="auth-gate__logo">
          <h1 className="auth-gate__title">Age of<br />Blood</h1>
          <p className="auth-gate__subtitle">⚔ Battle for Eradon ⚔</p>
          <p className="auth-gate__version">v{__APP_VERSION__}</p>
        </div>

        {reasonText && !error && (
          <p className="auth-gate__error" role="status">{reasonText}</p>
        )}

        {isResetVerify ? (
          <>
            <p className="auth-gate__lead">
              {t('authGate.leadCodeSentTo')} <strong>{pendingEmail}</strong> {t('authGate.leadResetB')}
            </p>
            <div className="auth-gate__form">
              <label className="auth-gate__field">
                <span className="auth-gate__label">{t('authGate.labelResetCode')}</span>
                <input
                  className="auth-gate__input"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="000000"
                  value={resetCode}
                  disabled={busy}
                  onChange={(e) => { setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setError(''); }}
                  autoFocus
                />
              </label>
              <label className="auth-gate__field">
                <span className="auth-gate__label">{t('authGate.labelNewPassword')}</span>
                <input
                  className="auth-gate__input"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder={t('authGate.phNewPassword')}
                  value={resetPassword}
                  disabled={busy}
                  onChange={(e) => { setResetPassword(e.target.value); setError(''); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') submitReset(); }}
                />
              </label>
              {devCode && <p className="auth-gate__hint">Dev mode — your code is <strong>{devCode}</strong>.</p>}
              {notice && !error && <p className="auth-gate__hint" role="status">{notice}</p>}
              {error && <p className="auth-gate__error" role="alert">{error}</p>}
              <div className="auth-gate__actions">
                <button type="button" className="auth-gate__btn auth-gate__btn--primary" onClick={submitReset} disabled={busy}>
                  {busy ? t('authGate.saving') : t('authGate.setNewPassword')}
                </button>
                <button type="button" className="auth-gate__btn auth-gate__btn--secondary" onClick={requestReset} disabled={busy || cooldown > 0}>
                  {cooldown > 0 ? t('authGate.resendCooldown', { s: cooldown }) : t('authGate.resendCode')}
                </button>
              </div>
              <p className="auth-gate__hint">
                <button type="button" onClick={backToLogin} disabled={busy}
                  style={{ background: 'none', border: 'none', color: 'inherit', font: 'inherit', textDecoration: 'underline', cursor: 'pointer', padding: 0 }}>
                  {t('authGate.backToLogin')}
                </button>
              </p>
            </div>
          </>
        ) : isVerify ? (
          <>
            <p className="auth-gate__lead">
              {t('authGate.leadCodeSentTo')} <strong>{pendingEmail}</strong>{t('authGate.leadVerifyB')}
            </p>

            <div className="auth-gate__form">
              <label className="auth-gate__field">
                <span className="auth-gate__label">{t('authGate.labelVerifyCode')}</span>
                <input
                  className="auth-gate__input"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="\d{6}"
                  maxLength={6}
                  placeholder="000000"
                  value={code}
                  disabled={busy}
                  onChange={(e) => { setCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setError(''); }}
                  onKeyDown={handleVerifyKeyDown}
                  autoFocus
                />
              </label>

              {devCode && (
                <p className="auth-gate__hint">
                  Dev mode — your code is <strong>{devCode}</strong>.
                </p>
              )}
              {notice && !error && <p className="auth-gate__hint" role="status">{notice}</p>}
              {error && <p className="auth-gate__error" role="alert">{error}</p>}

              <div className="auth-gate__actions">
                <button
                  type="button"
                  className="auth-gate__btn auth-gate__btn--primary"
                  onClick={submitVerify}
                  disabled={busy}
                >
                  {busy ? t('authGate.verifying') : t('authGate.verify')}
                </button>
                <button
                  type="button"
                  className="auth-gate__btn auth-gate__btn--secondary"
                  onClick={resendCode}
                  disabled={busy || cooldown > 0}
                >
                  {cooldown > 0 ? t('authGate.resendCooldown', { s: cooldown }) : t('authGate.resendCode')}
                </button>
              </div>

              <p className="auth-gate__hint">
                <button
                  type="button"
                  onClick={backToLogin}
                  disabled={busy}
                  style={{ background: 'none', border: 'none', color: 'inherit', font: 'inherit', textDecoration: 'underline', cursor: 'pointer', padding: 0 }}
                >
                  {t('authGate.backToLogin')}
                </button>
              </p>
            </div>
          </>
        ) : (
          <>
            <p className="auth-gate__lead">
              {isRegister ? t('authGate.leadRegister') : t('authGate.leadLogin')}
            </p>

            <div className="auth-gate__form">
              <label className="auth-gate__field">
                <span className="auth-gate__label">{t('authGate.labelEmail')}</span>
                <input
                  className="auth-gate__input"
                  type="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={254}
                  placeholder="you@example.com"
                  value={email}
                  disabled={busy}
                  onChange={(e) => { setEmail(e.target.value); setError(''); }}
                  onKeyDown={handleKeyDown}
                  autoFocus
                />
              </label>

              <label className="auth-gate__field">
                <span className="auth-gate__label">{t('authGate.labelPassword')}</span>
                <div className="auth-gate__password-wrap">
                  <input
                    className="auth-gate__input"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={isRegister ? 'new-password' : 'current-password'}
                    placeholder={t('authGate.phPassword')}
                    value={password}
                    disabled={busy}
                    onChange={(e) => { setPassword(e.target.value); setError(''); }}
                    onKeyDown={handleKeyDown}
                  />
                  <button
                    type="button"
                    className="auth-gate__reveal"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label={showPassword ? t('authGate.ariaHidePassword') : t('authGate.ariaShowPassword')}
                    tabIndex={-1}
                  >
                    {showPassword ? '🙈' : '👁'}
                  </button>
                </div>
              </label>

              {error && <p className="auth-gate__error" role="alert">{error}</p>}

              <label className="auth-gate__remember" style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                <input type="checkbox" checked={remember} disabled={busy} onChange={(e) => setRemember(e.target.checked)} />
                <span className="auth-gate__label" style={{ margin: 0 }}>{t('authGate.rememberMe')}</span>
              </label>

              <div className="auth-gate__actions">
                <button
                  type="button"
                  className="auth-gate__btn auth-gate__btn--primary"
                  onClick={submit}
                  disabled={busy}
                >
                  {busy
                    ? (isRegister ? t('authGate.busyRegister') : t('authGate.busyLogin'))
                    : (isRegister ? t('authGate.register') : t('authGate.login'))}
                </button>
                <button
                  type="button"
                  className="auth-gate__btn auth-gate__btn--secondary"
                  onClick={toggleMode}
                  disabled={busy}
                >
                  {isRegister ? t('authGate.login') : t('authGate.register')}
                </button>
              </div>

              {!isRegister && (
                <p className="auth-gate__hint">
                  <button
                    type="button"
                    onClick={requestReset}
                    disabled={busy}
                    style={{ background: 'none', border: 'none', color: 'inherit', font: 'inherit', textDecoration: 'underline', cursor: 'pointer', padding: 0 }}
                  >
                    {t('authGate.forgotPassword')}
                  </button>
                </p>
              )}

              <p className="auth-gate__hint">
                {isRegister ? t('authGate.hintHaveAccount') : t('authGate.hintNewPlayer')}
              </p>

              <div className="auth-gate__actions">
                <button
                  type="button"
                  className="auth-gate__btn auth-gate__btn--secondary"
                  onClick={playAsGuest}
                  disabled={busy}
                >
                  {busy ? t('authGate.guestBusy') : t('authGate.playAsGuest')}
                </button>
              </div>
              <p className="auth-gate__hint">
                {t('authGate.guestHint')}
              </p>
            </div>
          </>
        )}
      </div>
      <footer className="auth-gate__legal">
        <a href="/about" target="_blank" rel="noopener">About</a>
        <span aria-hidden="true">·</span>
        <a href="/privacy" target="_blank" rel="noopener">Privacy</a>
        <span aria-hidden="true">·</span>
        <a href="/terms" target="_blank" rel="noopener">Terms</a>
        <span aria-hidden="true">·</span>
        <a href="https://t.me/ageofblood_game" target="_blank" rel="noopener">Telegram</a>
      </footer>
    </div>
  );
}
