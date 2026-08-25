// @solana/web3.js and @solana/spl-token expect Node's global `Buffer` in the
// browser (transaction serialization, PublicKey.toBuffer, base64). Provide it
// once here, before any Solana module is dynamically imported by the shop flow.
import { Buffer } from 'buffer';
globalThis.Buffer ??= Buffer;

import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import { InfoProvider } from './components/InfoTooltip.jsx';
import { ConfirmProvider } from './components/ConfirmDialog.jsx';
import { WalletProvider } from './context/WalletContext.jsx';
import { I18nProvider, detectDefaultLocale } from './i18n';
import { getTelegramProfile } from './platform';
import { installChunkReloadGuard, installServiceWorkerReloadGuard } from './utils/chunkReload';
import '@fontsource-variable/manrope';
import './index.css';
import './components/HeroPortrait.css';

// Ловим сбой загрузки lazy-чанка (старый кеш после редеплоя) → один мягкий релоуд.
installChunkReloadGuard();
// Новый service worker забрал управление посреди сессии → тоже мягкий релоуд:
// иначе страница остаётся со старым index.html и чужим precache (чёрный экран).
installServiceWorkerReloadGuard();

// Cinzel — display font only; load after first paint to shorten critical path.
if (typeof window !== 'undefined') {
  const loadCinzel = () => {
    import('@fontsource/cinzel/500.css');
    import('@fontsource/cinzel/700.css');
    import('@fontsource/cinzel/900.css');
  };
  if ('requestIdleCallback' in window) {
    requestIdleCallback(loadCinzel, { timeout: 2500 });
  } else {
    setTimeout(loadCinzel, 120);
  }
}

const tgProfile = getTelegramProfile();

// Стенд экрана для визуальной сверки с макетом: /?stand=alliance.
// Только в dev — в прод-сборке ветка вырезается сборщиком (import.meta.env.DEV).
const devStand = import.meta.env.DEV ? new URLSearchParams(location.search).get('stand') : null;
if (devStand === 'alliance') {
  import('./dev/AllianceStand.jsx').then(({ default: Stand }) => {
    ReactDOM.createRoot(document.getElementById('root')).render(<Stand />);
  });
} else if (devStand === 'pass') {
  import('./dev/SeasonPassStand.jsx').then(({ default: Stand }) => {
    ReactDOM.createRoot(document.getElementById('root')).render(<Stand />);
  });
} else if (devStand === 'rating') {
  import('./dev/RatingStand.jsx').then(({ default: Stand }) => {
    ReactDOM.createRoot(document.getElementById('root')).render(<Stand />);
  });
} else if (devStand === 'market') {
  import('./dev/MarketStand.jsx').then(({ default: Stand }) => {
    ReactDOM.createRoot(document.getElementById('root')).render(<Stand />);
  });
} else if (devStand === 'outcome') {
  import('./dev/BattleOutcomeStand.jsx').then(({ default: Stand }) => {
    ReactDOM.createRoot(document.getElementById('root')).render(<Stand />);
  });
} else if (devStand === 'pvp') {
  import('./dev/PvpHistoryStand.jsx').then(({ default: Stand }) => {
    ReactDOM.createRoot(document.getElementById('root')).render(<Stand />);
  });
} else if (devStand === 'dossier') {
  import('./dev/WorldBossDossierStand.jsx').then(({ default: Stand }) => {
    ReactDOM.createRoot(document.getElementById('root')).render(<Stand />);
  });
} else if (devStand === 'craft') {
  import('./dev/CraftAltarStand.jsx').then(({ default: Stand }) => {
    ReactDOM.createRoot(document.getElementById('root')).render(<Stand />);
  });
} else if (devStand === 'forge') {
  import('./dev/ForgeOwnerStand.jsx').then(({ default: Stand }) => {
    ReactDOM.createRoot(document.getElementById('root')).render(<Stand />);
  });
} else if (devStand === 'backpack') {
  import('./dev/BackpackStand.jsx').then(({ default: Stand }) => {
    ReactDOM.createRoot(document.getElementById('root')).render(<Stand />);
  });
} else {

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <I18nProvider initialLocale={detectDefaultLocale(tgProfile.language_code)}>
        <InfoProvider>
          <ConfirmProvider>
            <WalletProvider>
              <App />
            </WalletProvider>
          </ConfirmProvider>
        </InfoProvider>
      </I18nProvider>
    </ErrorBoundary>
  </React.StrictMode>
);
}
