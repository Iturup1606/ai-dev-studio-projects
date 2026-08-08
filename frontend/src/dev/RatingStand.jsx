import React from 'react';
import { I18nProvider } from '../i18n';
import { InfoProvider } from '../components/InfoTooltip';
import RatingTab from '../tabs/RatingTab';

/**
 * Стенд экрана рейтинга для сверки с макетом `rating-v2` (только dev,
 * /?stand=rating).
 *
 * Живой рейтинг открывается лишь с уровнем Лорда, а призы видно только когда
 * доска наградная и в ней есть первая тройка — набрать такое состояние руками
 * дороже, чем подставить ответы сервера.
 *
 * Таблица призов здесь ровно та, что отдаёт `/api/leaderboard/rewards`
 * (backend/rating-rewards.js). Если правите её — правьте на сервере, стенд
 * должен просто повторять ответ, а не заводить свои цифры.
 */
const REWARDS = {
  boards: {
    prosperity: [
      { from: 1, to: 1, crystals: 10000, cards: { mythic: 1 } },
      { from: 2, to: 2, crystals: 6000, cards: { mythic: 1 } },
      { from: 3, to: 3, crystals: 4000, cards: { mythic: 1 } },
      { from: 4, to: 4, crystals: 4000, cards: { legendary: 1 } },
      { from: 5, to: 5, crystals: 3000, cards: { legendary: 1 } },
      { from: 6, to: 10, crystals: 2000, cards: { legendary: 1 } },
      { from: 11, to: 20, crystals: 1000, summonCards: 5, cards: {} },
      { from: 21, to: 25, crystals: 1000, cards: {} },
      { from: 26, to: 50, crystals: 500, cards: {} },
    ],
    pvp: [
      { from: 1, to: 1, crystals: 7000, cards: { mythic: 1 } },
      { from: 2, to: 2, crystals: 4000, cards: { legendary: 1 } },
      { from: 3, to: 3, crystals: 3000, cards: { legendary: 1 } },
      { from: 4, to: 10, crystals: 1500, cards: {} },
      { from: 11, to: 25, crystals: 800, cards: {} },
      { from: 26, to: 50, crystals: 400, cards: {} },
    ],
  },
  rewardedBoards: ['prosperity', 'pvp'],
};

const NAMES = [
  'Zevs19', 'Иврит', 'Морвелла', 'Тарос', 'avarice', 'Крон', 'Дайра', 'Норт',
  'Свет', 'Гримм', 'Ветер', 'ТестРейтинг', 'Ольга', 'Барс',
];

/** Борт из 14 строк: 12-я — игрок, чтобы было видно закреплённую строку. */
function board(topValue, step, field) {
  return NAMES.map((firstName, i) => ({
    id: i === 11 ? 'me' : `u${i + 1}`,
    rank: i + 1,
    firstName,
    lordAvatarTemplateId: null,
    [field]: topValue - i * step,
  }));
}

const BOARDS = {
  '/api/leaderboard/prosperity': board(4820, 190, 'prosperity'),
  '/api/leaderboard': board(128400, 4200, 'power'),
  '/api/pvp/leaderboard': board(2480, 55, 'arenaRating'),
  '/api/leaderboard/floors': board(64, 2, 'pveTier'),
  '/api/leaderboard/wins': board(310, 9, 'wins'),
  '/api/leaderboard/aphrodites': board(240, 7, 'wins'),
  '/api/leaderboard/guilds': NAMES.slice(0, 8).map((name, i) => ({
    id: `g${i + 1}`, rank: i + 1, name, glory: 9800 - i * 420, totalPower: 512000 - i * 21000,
  })),
};

// Стенд не ходит в сеть: подменяем fetch на фикстуры до первого рендера.
const realFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = String(typeof input === 'string' ? input : input?.url || '');
  const path = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0];
  const reply = (body) => new Response(JSON.stringify(body), {
    status: 200, headers: { 'content-type': 'application/json' },
  });
  if (path === '/api/leaderboard/rewards') return reply(REWARDS);
  if (BOARDS[path]) return reply({ leaderboard: BOARDS[path], mode: path });
  if (path === '/api/rewards/beta') return reply({ rankTiers: [], specialRewards: [], rewardedLeaderboards: [] });
  return realFetch(input, init);
};

export default function RatingStand() {
  return (
    <I18nProvider initialLocale="ru">
      <InfoProvider>
        {/* Высота + overflow повторяют скролл-контейнер GameLayout: без него
            закреплённая строка (position: sticky) не к чему прилипать, и
            стенд показал бы не то поведение, что живой экран. */}
        <div
          className="app-shell"
          style={{
            maxWidth: 430, margin: '0 auto', height: '100vh', overflowY: 'auto',
          }}
        >
          <RatingTab
            userId="me"
            guildId="g1"
            lordAvatarTemplateId={null}
            seasonEndAt={Date.now() + 4 * 86400000 + 12.7 * 3600000}
          />
        </div>
      </InfoProvider>
    </I18nProvider>
  );
}
