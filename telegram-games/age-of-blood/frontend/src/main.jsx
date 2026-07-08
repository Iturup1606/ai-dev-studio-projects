import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import { InfoProvider } from './components/InfoTooltip.jsx';
import { I18nProvider, detectDefaultLocale } from './i18n';
import { getTelegramProfile } from './platform';
import '@fontsource-variable/manrope';
import '@fontsource/cinzel/500.css';
import '@fontsource/cinzel/700.css';
import '@fontsource/cinzel/900.css';
import './index.css';
import './components/HeroPortrait.css';

const tgProfile = getTelegramProfile();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <I18nProvider initialLocale={detectDefaultLocale(tgProfile.language_code)}>
      <InfoProvider>
        <App />
      </InfoProvider>
    </I18nProvider>
  </React.StrictMode>
);
