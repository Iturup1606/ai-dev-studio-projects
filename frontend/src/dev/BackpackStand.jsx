import React from 'react';
import { I18nProvider } from '../i18n';
import { InfoProvider } from '../components/InfoTooltip';
import BackpackTab from '../tabs/BackpackTab';

/**
 * Стенд рюкзака для сверки с макетом `backpack-v2` (только dev,
 * /?stand=backpack).
 *
 * Живая вкладка открывается с уровнем Лорда, а увидеть надо состояние, где
 * часть вещей надета, часть даёт апгрейд, а часть — хлам. Набрать такое руками
 * дороже, чем подставить ответы сервера.
 *
 * Вердикт «кому улучшит» здесь ровно в том виде, в каком его отдаёт
 * /api/backpack/upgrades: стенд повторяет ответ, а не считает свои числа.
 */
const CATALOG = [
  { id: 'crimson_blade', name: 'Клинок Багровой Зари', slot: 'weapon', rarity: 'legendary' },
  { id: 'void_edge', name: 'Грань Пустоты', slot: 'weapon', rarity: 'mythic' },
  { id: 'iron_sword', name: 'Железный меч', slot: 'weapon', rarity: 'rare' },
  { id: 'oak_blade', name: 'Дубовый клинок', slot: 'weapon', rarity: 'common' },
  { id: 'storm_plate', name: 'Латы Бури', slot: 'body', rarity: 'epic' },
  { id: 'iron_plate', name: 'Железные латы', slot: 'body', rarity: 'rare' },
  { id: 'shadow_helm', name: 'Шлем Теней', slot: 'head', rarity: 'epic' },
  { id: 'iron_helm', name: 'Железный шлем', slot: 'head', rarity: 'common' },
  { id: 'sun_ring', name: 'Перстень Солнца', slot: 'ring', rarity: 'legendary' },
  { id: 'ash_ring', name: 'Пепельный перстень', slot: 'ring', rarity: 'rare' },
  { id: 'swift_boots', name: 'Скорые сапоги', slot: 'boots', rarity: 'epic' },
  { id: 'worn_boots', name: 'Стоптанные сапоги', slot: 'boots', rarity: 'common' },
];

const HEROES = [
  { uid: 'h1', name: 'Blood Titan Аврок', templateId: 'blood_titan_arvok', gear: { weapon: 'i_crimson', body: 'i_storm' } },
  { uid: 'h2', name: 'Chronarch of the Void', templateId: 'chronarch_of_the_void', gear: { ring: 'i_sun' } },
  { uid: 'h3', name: 'Widow Matriarch', templateId: 'widow_matriarch', gear: { head: 'i_shadow' } },
  { uid: 'h4', name: 'Sanguine Bulwark', templateId: 'sanguine_bulwark', gear: { boots: 'i_swift' } },
];

// itemUid → рецепт. Надетые (i_*) и запасные лежат в одном инвентаре: надетость
// в этой игре — только ссылка из hero.gear, предмет из рюкзака не уходит.
const ITEMS = [
  ['i_crimson', 'crimson_blade', 1], ['i_storm', 'storm_plate', 1],
  ['i_sun', 'sun_ring', 1], ['i_shadow', 'shadow_helm', 1], ['i_swift', 'swift_boots', 1],
  ['f_void', 'void_edge', 1], ['f_iron_sword', 'iron_sword', 1], ['f_oak', 'oak_blade', 3],
  ['f_iron_plate', 'iron_plate', 2], ['f_iron_helm', 'iron_helm', 1],
  ['f_ash', 'ash_ring', 1], ['f_worn', 'worn_boots', 4],
];

const GRID = ITEMS.map(([id, , count]) => ({ type: 'equip', id, count }));
const ROLLS = Object.fromEntries(ITEMS.map(([id, recipeId]) => [
  id, { recipeId, bonus: { atk: 40, hp: 120 } },
]));

const UPGRADES = {
  upgrades: {
    f_void: { heroUid: 'h1', heroName: 'Blood Titan Аврок', slot: 'weapon', delta: 468, replaces: 'i_crimson' },
    f_iron_plate: { heroUid: 'h3', heroName: 'Widow Matriarch', slot: 'body', delta: 212, replaces: null },
    f_ash: { heroUid: 'h4', heroName: 'Sanguine Bulwark', slot: 'ring', delta: 95, replaces: null },
  },
  junk: ['f_iron_sword', 'f_oak', 'f_iron_helm', 'f_worn'],
  equipped: {},
};

// Стенд не ходит в сеть: подменяем fetch до первого рендера.
const realFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = String(typeof input === 'string' ? input : input?.url || '');
  const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0];
  if (path.startsWith('/api/backpack/upgrades')) {
    return new Response(JSON.stringify(UPGRADES), {
      status: 200, headers: { 'content-type': 'application/json' },
    });
  }
  return realFetch(input, init);
};

export default function BackpackStand() {
  return (
    <I18nProvider initialLocale="ru">
      <InfoProvider>
        <div
          className="app-shell"
          style={{
            maxWidth: 430, margin: '0 auto', height: '100vh', overflowY: 'auto',
          }}
        >
          <BackpackTab
            backpackGrid={GRID}
            backpackSlots={20}
            backpackUsed={GRID.length}
            backpackItems={{}}
            materials={{}}
            heroDust={340}
            bloodRubies={120}
            resources={{ crystals: 5000 }}
            equipmentCatalog={CATALOG}
            equipmentRolls={ROLLS}
            heroes={HEROES}
            userId="me"
            craftConfig={null}
          />
        </div>
      </InfoProvider>
    </I18nProvider>
  );
}
