// Золотой алтарь: шансы, пити, карта призыва за золото (релиз 1.4.8).
// Золото — «долгий путь» к тем же наградам: легенда 0.3% и пити-страховка
// 1/40 делают алтарь осмысленным стоком золота, но кристаллы остаются
// быстрым путём (мифики — эксклюзив кристаллов/платежей, здесь их нет).
// Пити золотого алтаря — ОТДЕЛЬНЫЙ счётчик (user.goldSummonPity), с кристаллным
// user.summonPity не смешивается.

// 1.8.2: один призыв 50К → 200К золота (×10 — 2М). Решение владельца: убрать
// «дешёвую» вкладку за 50К, оставить одну цену 200К за призыв. Карта призыва
// за 200К/48ч (ниже) при такой цене избыточна — в UI скрыта, роут оставлен
// для совместимости (см. deprecated у /api/summon/buy-card-gold в server.js).
const GOLD_SUMMON_COST = { single: 200000, multi: 2000000 };

// Лестница common/rare (тиры 2/4), верхние тиры — эпик 3% и легенда 0.3%.
// Сумма шансов ровно 100 (инвариант, проверяется тестом).
// 2.0.26: UNCOMMON (tier 3) убран — необычных героев в ростере нет, а пустой
// tier-3 пул уводил фолбэк pickFromTierPool аж в мификов (tier 6). Его 27%
// добрали rare/common.
const GOLD_SUMMON_RATES = [
  { rarity: 'legendary', chance: 0.3 },
  { rarity: 'epic', chance: 3 },
  { tier: 4, chance: 30 },
  { tier: 2, chance: 66.7 },
];

// Пити-страховка от невезения: каждый 40-й золотой призыв — гарантированный
// эпик. Счётчик сбрасывает выпадение эпика или легенды (естественное или
// гарантированное) — тот же паттерн, что у кристаллного пити.
// 1.5.8: 20→40 — реже гарант-эпик, эффективный рейт эпика ближе к заявленному 3%.
const GOLD_SUMMON_PITY_MAX = 40;

// Карта призыва за золото: возвращает сток ~200k🪙, потерянный с удалением
// золотого магазина, но с лимитом 1 карта в 2 дня — призывной ритм F2P
// (~0.75–1 призыва/день) не удваивается.
// @deprecated 1.8.2: при цене призыва 200К🪙 карта за те же 200К/48ч избыточна.
// Кнопка покупки скрыта в UI (CastleTab AltarPanel); backend-роут
// /api/summon/buy-card-gold оставлен работающим для совместимости клиентов.
const GOLD_CARD_COST = 200000;
const GOLD_CARD_COOLDOWN_MS = 2 * 24 * 60 * 60 * 1000;

const GOLD_TIER_RARITY = { 2: 'common', 4: 'rare' };

/** Публичная таблица шансов для /api/summon/odds — фронт рендерит её как есть. */
function goldOddsDisplay() {
  return GOLD_SUMMON_RATES.map((r) => ({
    rarity: r.rarity || GOLD_TIER_RARITY[r.tier],
    chance: r.chance,
  }));
}

/**
 * Один золотой призыв с пити. Пулы инжектируются (живут в server.js):
 * pickers = { pickFromRarityPool, pickFromTierPool }.
 * Мутирует user.goldSummonPity. Возвращает шаблон героя.
 */
function rollGoldHeroWithPity(user, pickers, rng = Math.random) {
  const { pickFromRarityPool, pickFromTierPool } = pickers;
  user.goldSummonPity = (user.goldSummonPity || 0) + 1;
  let template;
  if (user.goldSummonPity >= GOLD_SUMMON_PITY_MAX) {
    template = pickFromRarityPool('epic');
  } else {
    let roll = rng() * 100;
    let acc = 0;
    template = null;
    for (const t of GOLD_SUMMON_RATES) {
      acc += t.chance;
      if (roll <= acc) {
        template = t.rarity ? pickFromRarityPool(t.rarity) : pickFromTierPool(t.tier);
        break;
      }
    }
    if (!template) template = pickFromTierPool(2);
  }
  // Сброс пити: эпик или легенда (естественные или гарантированные).
  if (template.rarity === 'epic' || template.rarity === 'legendary') {
    user.goldSummonPity = 0;
  }
  return template;
}

/** Статус покупки карты за золото: когда доступна следующая. */
function goldCardStatus(user, now = Date.now()) {
  const lastAt = user.goldCardLastAt || 0;
  const nextAvailableAt = lastAt + GOLD_CARD_COOLDOWN_MS;
  return { lastAt, nextAvailableAt, available: now >= nextAvailableAt };
}

module.exports = {
  GOLD_SUMMON_COST,
  GOLD_SUMMON_RATES,
  GOLD_SUMMON_PITY_MAX,
  GOLD_CARD_COST,
  GOLD_CARD_COOLDOWN_MS,
  goldOddsDisplay,
  rollGoldHeroWithPity,
  goldCardStatus,
};
