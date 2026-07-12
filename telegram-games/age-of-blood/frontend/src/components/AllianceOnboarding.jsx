import React, { useState, useEffect } from 'react';
import { useI18n } from '../i18n';

const STEPS = ['step1', 'step2', 'step3'];

export default function AllianceOnboarding({ userId, onDone }) {
  const { t } = useI18n();
  const [step, setStep] = useState(0);
  const [hidden, setHidden] = useState(false);
  const key = `aob_alliance_onboard_${userId}`;

  useEffect(() => {
    try {
      if (localStorage.getItem(key) === 'done') setHidden(true);
    } catch { /* ignore */ }
  }, [key]);

  function finish() {
    try { localStorage.setItem(key, 'done'); } catch { /* ignore */ }
    setHidden(true);
    onDone?.();
  }

  if (hidden) return null;

  const stepKey = STEPS[step];
  return (
    <div className="alliance-onboarding">
      <div className="alliance-onboarding__card">
        <p className="alliance-onboarding__step">{step + 1} / {STEPS.length}</p>
        <p>{t(`alliance.onboarding.${stepKey}`)}</p>
        <div className="alliance-onboarding__actions">
          <button type="button" className="alliance-onboarding__skip" onClick={finish}>
            {t('alliance.onboarding.skip')}
          </button>
          {step < STEPS.length - 1 ? (
            <button type="button" className="btn btn-gold btn-tiny" onClick={() => setStep(step + 1)}>
              {t('alliance.onboarding.next')} →
            </button>
          ) : (
            <button type="button" className="btn btn-gold btn-tiny" onClick={finish}>{t('alliance.onboarding.done')}</button>
          )}
        </div>
      </div>
    </div>
  );
}
