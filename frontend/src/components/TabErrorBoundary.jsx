import React from 'react';
import GameButton from './GameButton';
import { reportTabCrash } from '../utils/crashReport';

// Per-tab error boundary: крах одной вкладки не уносит всё приложение.
// Использование: <TabErrorBoundary key={activeTab} t={t} onHome={...}> —
// key по вкладке сбрасывает состояние ошибки при смене раздела.
export default class TabErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('[TabErrorBoundary]', error, info?.componentStack);
    // Отчёт на сервер: без него краш у игрока виден только на его скриншоте.
    // Падение самой отправки игнорируем — экран ошибки должен показаться в
    // любом случае.
    reportTabCrash({ tab: this.props.tab, error, info }).catch(() => {});
  }

  handleReset = () => {
    this.setState({ error: null });
    this.props.onHome?.();
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    const { t } = this.props;
    return (
      <div className="tab-error" role="alert">
        <div className="tab-error-card">
          <h3 className="tab-error-card__title">{t('tabError.title')}</h3>
          <p className="tab-error-card__text">{t('tabError.text')}</p>
          <GameButton type="button" className="btn btn-gold" onClick={this.handleReset}>
            {t('common.backHome')}
          </GameButton>
        </div>
      </div>
    );
  }
}
