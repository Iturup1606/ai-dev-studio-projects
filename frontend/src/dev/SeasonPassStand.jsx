import React from 'react';
import { I18nProvider } from '../i18n';
import { InfoProvider } from '../components/InfoTooltip';
import SeasonPassModal from '../components/SeasonPassModal';

/**
 * Стенд экрана пропуска для сверки с макетом (только dev, /?stand=pass).
 * Данные — как в превью пакета: 17 уровень, 280/400 XP, три доступные награды.
 */
const LEVELS = Array.from({ length: 40 }, (_, i) => {
  const level = i + 1;
  const cell = (reward, claimed, claimable) => ({ reward, claimed, claimable });
  const unlocked = level <= 17;
  const done = level < 17;
  if (level === 20) {
    return {
      level, unlocked,
      free: cell({ chest: 'rare' }, false, false),
      gold: cell({ gearChoice: 'epic' }, false, false),
      diamond: cell({ gearChoice: 'legendary' }, false, false),
    };
  }
  return {
    level, unlocked,
    free: cell({ gold: 10000 + level * 500 }, done, unlocked && !done),
    gold: cell({ gold: 25000 + level * 900, iron: level % 2 ? 10000 : 0 }, done, unlocked && !done),
    diamond: cell({ bloodRubies: 50, gold: 70000 }, done, unlocked && !done),
  };
});

const SEASON_PASS = {
  seasonPassId: 'sp_demo', seasonIndex: 3, currentDay: 12, totalDays: 30,
  startAt: Date.now() - 12 * 86400000, endAt: Date.now() + 18 * 86400000,
  msRemaining: 18 * 86400000 + 14 * 3600000,
  tier: 'free', goldOwned: false, diamondOwned: false, claimAllCost: 0,
  unclaimedCount: 3,
  xp: 6680, level: 17, maxLevel: 40, xpInLevel: 280, xpPerLevel: 400,
  xpSources: { dailyQuest: 50, dailyFive: 150, weeklyQuest: 250, seasonQuest: 500, worldBossWeekly: 250, allianceWeekly: 250 },
  diamondHeadStart: 8,
  bonus: { earned: 0, claimed: 0, availableToday: 0, maxPerSeason: 10, xpStep: 800 },
  resetPreview: { preserved: { heroes: [], purchasedCrystals: 0 } },
  levels: LEVELS, days: LEVELS,
};

const originalFetch = window.fetch;
window.fetch = async (url, opts) => {
  const u = String(url);
  const json = (data) => new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.includes('/api/season-pass/')) return json({ seasonPass: SEASON_PASS });
  if (u.includes('/api/real-shop/catalog')) {
    return json({ products: [
      { productId: 'season_pass_gold', priceUsd: 10, finalPriceUsd: 10 },
      { productId: 'season_pass_diamond', priceUsd: 30, finalPriceUsd: 30 },
    ] });
  }
  if (u.includes('/api/')) return json({});
  return originalFetch(url, opts);
};

export default function SeasonPassStand() {
  return (
    <I18nProvider initialLocale="ru">
      <InfoProvider>
        <SeasonPassModal userId="u1" resources={{ gold: 1250000, iron: 534000, bloodRubies: 6250, crystals: 900 }} onClose={() => {}} onUserUpdate={() => {}} navigate={() => {}} />
      </InfoProvider>
    </I18nProvider>
  );
}
