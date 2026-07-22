import React, { useState } from 'react';
import { api, setSessionToken } from '../utils/api.js';
import { setCanonicalUserId } from '../platform';
import { useI18n } from '../i18n';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_MIN = 6;

/**
 * Guest → email/password migration. Same account, same id, same progress — the guest
 * simply adds a login so it survives device loss and works on other devices. Nothing
 * is merged or matched by wallet.
 *
 * @param {(user:object)=>void} onUpgraded called with the now-registered user.
 */
export default function AccountUpgrade({ onUpgraded }) {
  const { t } = useI18n();
  const [step, setStep] = useState('form'); // 'form' | 'verify'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function attach() {
    if (busy) return;
    const e = email.trim().toLowerCase();
    if (!EMAIL_RE.test(e)) { setError(t('wallet.upgrade.badEmail')); return; }
    if (password.length < PASSWORD_MIN) { setError(t('wallet.upgrade.badPassword')); return; }
    setError(''); setBusy(true);
    try {
      const data = await api('/api/auth/attach-credentials', { email: e, password });
      if (data?.pendingVerification) {
        setDevCode(data.devCode || '');
        setCode(data.devCode || '');
        setStep('verify');
      } else {
        setError(t('wallet.upgrade.error'));
      }
    } catch (err) {
      setError(err?.meta?.error || err?.message || t('wallet.upgrade.error'));
    } finally { setBusy(false); }
  }

  async function verify() {
    if (busy) return;
    const c = code.trim();
    if (!/^\d{6}$/.test(c)) { setError(t('wallet.upgrade.badCode')); return; }
    setError(''); setBusy(true);
    try {
      const data = await api('/api/auth/verify', { email: email.trim().toLowerCase(), code: c });
      if (!data?.sessionToken || !data?.userId) throw new Error('bad response');
      setSessionToken(data.sessionToken);       // keep this device logged in
      setCanonicalUserId(data.userId);
      if (onUpgraded) onUpgraded(data.user);
    } catch (err) {
      setError(err?.meta?.error || err?.message || t('wallet.upgrade.error'));
    } finally { setBusy(false); }
  }

  return (
    <div className="wallet-card wallet-card--pending">
      <p className="wallet-card__title">🔒 {t('wallet.upgrade.title')}</p>
      <p className="wallet-card__hint">{t('wallet.upgrade.hint')}</p>
      {step === 'form' ? (
        <div className="wallet-card__actions" style={{ flexDirection: 'column', gap: 8 }}>
          <input className="auth-gate__input" style={{ padding: 10, borderRadius: 8, border: "1px solid rgba(255,255,255,0.2)", background: "rgba(0,0,0,0.3)", color: "inherit" }} type="email" autoComplete="email" placeholder={t('wallet.upgrade.emailPlaceholder')}
            value={email} disabled={busy} onChange={(e) => { setEmail(e.target.value); setError(''); }} />
          <input className="auth-gate__input" style={{ padding: 10, borderRadius: 8, border: "1px solid rgba(255,255,255,0.2)", background: "rgba(0,0,0,0.3)", color: "inherit" }} type="password" autoComplete="new-password" placeholder={t('wallet.upgrade.passwordPlaceholder')}
            value={password} disabled={busy} onChange={(e) => { setPassword(e.target.value); setError(''); }} />
          {error && <p className="wallet-card__err">{error}</p>}
          <button type="button" className="wallet-btn wallet-btn--primary wallet-btn--lg" onClick={attach} disabled={busy}>
            {busy ? t('wallet.upgrade.working') : t('wallet.upgrade.submit')}
          </button>
        </div>
      ) : (
        <div className="wallet-card__actions" style={{ flexDirection: 'column', gap: 8 }}>
          <input className="auth-gate__input" style={{ padding: 10, borderRadius: 8, border: "1px solid rgba(255,255,255,0.2)", background: "rgba(0,0,0,0.3)", color: "inherit", letterSpacing: 4, textAlign: "center" }} type="text" inputMode="numeric" maxLength={6} placeholder="000000"
            value={code} disabled={busy} onChange={(e) => { setCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setError(''); }} />
          {devCode && <p className="wallet-card__hint">{t('wallet.upgrade.devCode', { code: devCode })}</p>}
          {error && <p className="wallet-card__err">{error}</p>}
          <button type="button" className="wallet-btn wallet-btn--primary wallet-btn--lg" onClick={verify} disabled={busy}>
            {busy ? t('wallet.upgrade.working') : t('wallet.upgrade.verify')}
          </button>
        </div>
      )}
    </div>
  );
}
