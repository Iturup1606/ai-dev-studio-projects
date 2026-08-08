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

/**
 * Доска → ступени. from/to включительно, cards — карты призыва по редкости.
 *
 * Ключи досок — те же, что у остальных бортов (`prosperity`, `pvp`): именно их
 * знают ZSET-борта, REWARDED_LEADERBOARDS и вкладки экрана рейтинга. «Застройка»
 * это `prosperity`, а НЕ `power` (мощь) — доска с наградами и доска, по которой
 * их считают, обязаны быть одной и той же.
 */
const RATING_REWARDS = Object.freeze({
  // Застройка, раскладка карт по постановке владельца (1.9.83):
  // первая тройка — мифик, места 4–10 — по легендарке, 11–20 — 5 карт призыва.
  // Алмазная лестница оставлена прежней: её владелец не менял.
  prosperity: [
    { from: 1, to: 1, crystals: 10000, cards: { mythic: 1 } },
    { from: 2, to: 2, crystals: 6000, cards: { mythic: 1 } },
    { from: 3, to: 3, crystals: 4000, cards: { mythic: 1 } },
    // 1.9.84: места 4 и 5 отделены от остального топ-10 — алмазы у них выше,
    // легендарка есть у всех с 4-го по 10-е.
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
});

/** Доски без наград — решение владельца (альянс, башня и прочие). */
const REWARDED_BOARDS = Object.freeze(Object.keys(RATING_REWARDS));

/** Последнее призовое место доски — глубже читать топ незачем. */
function prizeDepth(board) {
  const tiers = RATING_REWARDS[board];
  return tiers ? Math.max(...tiers.map((t) => t.to)) : 0;
}

/** Награда за место на доске. null — места вне призовой зоны. */
function rewardForPlace(board, place) {
  const tiers = RATING_REWARDS[board];
  const p = Math.floor(Number(place) || 0);
  if (!tiers || p < 1) return null;
  const tier = tiers.find((t) => p >= t.from && p <= t.to);
  if (!tier) return null;
  // summonCards — ОБЫЧНЫЕ карты призыва пачкой (места 11–20 у застройки), в
  // отличие от cards, где ключ это редкость конкретной карты.
  return {
    crystals: tier.crystals,
    cards: { ...tier.cards },
    summonCards: tier.summonCards || 0,
  };
}

/** Вся таблица для экрана: клиент рисует её, но не считает. */
function publicRatingRewards() {
  return { boards: RATING_REWARDS, rewardedBoards: REWARDED_BOARDS };
}

/** Отметка о выданной награде: сезон + доска. Живёт в профиле игрока. */
function claimKey(board, seasonId) {
  return `${seasonId}:${board}`;
}

/** Уже получал награду этой доски в этом сезоне? */
function alreadyGranted(user, board, seasonId) {
  return Array.isArray(user?.ratingRewardClaims)
    && user.ratingRewardClaims.includes(claimKey(board, seasonId));
}

/**
 * Выдать награды доски по итогам сезона.
 *
 * Приходит УЖЕ отсортированный список победителей (первый в массиве — первое
 * место), чтобы функция не зависела от того, как считается конкретный рейтинг.
 * Алмазы и карты уходят РАЗНЫМИ письмами: у наград письма свои лимиты
 * (REWARD_LIMITS), и мешать их — верный способ уронить всю выдачу.
 *
 * Повтор защищён отметкой В ПРОФИЛЕ ИГРОКА, а не флагом в памяти процесса: на
 * serverless инстансов несколько, у каждого свой globalThis, и второе нажатие
 * кнопки почти наверняка попадёт на другой инстанс — с чистым флагом и вторым
 * комплектом призов. Отметка едет вместе с профилем в KV, поэтому переживает и
 * несколько инстансов, и перезапуск.
 */
function grantRatingRewards(board, orderedUsers, deliverRewardMail, opts = {}) {
  const { now = Date.now(), seasonId = 'current', grantHero = null } = opts;
  const out = [];
  if (!RATING_REWARDS[board] || typeof deliverRewardMail !== 'function') return out;
  (orderedUsers || []).forEach((user, idx) => {
    const place = idx + 1;
    const reward = rewardForPlace(board, place);
    if (!user || !reward) return;
    if (alreadyGranted(user, board, seasonId)) {
      out.push({ userId: user.id, board, place, skipped: 'already_granted' });
      return;
    }
    // Отметку ставим ДО отправки: если письмо упадёт на середине, повтор не
    // должен начислить всё заново — недоставленное добирается вручную.
    if (!Array.isArray(user.ratingRewardClaims)) user.ratingRewardClaims = [];
    user.ratingRewardClaims.push(claimKey(board, seasonId));
    const title = `Награда рейтинга · ${place} место`;
    const body = `Сезон закрыт. Ваше место в рейтинге: ${place}.`;
    const grantedHeroes = [];

    // «Мифик ×1» / «Легендарка ×1» — это ГЕРОЙ такой редкости, а не карта
    // призыва. Раньше и то и другое уезжало как `summonCards: 1`, и первое
    // место получало ОДНУ обычную карту — меньше, чем одиннадцатое с пятью.
    // При шансах призыва 0,4% на мифика и 2,6% на легендарку «одна карта» не
    // эквивалент даже близко: в среднем на мифика уходит 250 призывов.
    //
    // Героя выдаём ПЕРВЫМ делом — до писем: строка о нём должна попасть в
    // письмо с алмазами. Отдельным письмом её не отправить, потому что
    // deliverRewardMail без наград молча возвращает null (hasRewards), и
    // игрок получил бы героя вообще без уведомления.
    for (const [rarity, count] of Object.entries(reward.cards || {})) {
      if (!(count > 0)) continue;
      if (typeof grantHero !== 'function') {
        // Зависимость не передали (старый вызов, тест) — прежнее поведение.
        deliverRewardMail(user, {
          title,
          body: `${body} Карта призыва: ${rarity}.`,
          rewards: { summonCards: count },
          source: `rating_card_${rarity}`,
          now,
        });
        continue;
      }
      for (let i = 0; i < count; i += 1) {
        const got = grantHero(user, rarity);
        if (got) grantedHeroes.push({ ...got, rarity });
      }
    }

    const heroLine = grantedHeroes.length
      ? ` Герои: ${grantedHeroes.map((h) => `${h.name || h.templateId} (${h.rarity})`).join(', ')}.`
      : '';

    if (reward.crystals > 0) {
      deliverRewardMail(user, {
        title,
        body: `${body}${heroLine}`,
        rewards: { crystals: reward.crystals },
        source: 'rating',
        now,
      });
    }

    // Пачка обычных карт призыва — отдельным письмом: у наград письма свои
    // лимиты, мешать их с алмазами нельзя (см. REWARD_LIMITS).
    if (reward.summonCards > 0) {
      deliverRewardMail(user, {
        title,
        body: `${body} Карты призыва: ${reward.summonCards}.`,
        rewards: { summonCards: reward.summonCards },
        source: 'rating_summon_cards',
        now,
      });
    }
    out.push({
      userId: user.id,
      board,
      place,
      crystals: reward.crystals,
      cards: reward.cards,
      summonCards: reward.summonCards || 0,
      heroes: grantedHeroes,
    });
  });
  return out;
}

module.exports = {
  RATING_REWARDS, REWARDED_BOARDS, rewardForPlace, publicRatingRewards, grantRatingRewards,
  alreadyGranted, prizeDepth,
};
