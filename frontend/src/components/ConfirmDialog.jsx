import React, { createContext, useContext, useState, useCallback, useRef } from 'react';
import { useI18n } from '../i18n';

/**
 * Global confirmation dialog for irreversible actions (sell gear, destroy card,
 * spend diamonds, fuse). `const confirm = useConfirm(); if (await confirm({...})) …`.
 * Returns a promise<boolean>. Reuses the .sheet-overlay/.sheet CSS.
 */
const ConfirmContext = createContext(null);

export function ConfirmProvider({ children }) {
  const { t } = useI18n();
  const [state, setState] = useState(null);
  const resolver = useRef(null);

  const confirm = useCallback((opts = {}) => new Promise((resolve) => {
    resolver.current = resolve;
    setState({
      title: opts.title || '',
      message: opts.message || '',
      confirmLabel: opts.confirmLabel || null,
      danger: opts.danger !== false,
    });
  }), []);

  const close = useCallback((result) => {
    setState(null);
    if (resolver.current) { resolver.current(result); resolver.current = null; }
  }, []);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {state && (
        <div className="sheet-overlay" onClick={() => close(false)}>
          <div className="sheet confirm-sheet" onClick={(e) => e.stopPropagation()}>
            {state.title && <h3 className="confirm-sheet__title">{state.title}</h3>}
            {state.message && <p className="confirm-sheet__msg">{state.message}</p>}
            <div className="confirm-sheet__actions">
              <button type="button" className="btn btn-ghost confirm-sheet__cancel" onClick={() => close(false)}>
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className={`btn confirm-sheet__ok${state.danger ? ' confirm-sheet__ok--danger' : ''}`}
                onClick={() => close(true)}
                autoFocus
              >
                {state.confirmLabel || t('common.apply')}
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}

/** Returns confirm(opts) → Promise<boolean>. Outside a provider it resolves true (no-op guard). */
export function useConfirm() {
  return useContext(ConfirmContext) || (() => Promise.resolve(true));
}
