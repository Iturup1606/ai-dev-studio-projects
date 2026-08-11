import React from 'react';
import { I18nProvider, useI18n } from '../i18n';
import ForgingSection from '../components/ForgingSection';
import '../index.css';

/**
 * Стенд витрины ковки (только dev, /?stand=forge).
 *
 * Живьём набрать десяток предметов, надеть их на разных героев и открыть
 * кузницу — дольше, чем подставить инвентарь. Проверяем то, ради чего правка:
 * группы по героям, имя носителя на плитке и переключатель «Все».
 */
const HEROES = [
  { uid: 'h1', name: 'Candle Acolyte', gear: { weapon: 'i1', armor: 'i2' } },
  { uid: 'h2', name: 'Ash Village Archer', gear: { weapon: 'i3', boots: 'i6' } },
  { uid: 'h3', name: 'Grove Medic', gear: {} },
];

const RECIPES = [
  { id: 'r1', name: 'Клинок зари', rarity: 'legendary', slot: 'weapon' },
  { id: 'r2', name: 'Латы бури', rarity: 'epic', slot: 'armor' },
  { id: 'r3', name: 'Лук теней', rarity: 'epic', slot: 'weapon' },
  { id: 'r4', name: 'Кольцо праха', rarity: 'rare', slot: 'ring' },
  { id: 'r5', name: 'Шлем стража', rarity: 'rare', slot: 'helm' },
  { id: 'r6', name: 'Сапоги ветра', rarity: 'common', slot: 'boots' },
];

const OWNED = ['i5', 'i3', 'i1', 'i4', 'i2', 'i6'];
const ROLLS = {
  i1: { recipeId: 'r1' }, i2: { recipeId: 'r2' }, i3: { recipeId: 'r3' },
  i4: { recipeId: 'r4' }, i5: { recipeId: 'r5' }, i6: { recipeId: 'r6' },
};
const LEVELS = { i1: 4, i2: 2, i3: 7, i5: 1 };

export default function ForgeOwnerStand() {
  return (
    <I18nProvider initialLocale="ru">
      <Body />
    </I18nProvider>
  );
}

function Body() {
  useI18n();
  return (
    <div style={{ minHeight: '100vh', background: '#120c08', padding: 12 }}>
      <ForgingSection
        userId="u1"
        heroes={HEROES}
        resources={{ iron: 9e9, stone: 9e9, crystals: 9999 }}
        ownedIds={OWNED}
        recipes={RECIPES}
        equipmentRolls={ROLLS}
        forgeLevels={LEVELS}
        materials={{ temper_core: 12 }}
        onUserUpdate={() => {}}
      />
    </div>
  );
}
