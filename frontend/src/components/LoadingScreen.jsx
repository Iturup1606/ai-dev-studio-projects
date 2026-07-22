import React from 'react';
import { useI18n } from '../i18n';
import { APP_VERSION } from '../app/appConstants';
import { LOAD_RETRY_MAX } from '../hooks/useGameLoader';

// Экран загрузки/ошибки начальной сессии — перенесён как есть.
export default function LoadingScreen(props) {
  const { bootHasSession, error, errorId, lordNick, retryLoad, retryState } = props;
  const { t } = useI18n();
  return (
    <div className="loading-screen">
      <img className="loading-screen__bg" src="/images/ui/loading-background.webp" alt="" />
      <div className="loading-screen__panel">
        <div className="ls-sword">⚔️</div>
        {/* Before the account is resolved we must NOT render the hub of whatever
            guest id the browser cached (Rut). While a session token is present we
            are verifying which account it belongs to (Afina) — say so plainly. */}
        <p className="ls-text">
          {!error && bootHasSession
            ? t('loading.checkingSession')
            : t('loading.castle', { name: lordNick || t('loading.warriorFallback') })}
        </p>
        <p className="loading-screen__version">{t('loading.version', { version: APP_VERSION })}</p>
        {error && (
          <>
            {/* Production never sees the raw error or the dev hint: a player can do
                nothing with "cd backend && node server.js". Show one plain message,
                a retry, and an id they can quote to support. */}
            <p className="loading-screen__error">
              {import.meta.env.PROD
                ? t('loading.errConnect')
                : (typeof error === 'string' ? error : error?.message)}
            </p>
            {!import.meta.env.PROD && (
              <p className="loading-screen__hint">{t('loading.errHintPre')} <code>cd backend && node server.js</code></p>
            )}
            {retryState.busy ? (
              <p className="loading-screen__hint">
                {t('loading.errRetrying', { n: retryState.attempt, total: LOAD_RETRY_MAX })}
              </p>
            ) : (
              <button type="button" className="btn btn-gold loading-screen__retry" onClick={retryLoad}>
                {t('common.retry')}
              </button>
            )}
            {errorId && <p className="loading-screen__hint">{t('loading.errId', { id: errorId })}</p>}
          </>
        )}
        {!error && (
          <div className="ls-emblem" aria-hidden="true">
            <svg viewBox="0 0 66 66" width="66" height="66">
              <defs>
                <linearGradient id="lsDropGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#b02525" />
                  <stop offset="1" stopColor="#7a1f1f" />
                </linearGradient>
              </defs>
              <circle className="ls-emblem__ring" cx="33" cy="33" r="27" fill="none"
                stroke="#7a1f1f" strokeWidth="2.5" strokeDasharray="9 7" strokeLinecap="round" />
              <circle className="ls-emblem__ring-accent" cx="33" cy="33" r="27" fill="none"
                stroke="#c9a24b" strokeWidth="2.5" strokeDasharray="4 166" strokeLinecap="round" />
              <g className="ls-emblem__drop">
                <path d="M33 13 L37.5 19 L33 25 L28.5 19 Z" fill="url(#lsDropGrad)" />
                <path d="M33 28 C33 28 25.5 35 25.5 40 C25.5 44.4 28.9 48 33 48 C37.1 48 40.5 44.4 40.5 40 C40.5 35 33 28 33 28 Z" fill="url(#lsDropGrad)" />
              </g>
            </svg>
          </div>
        )}
      </div>
    </div>
  );
}
