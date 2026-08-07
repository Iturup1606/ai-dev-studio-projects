/**
 * Награды сезонных рейтингов (1.9.79, постановка владельца).
 *
 * Показываются ПРЯМО В СТРОКАХ рейтинга, а не в отдельной вкладке призов:
 * игрок должен видеть, за что борется, не уходя с экрана. Поэтому таблица
 * живёт на сервере и отдаётся клиенту — своей копии у интерфейса быть не
 * должно (ровно та болезнь, из-за которой карта обещала алмазы на этапах,
 * где их давно нет).
 *
 * Первую тройку задал владелец. Ступени 4–50 подобраны лестницей «вдвое»:
 * между третьим и четвёртым местом намеренно резкий обрыв, иначе борьба за
 * подиум теряет смысл, а пятидесятое место всё ещё платит — чтобы нижняя
 * половина списка не выпадала из игры.
 */

/** Доска → ступени. from/to включительно, cards — карты призыва по редкости. */
const RATING_REWARDS = Object.freeze({
  power: [
    { from: 1, to: 1, crystals: 10000, cards: { mythic: 1 } },
    { from: 2, to: 2, crystals: 6000, cards: { legendary: 1 } },
    { from: 3, to: 3, crystals: 4000, cards: { legendary: 1 } },
    { from: 4, to: 10, crystals: 2000, cards: {} },
    { from: 11, to: 25, crystals: 1000, cards: {} },
    { from: 26, to: 50, crystals: 500, cards: {} },
  ],
  arena: [
    { from: 1, to: 1, crystals: 7000, cards: { mythic: 1 } },
    { from: 2, to: 2, crystals: 4000, cards: { legendary: 1 } },
    { from: 3, to: 3, crystals: 3000, cards: { legendary: 1 } },
    { from: 4, to: 10, crystals: 1500, cards: {} },
    { from: 11, to: 25, crystals: 800, cards: {} },
    { from: 26, to: 50, crystals: 400, cards: {} },
  ],
});

/** Доски без наград — решение владельца (альянс, башня и прочие). */
const REWARDED_BOARDS = Object.freeze(Object.keys(RATING_REWARDS));

/** Награда за место на доске. null — места вне призовой зоны. */
function rewardForPlace(board, place) {
  const tiers = RATING_REWARDS[board];
  const p = Math.floor(Number(place) || 0);
  if (!tiers || p < 1) return null;
  const tier = tiers.find((t) => p >= t.from && p <= t.to);
  if (!tier) return null;
  return { crystals: tier.crystals, cards: { ...tier.cards } };
}

/** Вся таблица для экрана: клиент рисует её, но не считает. */
function publicRatingRewards() {
  return { boards: RATING_REWARDS, rewardedBoards: REWARDED_BOARDS };
}

/**
 * Выдать награды доски по итогам сезона.
 *
 * Приходит УЖЕ отсортированный список победителей (первый в массиве — первое
 * место), чтобы функция не зависела от того, как считается конкретный рейтинг.
 * Алмазы и карты уходят РАЗНЫМИ письмами: у наград письма свои лимиты
 * (REWARD_LIMITS), и мешать их — верный способ уронить всю выдачу.
 */
function grantRatingRewards(board, orderedUsers, deliverRewardMail, now = Date.now()) {
  const out = [];
  if (!RATING_REWARDS[board] || typeof deliverRewardMail !== 'function') return out;
  (orderedUsers || []).forEach((user, idx) => {
    const place = idx + 1;
    const reward = rewardForPlace(board, place);
    if (!user || !reward) return;
    const title = `Награда рейтинга · ${place} место`;
    const body = `Сезон закрыт. Ваше место в рейтинге: ${place}.`;
    if (reward.crystals > 0) {
      deliverRewardMail(user, { title, body, rewards: { crystals: reward.crystals }, source: 'rating', now });
    }
    for (const [rarity, count] of Object.entries(reward.cards || {})) {
      if (!(count > 0)) continue;
      deliverRewardMail(user, {
        title,
        body: `${body} Карта призыва: ${rarity}.`,
        rewards: { summonCards: count },
        source: `rating_card_${rarity}`,
        now,
      });
    }
    out.push({ userId: user.id, board, place, crystals: reward.crystals, cards: reward.cards });
  });
  return out;
}

module.exports = {
  RATING_REWARDS, REWARDED_BOARDS, rewardForPlace, publicRatingRewards, grantRatingRewards,
};
