import React, { useState, useLayoutEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { ONBOARDING_STORAGE_KEY } from '../constants/onboarding';
import './OnboardingGuide.css';

const ONBOARDING_STEPS = [
  {
    target: '[data-testid="hub-squad-panel"]',
    stepLabel: 'Шаг 1 из 3',
    title: 'Твой отряд',
    hint: 'Три слота для героев в бою. Нажми на карточку, чтобы открыть список героев.',
  },
  {
    target: '[data-testid="hub-arena-btn"]',
    stepLabel: 'Шаг 2 из 3',
    title: 'Арена',
    hint: 'Зайди на Арену и сразись с монстрами — так ты получишь золото и опыт.',
  },
  {
    target: '[data-testid="altar-panel"]',
    stepLabel: 'Шаг 3 из 3',
    title: 'Алтарь',
    hint: 'На Алтаре можно призывать новых героев. Используй карты призыва!',
  },
];

export default function OnboardingGuide({ step, onNext, onSkip }) {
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

  const isLast = step >= ONBOARDING_STEPS.length - 1;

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
        <p className="tutorial-card__step">{config.stepLabel}</p>
        <h3 className="tutorial-card__title">{config.title}</h3>
        <p className="tutorial-card__hint">{config.hint}</p>
        <div className="tutorial-card__actions">
          <button type="button" className="btn btn-tiny" onClick={onSkip}>
            Пропустить
          </button>
          <button type="button" className="btn btn-gold btn-tiny" onClick={onNext}>
            {isLast ? 'Понятно!' : 'Далее'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
