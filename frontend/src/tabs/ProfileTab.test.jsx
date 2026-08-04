import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

// api дёргается на маунте (vip-status, rank tiers, история покупок) — глушим сеть.
vi.mock('../utils/api.js', () => ({ api: vi.fn(() => Promise.resolve({})) }));

import ProfileTab from './ProfileTab';
import { I18nProvider } from '../i18n';
import { InfoProvider } from '../components/InfoTooltip';
import ru from '../i18n/locales/ru';
import en from '../i18n/locales/en';
import zh from '../i18n/locales/zh';

const baseProps = {
  userId: 'guest_90000001',
  user: {},
  lordNick: 'ТестЛорд',
  lordLevel: 5,
  lord: { xp: 0, xpToNext: 100 },
  power: 1000,
  powerBreakdown: { heroes: 700, equipment: 300, total: 1000, equipmentTeamSize: 3 },
  equipBonus: { str: 12, crit: 3 },
  resources: {},
  buildings: {},
  heroes: [],
  bloodRubies: 0,
  wins: 0,
  losses: 0,
  referralCount: 0,
  backpackItems: [],
  craftBuffs: [],
  solana: null,
  onNavigateForge: vi.fn(),
  onNavigateRating: vi.fn(),
  onNavigateGuild: vi.fn(),
  onNavigateExpertise: vi.fn(),
  onNavigateShopArea: vi.fn(),
  onLocalReward: vi.fn(),
  onUserUpdate: vi.fn(),
  onNickChanged: vi.fn(),
  onAvatarChanged: vi.fn(),
  onUseCrafted: vi.fn(),
};

const renderProfile = (props = {}) => render(
  <I18nProvider initialLocale="ru">
    <InfoProvider>
      <ProfileTab {...baseProps} {...props} />
    </InfoProvider>
  </I18nProvider>,
);

describe('ProfileTab · раздел «Снаряжение» удалён (1.7.0)', () => {
  it('профиль рендерится без раздела снаряжения, даже с бонусами экипировки', () => {
    renderProfile();
    // Профиль жив: ник лорда и карточка мощи на месте.
    expect(screen.getByText('ТестЛорд')).toBeTruthy();
    expect(screen.getByText(ru.profile.powerBreakdown)).toBeTruthy();
    // Секции «🛡️ Снаряжение» и агрегированных бонусов больше нет.
    expect(screen.queryByText('🛡️ Снаряжение')).toBeNull();
    expect(document.querySelector('.profile-equip-bonus')).toBeNull();
    expect(document.querySelector('.profile-bonus-chip')).toBeNull();
  });

  it('строка экипировки в разбивке мощи НЕ тронута', () => {
    renderProfile();
    // 1.9.x: подпись исправлена — экипировка персональная (у каждого героя
    // своя), «экипировки Лорда на весь отряд ×3» больше нет.
    expect(screen.getByText(/Экипировка героев/)).toBeTruthy();
  });
});

describe('локали 1.7.0: ключи раздела снаряжения удалены', () => {
  const LOCALES = { ru, en, zh };

  it('profile.equipSection / equipBonusTitle / equipSpecialTitle удалены из всех локалей', () => {
    for (const [lang, dict] of Object.entries(LOCALES)) {
      expect(dict.profile.equipSection, lang).toBeUndefined();
      expect(dict.profile.equipBonusTitle, lang).toBeUndefined();
      expect(dict.profile.equipSpecialTitle, lang).toBeUndefined();
    }
  });

  it('profile.equipSpecials остаётся — используется строкой разбивки мощи', () => {
    for (const [lang, dict] of Object.entries(LOCALES)) {
      expect(dict.profile.equipSpecials, lang).toBeTruthy();
    }
  });
});
