import React, { useCallback, useEffect, useRef, useState } from 'react';
import './GameButton.css';

/** Locks body scroll while overlays are open — restores on unmount. */
export function useBodyScrollLock(locked) {
  useEffect(() => {
    if (!locked) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [locked]);
}

/**
 * Touch-safe button with optional async busy lock and debounce.
 * Pass existing visual classes (btn, nav-btn, tab-back-btn, …) via className.
 */
export default function GameButton({
  variant = 'bare',
  disabled = false,
  loading = false,
  debounceMs = 0,
  className = '',
  children,
  onClick,
  type = 'button',
  ...rest
}) {
  const lockRef = useRef(false);
  const [asyncBusy, setAsyncBusy] = useState(false);
  const isBusy = loading || asyncBusy;
  const isDisabled = disabled || isBusy;

  const handleClick = useCallback(
    (e) => {
      if (isDisabled || !onClick) return;
      if (lockRef.current) {
        e.preventDefault();
        return;
      }

      const armDebounce = () => {
        if (debounceMs <= 0) return;
        lockRef.current = true;
        window.setTimeout(() => {
          lockRef.current = false;
        }, debounceMs);
      };

      try {
        const result = onClick(e);
        if (result != null && typeof result.then === 'function') {
          lockRef.current = true;
          setAsyncBusy(true);
          result.finally(() => {
            lockRef.current = false;
            setAsyncBusy(false);
          });
        } else {
          armDebounce();
        }
      } catch (err) {
        lockRef.current = false;
        setAsyncBusy(false);
        throw err;
      }
    },
    [onClick, isDisabled, debounceMs],
  );

  const classes = [
    'game-btn',
    variant !== 'bare' ? `game-btn--${variant}` : '',
    isBusy ? 'game-btn--loading' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type={type}
      className={classes}
      disabled={isDisabled}
      onClick={handleClick}
      aria-busy={isBusy || undefined}
      {...rest}
    >
      <span className="game-btn__inner">{children}</span>
    </button>
  );
}
