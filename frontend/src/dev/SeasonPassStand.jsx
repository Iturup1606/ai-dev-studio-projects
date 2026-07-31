import React from 'react';
import { I18nProvider } from '../i18n';
import { InfoProvider } from '../components/InfoTooltip';
import SeasonPassModal from '../components/SeasonPassModal';

/**
 * Стенд экрана пропуска для сверки с макетом (только dev, /?stand=pass).
 * Данные — как в превью пакета: идёт 17-й день сезона из 30.
 */
// Раскладка повторяет живую таблицу backend/season-pass-levels.js: один тип
// награды в день, вехи 1 / 15 / 30. Стенд нужен для сверки с макетом, поэтому
// важно, чтобы строки выглядели как в бою.
const ROTATION = [
  'crystals', 'gold', 'bloodRubies', 'wood', 'crystals', 'summonCards', 'gold', 'crystals', 'stone',
  'heroDust', 'bloodRubies', 'gold', 'summonCards', 'crystals', 'bloodRubies', 'wood', 'crystals',
  'iron', 'summonCards', 'gold', 'crystals', 'stone', 'bloodRubies', 'crystals', 'summonCards',
  'heroDust', 'bloodRubies',
];
const AMOUNT = {
  crystals: { free: 50, gold: 100, diamond: 150 },
  gold: { free: 87500, gold: 137500, diamond: 225000 },
  bloodRubies: { free: 50, gold: 100, diamond: 150 },
  wood: { free: 37500, gold: 72500, diamond: 140000 },
  stone: { free: 30000, gold: 60000, diamond: 120000 },
  iron: { free: 45000, gold: 85000, diamond: 190000 },
  heroDust: { free: 75, gold: 225, diamond: 300 },
  summonCards: { free: 1, gold: 1, diamond: 2 },
};
const MILESTONES = {
  1: { free: { heroChoice: 'rare' }, gold: { heroChoice: 'epic' }, diamond: { heroChoice: 'legendary' } },
  15: { free: { gear: 'rare' }, gold: { gearChoice: 'epic' }, diamond: { gearChoice: 'epic' } },
  30: {
    free: { heroChoice: 'rare', crystals: 100 },
    gold: { heroChoice: 'epic', crystals: 200 },
    diamond: { heroChoice: 'legendary', crystals: 300, cosmetic: 'season_frame' },
  },
};

let rotationCursor = 0;
const LEVELS = Array.from({ length: 30 }, (_, i) => {
  const level = i + 1;
  const unlocked = level <= 17;
  const done = level < 17;
  const cell = (reward) => ({ reward, claimed: done, claimable: unlocked && !done });
  const milestone = MILESTONES[level];
  if (milestone) {
    return { level, unlocked, free: cell(milestone.free), gold: cell(milestone.gold), diamond: cell(milestone.diamond) };
  }
  const type = ROTATION[rotationCursor];
  rotationCursor += 1;
  return {
    level,
    unlocked,
    free: cell({ [type]: AMOUNT[type].free }),
    gold: cell({ [type]: AMOUNT[type].gold }),
    diamond: cell({ [type]: AMOUNT[type].diamond }),
  };
});

const SEASON_PASS = {
  seasonPassId: 'sp_demo', seasonIndex: 3, currentDay: 17, totalDays: 30,
  startAt: Date.now() - 12 * 86400000, endAt: Date.now() + 18 * 86400000,
  msRemaining: 18 * 86400000 + 14 * 3600000,
  tier: 'free', goldOwned: false, diamondOwned: false, claimAllCost: 0,
  unclaimedCount: 3,
  maxLevel: 30,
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
