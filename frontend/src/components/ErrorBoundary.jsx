import React from 'react';
import { LOCALES, LANG_STORAGE_KEY, getLoadedMessages } from '../i18n';

// ErrorBoundary рендерится ВЫШЕ I18nProvider (main.jsx), поэтому хук useI18n
// недоступен — читаем сохранённую локаль из localStorage и кэш УЖЕ загруженных
// словарей (ru/zh подгружаются лениво, статический импорт тянул бы их в main).
// Фолбэк — ru (если успел загрузиться), затем en — как у t().
function boundaryText(key) {
  let locale = 'en';
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    if (saved && LOCALES[saved]) locale = saved;
  } catch { /* ignore */ }
  const path = key.split('.');
  const pick = (obj) => path.reduce((acc, part) => (acc && acc[part] != null ? acc[part] : undefined), obj);
  return pick(getLoadedMessages(locale)) ?? pick(getLoadedMessages('ru')) ?? pick(getLoadedMessages('en')) ?? key;
}

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('[ErrorBoundary]', error, info?.componentStack);
  }

  handleReload = () => {
    window.location.reload();
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="error-boundary-screen" role="alert">
        <div className="error-boundary-card">
          <h1>{boundaryText('errorBoundary.title')}</h1>
          <p>{boundaryText('errorBoundary.text')}</p>
          <button type="button" className="btn btn-primary" onClick={this.handleReload}>
            {boundaryText('errorBoundary.reload')}
          </button>
        </div>
      </div>
    );
  }
}
