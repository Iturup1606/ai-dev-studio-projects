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
          <div className="ls-dots"><span /><span /><span /></div>
        )}
      </div>
    </div>
  );
}
