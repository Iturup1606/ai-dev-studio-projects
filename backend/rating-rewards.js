/**
 * Награды сезонных рейтингов (1.9.79, постановка владельца).
 *
 * Показываются ПРЯМО В СТРОКАХ рейтинга, а не в отдельной вкладке призов:
 * игрок должен видеть, за что борется, не уходя с экрана. Поэтому таблица
 * живёт на сервере и отдаётся клиенту — своей копии у интерфейса быть не
 * должно (ровно та болезнь, из-за которой карта обещала алмазы на этапах,
 * где их давно нет).
 *
 * Первую тройку-шестёрку задаёт владелец, остальные ступени считаем сами так,
 * чтобы лестница шла вниз без «полок» и упиралась в понятный пол на 50-м месте.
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
  /**
   * ЗАСТРОЙКА — главный зачёт сезона (2.0.25, постановка владельца).
   *
   * Владелец задал верх и пол: 20 000 / 15 000 / 10 000 / 8 000 / 7 000 / 6 000
   * и «чтобы топ-50 получал 1000 алмазов». Места 7–49 — наши: лестница идёт
   * вниз без повторов между призёрами и плавно садится на 1000 к пятидесятому.
   *
   * Обрыв между третьим и четвёртым (10 000 → 8 000) намеренно мягче, чем
   * между вторым и третьим: подиум остаётся ценным, но четвёртое место больше
   * не выглядит проигрышем всухую.
   *
   * Карты не трогали — раскладка 1.9.83: первая тройка мифик, 4–10 легендарка,
   * 11–20 пачка обычных карт.
   */
  prosperity: [
    { from: 1, to: 1, crystals: 20000, cards: { mythic: 1 } },
    { from: 2, to: 2, crystals: 15000, cards: { mythic: 1 } },
    { from: 3, to: 3, crystals: 10000, cards: { mythic: 1 } },
    { from: 4, to: 4, crystals: 8000, cards: { legendary: 1 } },
    { from: 5, to: 5, crystals: 7000, cards: { legendary: 1 } },
    { from: 6, to: 6, crystals: 6000, cards: { legendary: 1 } },
    { from: 7, to: 7, crystals: 5000, cards: { legendary: 1 } },
    { from: 8, to: 8, crystals: 4000, cards: { legendary: 1 } },
    { from: 9, to: 9, crystals: 3500, cards: { legendary: 1 } },
    { from: 10, to: 10, crystals: 3000, cards: { legendary: 1 } },
    { from: 11, to: 15, crystals: 2500, summonCards: 5, cards: {} },
    { from: 16, to: 20, crystals: 2000, summonCards: 5, cards: {} },
    { from: 21, to: 30, crystals: 1600, cards: {} },
    { from: 31, to: 40, crystals: 1300, cards: {} },
    { from: 41, to: 50, crystals: 1000, cards: {} },
  ],
  /**
   * АРЕНА — второй по значимости зачёт (2.0.25, постановка владельца).
   *
   * Владелец задал тройку: 15 000 / 12 000 / 9 000. Дальше держим ту же форму
   * лестницы, что у застройки, но примерно на четверть ниже на каждой ступени:
   * арена не должна перебивать главный зачёт, иначе строить город станет
   * невыгодно. Пол пятидесятого места — 800 против 1000 у застройки.
   */
  pvp: [
    { from: 1, to: 1, crystals: 15000, cards: { mythic: 1 } },
    { from: 2, to: 2, crystals: 12000, cards: { legendary: 1 } },
    { from: 3, to: 3, crystals: 9000, cards: { legendary: 1 } },
    { from: 4, to: 4, crystals: 6000, cards: { legendary: 1 } },
    { from: 5, to: 5, crystals: 5000, cards: {} },
    { from: 6, to: 6, crystals: 4500, cards: {} },
    { from: 7, to: 7, crystals: 4000, cards: {} },
    { from: 8, to: 8, crystals: 3200, cards: {} },
    { from: 9, to: 9, crystals: 2800, cards: {} },
    { from: 10, to: 10, crystals: 2400, cards: {} },
    { from: 11, to: 15, crystals: 2000, cards: {} },
    { from: 16, to: 20, crystals: 1600, cards: {} },
    { from: 21, to: 30, crystals: 1300, cards: {} },
    { from: 31, to: 40, crystals: 1000, cards: {} },
    { from: 41, to: 50, crystals: 800, cards: {} },
  ],
});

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
