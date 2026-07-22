import React from 'react';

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
          <h1>Что-то пошло не так</h1>
          <p>Игра столкнулась с неожиданной ошибкой. Прогресс сохранён на сервере — обновите страницу.</p>
          <button type="button" className="btn btn-primary" onClick={this.handleReload}>
            Обновить игру
          </button>
        </div>
      </div>
    );
  }
}
