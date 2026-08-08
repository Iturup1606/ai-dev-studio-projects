import React from 'react';
import { I18nProvider } from '../i18n';
import { InfoProvider } from '../components/InfoTooltip';
import MarketTab from '../tabs/MarketTab';

/**
 * Стенд рынка для сверки с макетом `market-v1` (только dev, /?stand=market).
 *
 * Живой рынок открывается с 10 уровня замка и требует чужих лотов — набрать
 * такое состояние руками дороже, чем подставить ответы сервера.
 *
 * Конфиг здесь ровно тот, что отдаёт /api/market/config: стенд повторяет ответ,
 * а не заводит свои пороги и проценты.
 */
const CONFIG = {
  minCastleLevel: 10,
  listingFeeGold: 500_000,
  saleCommissionPct: 0.1,
  slot: { priceGold: 1_000_000, days: 7, max: 10, free: 1 },
  heroRarities: ['legendary', 'mythic'],
  heroMinStars: 1,
  heroMinStarsByRarity: { legendary: 2, mythic: 1 },
  requiresUntouchedHero: true,
  equipmentRarities: ['legendary'],
  forgeBonusPerLevel: 0.04,
  materialsEnabled: false,
  lockWhileListed: true,
  // Торговля закрыта до 1 сезона — стенд повторяет боевое состояние.
  tradingEnabled: false,
  opensInSeason: 1,
  castleReady: true,
  access: { allowed: false, code: 'MARKET_CLOSED_UNTIL_SEASON', error: 'Торговля откроется в 1 сезоне' },
  castleLevel: 12,
  slots: { total: 2, purchased: 1 },
};

const HERO_LOTS = [
  ['lot_1', 'abyssal_crown_leviathan', 'Abyssal Crown Leviathan', 'mythic', 5, 1, 'Zevs19', 42],
  ['lot_2', 'chronarch_of_the_void', 'Chronarch of the Void', 'legendary', 4, 1, 'Иврит', 18.5],
  ['lot_3', 'widow_matriarch', 'Widow Matriarch', 'legendary', 2, 1, 'Морвелла', 12],
].map(([id, templateId, name, rarity, stars, level, sellerName, price]) => ({
  id, category: 'heroes', itemId: id, sellerName, price,
  // Герои на витрине ЧИСТЫЕ: с 1.9.87 прокачанного не выставить, отличают лот
  // редкость и звёзды. Стенд повторяет боевое правило, а не старые фикстуры.
  snapshot: {
    templateId,
    name,
    rarity,
    stars,
    level,
    // Боевые характеристики и полный набор навыков — то, по чему покупатель
    // и выбирает: прокачки у героев на витрине нет по правилам рынка.
    combat: {
      atk: 412, def: 168, hp: 9400, spd: 121, crit: 18, int: 96,
    },
    skills: [
      { slot: 1, name: 'Hellsplitter', icon: '🪓', level: 0 },
      { slot: 2, name: 'Molten Awakening', icon: '🔥', level: 0 },
      { slot: 3, name: 'Ashen Ward', icon: '🛡', level: 0 },
      { slot: 4, name: 'Cinder Rite', icon: '✨', level: 0 },
    ],
    expertise: {},
    statLevels: {},
  },
}));

const EQUIP_LOTS = [
  ['lot_e1', 'blood_reaver', 'Кровавый Жнец', { atk: 412, hp: 180 }, 8, 'Zevs19', 26],
  ['lot_e2', 'aegis_ring', 'Кольцо Эгиды', { def: 190, hp: 520 }, 4, 'Крон', 9.4],
].map(([id, recipeId, name, bonus, forgeLevel, sellerName, price]) => ({
  id, category: 'equipment', itemId: id, sellerName, price,
  snapshot: { recipeId, name, rarity: 'legendary', slot: 'weapon', bonus, forgeLevel },
}));

// Стенд не ходит в сеть: подменяем fetch на фикстуры до первого рендера.
const realFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = String(typeof input === 'string' ? input : input?.url || '');
  const path = url.replace(/^https?:\/\/[^/]+/, '');
  const reply = (body) => new Response(JSON.stringify(body), {
    status: 200, headers: { 'content-type': 'application/json' },
  });
  if (path.startsWith('/api/market/config')) return reply(CONFIG);
  if (path.startsWith('/api/market/listings')) {
    const equip = path.includes('category=equipment');
    return reply({ listings: equip ? EQUIP_LOTS : HERO_LOTS, updatedAt: 0 });
  }
  return realFetch(input, init);
};

export default function MarketStand() {
  return (
    <I18nProvider initialLocale="ru">
      <InfoProvider>
        <div
          className="app-shell"
          style={{
            maxWidth: 430, margin: '0 auto', height: '100vh', overflowY: 'auto',
          }}
        >
          <MarketTab userId="me" user={{ resources: { gold: 5_000_000 } }} />
        </div>
      </InfoProvider>
    </I18nProvider>
  );
}
