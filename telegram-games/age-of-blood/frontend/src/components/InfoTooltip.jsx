import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { FALLBACK_LINES, getTooltip, getTooltipOrFallback } from '../data/tooltips';
import './InfoTooltip.css';

const InfoContext = createContext(null);

function renderLines(lines) {
  return lines.map((line, i) => <p key={i}>{line}</p>);
}

function InfoModal({ state, onClose }) {
  useEffect(() => {
    if (!state) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [state, onClose]);

  if (!state) return null;

  const body = state.reactContent
    ? state.reactContent
    : renderLines(state.lines || FALLBACK_LINES);

  return createPortal(
    <div className="info-modal-overlay" onClick={onClose} role="presentation">
      <div
        className="info-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="info-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" className="info-modal__close" onClick={onClose} aria-label="Закрыть">
          ✕
        </button>
        <h3 id="info-modal-title" className="info-modal__title">
          {state.title}
        </h3>
        <div className="info-modal__body">{body}</div>
        <button type="button" className="btn btn-gold info-modal__done" onClick={onClose}>
          Закрыть
        </button>
      </div>
    </div>,
    document.body,
  );
}

export function InfoProvider({ children }) {
  const [state, setState] = useState(null);

  const closeInfo = useCallback(() => setState(null), []);

  const openInfo = useCallback((payload = {}) => {
    const { helpId, title, reactContent, lines } = payload;
    const entry = helpId && !reactContent && !lines ? getTooltipOrFallback(helpId) : (helpId ? getTooltip(helpId) : null);
    const hasCustomBody = Boolean(reactContent || lines);

    setState({
      title: title || entry?.title || 'Справка',
      lines: hasCustomBody
        ? (reactContent ? null : (lines || [...FALLBACK_LINES]))
        : (entry?.lines || [...FALLBACK_LINES]),
      reactContent: reactContent || null,
      helpId: helpId || null,
    });
  }, []);

  const value = useMemo(() => ({ openInfo, closeInfo }), [openInfo, closeInfo]);

  return (
    <InfoContext.Provider value={value}>
      {children}
      <InfoModal state={state} onClose={closeInfo} />
    </InfoContext.Provider>
  );
}

export function useInfo() {
  const ctx = useContext(InfoContext);
  if (!ctx) {
    throw new Error('useInfo must be used within InfoProvider');
  }
  return ctx;
}

/** Кнопка «?» — открывает единый popup. helpId из tooltips.js или свой children. */
export function HelpButton({ helpId, title, children, className = '' }) {
  const { openInfo } = useInfo();

  const handleClick = useCallback(
    (e) => {
      e.stopPropagation();
      e.preventDefault();
      openInfo({ helpId, title, reactContent: children || null });
    },
    [helpId, title, children, openInfo],
  );

  return (
    <button
      type="button"
      className={`help-btn info-help-btn ${className}`.trim()}
      onClick={handleClick}
      aria-label={title ? `Справка: ${title}` : 'Справка'}
    >
      ?
    </button>
  );
}

/** Компактная кнопка подсказки рядом с элементом UI. */
export function InfoTip({ helpId, title, className = '', size = 'sm' }) {
  const { openInfo } = useInfo();

  if (!helpId && !title) return null;

  const handleClick = (e) => {
    e.stopPropagation();
    e.preventDefault();
    openInfo({ helpId, title });
  };

  return (
    <button
      type="button"
      className={`info-tip-btn info-tip-btn--${size} ${className}`.trim()}
      onClick={handleClick}
      aria-label={title || 'Подсказка'}
    >
      ?
    </button>
  );
}

/** Кликабельная обёртка — открывает описание по helpId. */
export function InfoTrigger({ helpId, title, className = '', children, as = 'button' }) {
  const { openInfo } = useInfo();
  const Tag = as;

  const handleClick = (e) => {
    e.stopPropagation();
    openInfo({ helpId, title });
  };

  if (as === 'button') {
    return (
      <button type="button" className={className} onClick={handleClick}>
        {children}
      </button>
    );
  }

  return (
    <Tag className={className} onClick={handleClick} role="button" tabIndex={0}>
      {children}
    </Tag>
  );
}
