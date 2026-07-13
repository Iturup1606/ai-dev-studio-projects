import React, { useState, useLayoutEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../i18n';
import './OnboardingGuide.css';

const ONBOARDING_STEPS = [
  {
    target: '[data-testid="hub-battle-cta"]',
    titleKey: 'onboarding.startTitle', hintKey: 'onboarding.startHint', actionKey: 'onboarding.startAction',
  },
  {
    target: '[data-testid="pve-fight"]',
    titleKey: 'onboarding.firstBattleTitle', hintKey: 'onboarding.firstBattleHint',
  },
  {
    target: '[data-testid="hero-levelup"]',
    titleKey: 'onboarding.upgradeTitle', hintKey: 'onboarding.upgradeHint',
  },
  {
    target: '[data-testid="pve-fight"]',
    titleKey: 'onboarding.secondBattleTitle', hintKey: 'onboarding.secondBattleHint',
  },
];

export default function OnboardingGuide({ step, onNext, onSkip }) {
  const { t } = useI18n();
  const [rect, setRect] = useState(null);
  const config = ONBOARDING_STEPS[step];

  const updateRect = useCallback(() => {
    if (!config) return;
    const el = document.querySelector(config.target);
    if (!el) {
      setRect(null);
      return;
    }
    const r = el.getBoundingClientRect();
    setRect({
      top: r.top - 4,
      left: r.left - 4,
      width: r.width + 8,
      height: r.height + 8,
    });
  }, [config]);

  useLayoutEffect(() => {
    if (!config) return undefined;

    updateRect();
    const t1 = setTimeout(updateRect, 100);
    const t2 = setTimeout(updateRect, 400);

    const highlighted = document.querySelector(config.target);
    if (highlighted) highlighted.setAttribute('data-tutorial', '');

    window.addEventListener('resize', updateRect);
    window.addEventListener('scroll', updateRect, true);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener('resize', updateRect);
      window.removeEventListener('scroll', updateRect, true);
      const el = document.querySelector(config.target);
      if (el) el.removeAttribute('data-tutorial');
    };
  }, [step, config, updateRect]);

  if (!config) return null;

  return createPortal(
    <div className="tutorial-overlay onboarding-guide" data-testid="onboarding-guide">
      {rect && (
        <div
          className="tutorial-spotlight"
          style={{
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
          }}
        />
      )}
      <div className="tutorial-card">
        <p className="tutorial-card__step">{t('onboarding.step', { current: step + 1, total: ONBOARDING_STEPS.length })}</p>
        <h3 className="tutorial-card__title">{t(config.titleKey)}</h3>
        <p className="tutorial-card__hint">{t(config.hintKey)}</p>
        <div className="tutorial-card__actions">
          <button type="button" className="btn btn-tiny" onClick={onSkip}>
            {t('common.skip')}
          </button>
          {config.actionKey ? (
            <button type="button" className="btn btn-gold btn-tiny" onClick={onNext}>{t(config.actionKey)}</button>
          ) : <span className="tutorial-card__required">{t('onboarding.actionRequired')}</span>}
        </div>
      </div>
    </div>,
    document.body,
  );
}
