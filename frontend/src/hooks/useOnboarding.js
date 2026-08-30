import { useCallback, useMemo } from 'react';
import { trackGameEvent } from '../utils/gameAnalytics';
import { ONBOARDING_STORAGE_KEY } from '../constants/onboarding';
import { api } from '../utils/api.js';
import { computeProgressGoals } from '../utils/progressGoals';

// Онбординг-логика GameApp — перенесена как есть.
export function useOnboarding(ctx) {
  const { activeSquad, navigate, onboardingStartedRef, onboardingStep, setBattleMode, setOnboardingStep, setShowOnboarding, setUser, t, user, userId } = ctx;

  const finishOnboarding = useCallback((completed = true) => {
    if (completed) trackGameEvent(userId, 'onboarding_complete', { step: onboardingStep });
    // Приватный режим / disabled storage: онбординг просто не запомнится.
    try { localStorage.setItem(ONBOARDING_STORAGE_KEY, 'done'); } catch { /* ignore */ }
    setShowOnboarding(false);
    onboardingStartedRef.current = false;
  }, [onboardingStep, userId]);

  const advanceTutorialServer = useCallback(async () => {
    try {
      const data = await api('/api/tutorial/advance', { userId });
      if (data.user) setUser(data.user);
    } catch { /* onboarding must never block gameplay */ }
  }, [userId]);

  const handleOnboardingNext = useCallback(() => {
    if (onboardingStep !== 0) return;
    navigate('battle');
    setBattleMode('monsters');
    setOnboardingStep(1);
    advanceTutorialServer();
  }, [onboardingStep, navigate, advanceTutorialServer]);

  const handleOnboardingSkip = useCallback(() => {
    trackGameEvent(userId, 'onboarding_skip', { step: onboardingStep });
    api('/api/tutorial/skip', { userId }).then((data) => data.user && setUser(data.user)).catch(() => {});
    finishOnboarding(false);
  }, [finishOnboarding, onboardingStep, userId]);

  const onboardingEligible = useMemo(() => {
    if (!user) return false;
    // Приватный режим / disabled storage: читаем как будто ключа нет.
    try {
      if (localStorage.getItem(ONBOARDING_STORAGE_KEY) === 'done') return false;
    } catch { /* ignore */ }
    if (user.tutorialStep === -1 || user.tutorialStep >= 4) return false;
    if (user.tutorialStep > 0 && user.tutorialStep < 4) return true;
    return (user.pveTier || 0) === 0 && (user.wins || 0) === 0;
  }, [user]);

  const progressGoals = useMemo(() => {
    if (!user) return null;
    return computeProgressGoals({ user, activeSquad, t });
  }, [user, activeSquad, t]);
  return { finishOnboarding, advanceTutorialServer, handleOnboardingNext, handleOnboardingSkip, onboardingEligible, progressGoals };
}
