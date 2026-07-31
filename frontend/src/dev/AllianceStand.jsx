import React from 'react';
import { I18nProvider } from '../i18n';
import { InfoProvider } from '../components/InfoTooltip';
import AllianceTab from '../tabs/AllianceTab';

/**
 * Стенд экрана альянса для визуальной сверки с макетом (только dev).
 * В прод-сборку не попадает: подключается по ?stand=alliance в main.jsx.
 */
const GUILD = {
  id: 'g1', name: 'Wrath Vanguard', tag: 'WRTH', level: 8,
  gloryXp: 7420, gloryXpNext: 9000, memberCount: 24, maxMembers: 32,
  totalPower: 8420000, ownerId: 'u1', combatBonusPct: 8,
  emblem: { shield: 'kite', symbol: '⚔️', color: '#8b1a1a' },
  treasury: { gold: 5240000, wood: 3180000, stone: 2470000, iron: 1920000 },
  buildings: { council_hall: 8, barracks: 5, treasury: 7, academy: 6 },
  tech: { war_drill: 3 }, techBonuses: {}, benefits: [], chests: [],
  members: [
    { id: 'u1', firstName: 'Vanguard', power: 620000, role: 'magister', roleKey: 'alliance.roles.magister', isOwner: true, gloryDonated: 1420 },
    { id: 'u2', firstName: 'Bloodraven', power: 584000, role: 'officer', roleKey: 'alliance.roles.officer', gloryDonated: 1180 },
    { id: 'u3', firstName: 'Morvella', power: 510000, role: 'officer', roleKey: 'alliance.roles.officer', gloryDonated: 960 },
    { id: 'u4', firstName: 'Taros', power: 472000, role: 'recruit', roleKey: 'alliance.roles.recruit', gloryDonated: 740 },
  ],
  activity: {
    totalStars: 62, target: 90,
    members: [
      { userId: 'u1', starsToday: 3, weekStars: 1420, lastSeenAt: Date.now() - 20000 },
      { userId: 'u2', starsToday: 2, weekStars: 1180, lastSeenAt: Date.now() - 60000 },
      { userId: 'u3', starsToday: 2, weekStars: 960, lastSeenAt: Date.now() - 120000 },
      { userId: 'u4', starsToday: 0, weekStars: 740, lastSeenAt: Date.now() - 7200000 },
    ],
    chests: [
      { id: 'bronze', icon: 'weekly-chest-1', need: 30, reached: true, claimed: true, rewards: {} },
      { id: 'silver', icon: 'weekly-chest-2', need: 60, reached: true, claimed: false, rewards: {} },
      { id: 'gold', icon: 'weekly-chest-3', need: 90, reached: false, claimed: false, rewards: {} },
    ],
  },
  today: { arena: { used: 4, max: 10 }, boss: { used: 3, max: 5 }, help: { used: 8, max: 20 }, stars: { used: 2, max: 3 } },
  announcement: { text: 'Подготовка к мировому боссу в 20:00', authorName: 'Vanguard', updatedAt: Date.now() },
  boss: { level: 3, name: 'Вархан', nameKey: 'alliance.bossNames.varkhan', hp: 620000, maxHp: 1000000, active: false, nextStartsAt: Date.now() + 8320000, dailyLimit: 5, attacksRemaining: 3, damageLog: [], skills: [], rewards: {} },
  activeWar: null, ownedForts: ['frost_spire', 'ash_bastion'], ratingPoints: 340, warHistory: [], applications: [],
};

const CONFIG = {
  buildings: {
    council_hall: { id: 'council_hall', nameKey: 'alliance.buildings.councilHall', name: 'Совет', maxLevel: 10, costScale: 1.45, baseCost: { gold: 650000, wood: 420000, stone: 350000, iron: 280000 }, descKey: 'alliance.buildingDesc.councilHall' },
    academy: { id: 'academy', nameKey: 'alliance.buildings.academy', name: 'Академия', maxLevel: 10, costScale: 1.42, baseCost: { gold: 450000, wood: 220000, stone: 180000, iron: 90000 } },
    treasury: { id: 'treasury', nameKey: 'alliance.buildings.treasury', name: 'Казначейство', maxLevel: 10, costScale: 1.38, baseCost: { gold: 600000, wood: 180000, stone: 220000, iron: 60000 } },
    barracks: { id: 'barracks', nameKey: 'alliance.buildings.barracks', name: 'Казармы', maxLevel: 10, costScale: 1.4, baseCost: { gold: 400000, wood: 200000, stone: 150000, iron: 120000 } },
  },
  techTree: [
    { id: 'war_drill', nameKey: 'alliance.techNames.war_drill', name: 'Боевой Устав', maxLevel: 5, perLevel: 2, baseCost: 400, costScale: 1.5, requiresAcademy: 1, unit: '%', descKey: 'alliance.techDesc.war_drill', resCost: { wood: 300, iron: 200 } },
  ],
};

// Подменяем сеть: стенд рисует статичные данные макета.
const originalFetch = window.fetch;
window.fetch = async (url, opts) => {
  const u = String(url);
  const json = (data) => new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (u.includes('/api/guild/mine/')) return json({ guild: GUILD });
  if (u.includes('/api/alliance/config')) return json(CONFIG);
  if (u.includes('/api/guild/list')) return json({ guilds: [] });
  if (u.includes('/api/alliance/war/leaderboard')) return json({ wars: [] });
  if (u.includes('/api/alliance/chat/')) return json({ messages: [
    { id: 'm1', userId: 'u2', userName: 'Mortis', text: 'Собираемся на босса в 20:00' },
    { id: 'm2', userId: 'u3', userName: 'Valkor', text: 'Ресурсы в казну внесены' },
  ] });
  if (u.includes('/api/')) return json({});
  return originalFetch(url, opts);
};

export default function AllianceStand() {
  return (
    <I18nProvider initialLocale="ru">
      <InfoProvider>
        {/* Обёртка повторяет боевую: область контента с фиксированной высотой,
            иначе сцена не знает, куда тянуться, и снизу остаётся чёрное. */}
        <div style={{ maxWidth: 430, margin: '0 auto', height: '100vh', display: 'flex', flexDirection: 'column' }}>
          <AllianceTab
            userId="u1"
            resources={{ gold: 5240000, wood: 3180000, stone: 2470000, iron: 1920000 }}
            onHome={() => {}}
            heroes={[]}
            battleTeam={[]}
            squads={[]}
            squadPowers={{}}
            freeSquads={[]}
            lordLevel={25}
            onUserUpdate={() => {}}
          />
        </div>
      </InfoProvider>
    </I18nProvider>
  );
}
