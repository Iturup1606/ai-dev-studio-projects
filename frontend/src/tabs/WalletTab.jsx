import React, { useState } from 'react';
import TabTitleRow from '../components/TabTitleRow';
import Web3TokenPanel from '../components/Web3TokenPanel';
import { catalogAsset } from '../utils/imageAssets';
import { useWallet } from '../context/WalletContext';
import { api } from '../utils/api';
import { resetLocalSession } from '../utils/resetSession';
import { logoutAccount } from '../utils/logout';
import { hasInjectedWallet, isMobileDevice, isInPhantomBrowser, openInPhantom, explorerAddressUrl } from '../utils/solanaWallet';
import { useI18n } from '../i18n';
import './WalletTab.css';

const SIGN_TIMEOUT_MS = 90 * 1000; // mobile sign prompt may never return — bail out.
const PROVIDER_LABEL = { phantom: 'Phantom', backpack: 'Backpack', solflare: 'Solflare' };
const PROVIDER_ICON = { phantom: '👻', backpack: '🎒', solflare: '🔥' };

/**
 * @param {boolean} [embedded] — кошелёк открыт вкладкой Базара (1.9.89).
 *        Тогда своя шапка и внешние отступы не нужны: заголовок уже есть,
 *        а второй съедал бы пол-экрана на телефоне.
 */
export default function WalletTab({ userId, user, solana, onUserUpdate, embedded = false }) {
  const { t } = useI18n();
  const w = useWallet();
  const heroArt = catalogAsset('wallet', 'vaultHero');
  const [showFull, setShowFull] = useState(false);
  const [copied, setCopied] = useState(false);
  const [binding, setBinding] = useState(false);
  const [bindError, setBindError] = useState('');

  const nick = user?.firstName || user?.displayName || t('common.lord');
  const bound = user?.boundWallet || null;
  const availableProviders = w.walletProviders.filter((p) => w.providers.some((x) => x.id === p.id));
  const connectedMatchesBound = w.connected && bound && bound.address === w.walletAddress;

  async function copyAddress() {
    try { await navigator.clipboard.writeText(w.walletAddress); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* ignore */ }
  }

  async function confirmBinding() {
    if (!w.walletAddress || binding) return;
    setBinding(true); setBindError('');
    try {
      const ts = Date.now();
      const message = ['Age of Blood wallet bind', `game: ${userId}`, `ts: ${ts}`].join('\n');
      // On mobile the Phantom sign prompt can never return (user leaves the app,
      // deep-link doesn't come back). Race it against a timeout so the promise
      // ALWAYS settles and the button never sticks on "Подтверждаем…".
      const signature = await Promise.race([
        w.signMessage(message),
        new Promise((_, reject) => setTimeout(() => {
          const err = new Error(t('wallet.bindTimeout'));
          err.meta = { code: 'SIGN_TIMEOUT' };
          reject(err);
        }, SIGN_TIMEOUT_MS)),
      ]);
      // Send ONLY the signed proof. Player id comes from the session; address is
      // verified by signature, not trusted. No server-computed fields.
      const res = await api('/api/wallet/bind', { walletAddress: w.walletAddress, providerId: w.providerId, signature, timestamp: ts });
      // Integrity: the wallet binds ONLY to the already-open account. If the server
      // resolved a different player, the session changed under us — stop, never
      // silently switch profiles.
      if (res.user && res.user.id && res.user.id !== userId) {
        setBindError(t('wallet.securityMismatch'));
        return;
      }
      if (res.user && onUserUpdate) onUserUpdate(res.user); // status → confirmed, no reload
    } catch (e) {
      const code = e?.meta?.code;
      const msg = e?.meta?.error || e?.message || t('wallet.bindError');
      setBindError(code ? `${msg} (${code})` : msg);
    } finally {
      setBinding(false); // ALWAYS clear loading, on every path.
    }
  }

  async function unbind() {
    try { const res = await api('/api/wallet/unbind', { userId }); if (res.user && onUserUpdate) onUserUpdate(res.user); } catch { /* ignore */ }
    await w.disconnect();
  }

  async function resetSession() {
    if (!window.confirm(t('wallet.resetWarn'))) return;
    try { await w.disconnect(); } catch { /* ignore */ }
    await resetLocalSession({ userId });
    // Clean login screen, no old playerId, no auto-reconnect of the old wallet.
    window.location.replace('/');
  }

  async function logout() {
    if (!window.confirm(t('wallet.logoutConfirm'))) return;
    try { await w.disconnect(); } catch { /* ignore */ }
    await logoutAccount(); // revoke server session + clear local token (progress kept)
    window.location.replace('/'); // → login screen
  }

  return (
    <div className={embedded ? 'wallet-embedded' : 'tab-content tab-content--wallet'}>
      {!embedded && <TabTitleRow title={t('wallet.title')} />}
      {heroArt && <img className="wallet-tab__hero" src={heroArt} alt="" onError={(e) => { e.currentTarget.style.display = 'none'; }} />}

      {/* Account switched in the wallet — never auto-bind; ask what to do. */}
      {w.accountChanged && (
        <div className="wallet-card wallet-card--warn">
          <p className="wallet-card__title">⚠ {t('wallet.accountChangedTitle')}</p>
          <div className="wallet-card__row"><span>{t('wallet.wasAddress')}</span><b>{w.shorten(w.accountChanged.oldAddress)}</b></div>
          <div className="wallet-card__row"><span>{t('wallet.nowAddress')}</span><b>{w.accountChanged.newAddress ? w.shorten(w.accountChanged.newAddress) : '—'}</b></div>
          <div className="wallet-card__actions">
            {w.accountChanged.newAddress && <button className="wallet-btn wallet-btn--primary" onClick={w.acceptAccountChange}>{t('wallet.useNew')}</button>}
            <button className="wallet-btn" onClick={w.dismissAccountChange}>{t('wallet.back')}</button>
            <button className="wallet-btn wallet-btn--danger" onClick={unbind}>{t('wallet.disconnect')}</button>
          </div>
        </div>
      )}

      {!w.connected ? (
        availableProviders.length > 0 ? (
          <div className="wallet-card">
            <p className="wallet-card__title">{t('wallet.notConnected')}</p>
            <p className="wallet-card__hint">{t('wallet.connectHint')}</p>
            <div className="wallet-card__providers">
              {availableProviders.map((p) => (
                <button key={p.id} className="wallet-btn wallet-btn--provider" disabled={w.busy} onClick={() => w.connect(p.id)}>
                  {PROVIDER_ICON[p.id]} {PROVIDER_LABEL[p.id]}
                </button>
              ))}
            </div>
          </div>
        ) : (isMobileDevice() && !hasInjectedWallet() && !isInPhantomBrowser()) ? (
          <div className="wallet-card">
            <p className="wallet-card__title">{t('wallet.notConnected')}</p>
            <p className="wallet-card__hint">{t('wallet.openInPhantomHint')}</p>
            <button className="wallet-btn wallet-btn--primary wallet-btn--lg" onClick={() => openInPhantom(window.location.href)}>
              👻 {t('wallet.openInPhantom')}
            </button>
          </div>
        ) : (
          <div className="wallet-card"><p className="wallet-card__hint">{t('wallet.connectHint')}</p></div>
        )
      ) : (
        <div className={`wallet-card ${connectedMatchesBound ? 'wallet-card--ok' : 'wallet-card--pending'}`}>
          <div className="wallet-card__head">
            <span className="wallet-card__provider">{PROVIDER_ICON[w.providerId] || '🔗'} {PROVIDER_LABEL[w.providerId] || w.providerId}</span>
            <span className={`wallet-card__status ${connectedMatchesBound ? 'is-ok' : 'is-pending'}`}>
              {connectedMatchesBound ? t('wallet.statusConfirmed') : t('wallet.statusUnconfirmed')}
            </span>
          </div>

          <button className="wallet-card__addr" type="button" onClick={() => setShowFull((v) => !v)} title={t('wallet.tapToReveal')}>
            {showFull ? w.walletAddress : w.shorten(w.walletAddress)}
          </button>

          <div className="wallet-card__row"><span>{t('wallet.gameId')}</span><b>{userId}</b></div>
          <div className="wallet-card__row"><span>{t('wallet.nick')}</span><b>{nick}</b></div>

          {!connectedMatchesBound && (
            <div className="wallet-card__bind">
              <p className="wallet-card__hint">
                {bound && bound.address !== w.walletAddress ? t('wallet.boundDiffers', { addr: w.shorten(bound.address) }) : t('wallet.confirmBindHint')}
              </p>
              {bindError && <p className="wallet-card__err">{bindError}</p>}
              <button className="wallet-btn wallet-btn--primary wallet-btn--lg" disabled={binding} onClick={confirmBinding}>
                {binding ? t('wallet.binding') : t('wallet.confirmBind')}
              </button>
            </div>
          )}

          <div className="wallet-card__actions">
            <button className="wallet-btn" onClick={copyAddress}>{copied ? t('wallet.copied') : t('wallet.copy')}</button>
            <a className="wallet-btn" href={explorerAddressUrl(w.walletAddress)} target="_blank" rel="noopener noreferrer">{t('wallet.open')}</a>
            <button className="wallet-btn" disabled={w.busy} onClick={() => w.connect(w.providerId || 'phantom')}>{t('wallet.change')}</button>
            <button className="wallet-btn wallet-btn--danger" onClick={unbind}>{t('wallet.disconnect')}</button>
          </div>
        </div>
      )}

      {/* Log out / switch account — ends the server session, keeps progress + purchases. */}
      <div className="wallet-reset">
        <p className="wallet-reset__hint">{t('wallet.logoutHint')}</p>
        <button type="button" className="wallet-btn wallet-btn--lg" onClick={logout}>
          {t('wallet.logout')}
        </button>
      </div>

      {/* Reset this device's local session + wallet (does not touch account data). */}
      <div className="wallet-reset">
        <p className="wallet-reset__hint">{t('wallet.resetHint')}</p>
        <button type="button" className="wallet-btn wallet-btn--danger wallet-btn--lg" onClick={resetSession}>
          {t('wallet.resetSession')}
        </button>
      </div>

      {/* BLOOD token — separate, still in development. */}
      <div className="wallet-tab__blood">
        <p className="wallet-tab__blood-tag">{t('wallet.bloodSoon')}</p>
        <Web3TokenPanel userId={userId} solana={solana} onUserUpdate={onUserUpdate} embedded />
      </div>
    </div>
  );
}
