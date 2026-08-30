/**
 * Обмен ресурсов и карты призыва из излишков (1.9.89).
 *
 * ЗАЧЕМ. Все четыре шахты производят одинаково — 3000/час на первом уровне
 * (RESOURCE_PRODUCTION), а тратятся совершенно по-разному. Золото уходит везде:
 * уровни героев, здания, исследования, призывы. Дерево, камень и железо нужны
 * узко — стройка и крафт, — и после первых недель просто лежат в складе до
 * потолка. Аудит экономики это и показал: у 229 игроков в обороте было всего
 * 31 единица материалов, а склады при этом стояли полными.
 *
 * Обменник даёт мёртвому запасу выход, но НЕ печатает ценность из воздуха.
 *
 * КУРС 2:1. Ровный обмен убил бы специализацию: выбор, какую шахту качать и
 * какую территорию держать, перестал бы что-либо значить — любой излишек
 * мгновенно становился бы дефицитным золотом. Половина — цена за то, что
 * добывал не то, что нужно. Курс одинаковый для всех пар: вводить «дорогое
 * золото» и «дешёвое дерево» значит завести вторую таблицу ценностей рядом с
 * той, что уже задана добычей, и они разъедутся при первой же правке баланса.
 *
 * ДНЕВНОЙ ЛИМИТ — 500 000 отданных единиц в сутки (решение владельца).
 * Обменник разгружает склад, но не опустошает его за один заход.
 *
 * ЛАВКА. Кроме обмена ресурс↔ресурс, здесь собираются вещи подороже. Цены
 * назначил владелец, и каждая посажена на уже существующую в игре:
 *
 *   карта призыва за золото — 200К, ровно как золотой призыв в алтаре
 *     (GOLD_SUMMON_COST.single): обменник не должен быть дешевле алтаря,
 *     иначе алтарь можно закрывать;
 *   карта призыва из излишков — 60К дерева, камня и железа, дешевле по сумме
 *     и намеренно: она собирается из того, что иначе лежит мёртвым грузом;
 *   алмазы — миллион золота за один алмазный призыв (SUMMON_CRYSTALS_SINGLE,
 *     100 алмазов), один раз в сутки;
 *   кровавые рубины — миллион золота за 100 штук, дважды в сутки; это валюта
 *     вечных талантов.
 *
 * СУТОЧНЫЕ ПОТОЛКИ у лотов СВОИ, и они разные (числа задал владелец). Карты —
 * три в день: ритм призывов у играющего без доната около одного в сутки, три
 * позволяют догнать упущенное. Алмазы — один раз, рубины — два: это премиум,
 * и золотой путь к нему обязан быть узким, иначе склад золота превращается в
 * бесконечный магазин премиума.
 *
 * Считать лоты одним счётчиком нельзя: покупка алмазов молча съедала бы
 * дневные призывы.
 */
const { GOLD_SUMMON_COST } = require('./gold-altar');

/**
 * Цена одного алмазного призыва — та же константа, что у алтаря
 * (SUMMON_COST.single.crystals в server.js). Держим её здесь одним числом с
 * явной привязкой: лот «алмазы» задан владельцем именно как «один призыв».
 */
const SUMMON_CRYSTALS_SINGLE = 100;

const { bloodRubyDailyLeft, BLOOD_RUBY_DAILY_CAP } = require('./account-talents');

/**
 * Та же скидка Кузницы, по которой сервер считает крафт (building-bonuses,
 * потолок 25%). Экран обмена печатает «скидка кузницы N%», но раньше она
 * нигде не применялась: ресурсный крафт убрали, а рубиновый лот платил полную
 * цену. Владелец: скидка обязана бить по кровавым рубинам.
 */
const { buildingDiscount } = require('./building-bonuses');

/**
 * Золотая цена лота с учётом скидки Кузницы.
 *
 * Скидку получают только лоты, которые платят кровавыми рубинами — остальным
 * (алмазы, ключи) Кузница ни при чём. Считаем СЕРВЕР одним местом: и экран
 * (publicExchangeConfig), и списание (planCardCraft) берут одно и то же число,
 * иначе интерфейс снова покажет одну цену, а спишется другая.
 */
function forgeDiscountedCost(user, recipe) {
  const out = { ...recipe.cost };
  const rubies = Number(recipe?.gain?.bloodRubies) || 0;
  if (rubies <= 0) return out;
  const level = Number(user?.buildings?.kuznitsa?.level) || 1;
  const disc = buildingDiscount(level);
  if (!(disc > 0)) return out;
  for (const [k, v] of Object.entries(out)) {
    out[k] = Math.max(1, Math.round(Number(v) * (1 - disc)));
  }
  return out;
}

/**
 * Источник начисления рубинов. НЕ 'shop_purchase': тот путь не ограничен
 * потолком, потому что там платят настоящими деньгами. Здесь платят золотом,
 * которое фармится, — значит общий дневной потолок обязателен.
 */
const RUBY_SOURCE = 'exchange';

/** Что можно менять. Алмазов и карт здесь нет: премиум-валюту мы не печатаем. */
const EXCHANGEABLE = Object.freeze(['gold', 'wood', 'stone', 'iron']);

/** Отдать две единицы — получить одну. Плата за то, что копил не то. */
const EXCHANGE_RATE = 2;

/**
 * Сколько единиц ресурсов можно обменять за сутки (решение владельца).
 * 500K → 1.5M: на высоких уровнях прежний потолок покрывал доли постройки,
 * и обмен переставал быть инструментом.
 */
const DAILY_CAP = 1_500_000;

/** Сколько раз в сутки можно взять один лот лавки — потолок, а не норма. */
const DAILY_CARD_LIMIT = 3;

/**
 * Рецепты карт призыва.
 *
 * `gold` повторяет цену золотого призыва, `surplus` собирается из ресурсов,
 * которым больше некуда деваться.
 */
const CARD_RECIPES = Object.freeze([
  Object.freeze({
    id: 'gold',
    // Карта за золото — 1M (решение владельца): цена золотого призыва отстала
    // от того, сколько золота приносит развитый замок.
    cost: Object.freeze({ gold: 1_000_000 }),
    gain: Object.freeze({ summonCards: 1 }),
    limit: DAILY_CARD_LIMIT,
  }),
  Object.freeze({
    id: 'surplus',
    // Цена лота поднята вместе с суточным потолком (решение владельца):
    // 60K на ресурс были ценой ранней игры и обесценивали карту.
    cost: Object.freeze({ wood: 300_000, stone: 300_000, iron: 300_000 }),
    gain: Object.freeze({ summonCards: 1 }),
    limit: DAILY_CARD_LIMIT,
  }),
  Object.freeze({
    id: 'crystals',
    cost: Object.freeze({ gold: 1_000_000 }),
    gain: Object.freeze({ crystals: SUMMON_CRYSTALS_SINGLE }),
    limit: 1,
  }),
  Object.freeze({
    id: 'bloodRubies',
    cost: Object.freeze({ gold: 1_000_000 }),
    gain: Object.freeze({ bloodRubies: 100 }),
    limit: 2,
  }),
]);

const deny = (code, error) => ({ ok: false, code, error });

// Сутки по UTC — тот же ключ, что у остальных дневных лимитов игры.
const { dayKey } = require('./utils/date-key');

/**
 * Состояние дневных лимитов игрока; пересоздаётся при смене суток.
 *
 * `lots` считает КАЖДЫЙ лот отдельно: карты, алмазы и рубины не должны делить
 * один счётчик, иначе покупка алмазов молча съедала бы дневные призывы.
 */
function ensureExchangeState(user, now = Date.now()) {
  const today = dayKey(now);
  const st = user.exchangeDaily;
  if (!st || st.day !== today) {
    user.exchangeDaily = { day: today, spent: 0, lots: {} };
  }
  if (!st || !st.lots || typeof st.lots !== 'object') user.exchangeDaily.lots = {};
  return user.exchangeDaily;
}

/** Дневной лимит обмена в ОТДАННЫХ единицах — одинаковый для всех. */
function dailyExchangeCap() {
  return DAILY_CAP;
}

/** Сколько ещё можно отдать сегодня. */
function remainingToday(user, now = Date.now()) {
  const st = ensureExchangeState(user, now);
  return Math.max(0, dailyExchangeCap(user) - (Number(st.spent) || 0));
}

/** Сколько раз ещё можно взять этот лот сегодня. */
function lotRemainingToday(user, recipeId, now = Date.now()) {
  const st = ensureExchangeState(user, now);
  const recipe = cardRecipe(recipeId);
  if (!recipe) return 0;
  return Math.max(0, recipe.limit - (Number(st.lots?.[recipe.id]) || 0));
}

/** Сколько получится из `amount` отданных единиц. Остаток игроку не возвращаем. */
function receiveFor(amount) {
  return Math.floor(Math.max(0, Math.floor(Number(amount) || 0)) / EXCHANGE_RATE);
}

/**
 * Проверить обмен ресурса на ресурс. Денег НЕ трогает — списывает вызывающий.
 *
 * Порядок проверок важен: сначала бесплатные (пары, курс, лимит) и только
 * потом наличие ресурса, чтобы отказ никогда не стоил игроку ничего.
 */
function planResourceSwap(user, { from, to, amount, now = Date.now() } = {}) {
  if (!user) return deny('EXCHANGE_NO_USER', 'Профиль не найден');
  if (!EXCHANGEABLE.includes(from) || !EXCHANGEABLE.includes(to)) {
    return deny('EXCHANGE_BAD_RESOURCE', 'Этот ресурс не обменивается');
  }
  if (from === to) return deny('EXCHANGE_SAME_RESOURCE', 'Выберите разные ресурсы');

  const give = Math.floor(Number(amount) || 0);
  if (give <= 0) return deny('EXCHANGE_BAD_AMOUNT', 'Укажите количество');
  if (give % EXCHANGE_RATE !== 0) {
    return deny('EXCHANGE_ODD_AMOUNT', `Количество кратно ${EXCHANGE_RATE}`);
  }

  const get = receiveFor(give);
  if (get <= 0) return deny('EXCHANGE_TOO_SMALL', `Минимум ${EXCHANGE_RATE} за обмен`);

  const left = remainingToday(user, now);
  if (give > left) {
    return deny('EXCHANGE_DAILY_LIMIT', `Сегодня осталось обменять ${left}`);
  }

  const have = Math.floor(Number(user.resources?.[from]) || 0);
  if (have < give) return deny('EXCHANGE_NOT_ENOUGH', 'Не хватает ресурса');

  return { ok: true, give, get, from, to };
}

/** Записать состоявшийся обмен в дневной лимит. */
function commitResourceSwap(user, give, now = Date.now()) {
  const st = ensureExchangeState(user, now);
  st.spent = (Number(st.spent) || 0) + Math.max(0, Math.floor(Number(give) || 0));
  return st;
}

/** Рецепт по идентификатору. */
function cardRecipe(id) {
  return CARD_RECIPES.find((r) => r.id === String(id || '')) || null;
}

/**
 * Проверить покупку лота лавки. Денег не трогает.
 *
 * Порядок тот же, что у обмена: сначала бесплатные проверки, деньги последними.
 */
function planCardCraft(user, { recipeId, now = Date.now() } = {}) {
  if (!user) return deny('EXCHANGE_NO_USER', 'Профиль не найден');
  const recipe = cardRecipe(recipeId);
  if (!recipe) return deny('EXCHANGE_BAD_RECIPE', 'Неизвестный рецепт');

  if (lotRemainingToday(user, recipe.id, now) <= 0) {
    return deny('EXCHANGE_CARD_LIMIT', `Сегодня лот закончился — лимит ${recipe.limit} в сутки`);
  }

  // Кровавые рубины имеют СВОЙ дневной потолок начисления (account-talents,
  // 300 в сутки со всех обычных источников). Проверяем его ДО списания: иначе
  // игрок платит миллион золота, а рубины молча срезаются потолком.
  const rubies = Number(recipe.gain.bloodRubies) || 0;
  if (rubies > 0 && bloodRubyDailyLeft(user, RUBY_SOURCE, now) < rubies) {
    return deny('EXCHANGE_RUBY_CAP', 'Дневной потолок кровавых рубинов уже набран');
  }

  const cost = forgeDiscountedCost(user, recipe);
  for (const [key, need] of Object.entries(cost)) {
    if (balanceOf(user, key) < need) {
      return deny('EXCHANGE_NOT_ENOUGH', 'Не хватает ресурсов');
    }
  }
  return { ok: true, recipe, cost, gain: { ...recipe.gain } };
}

/**
 * Где лежит ресурс. Кровавые рубины живут ОТДЕЛЬНЫМ полем профиля
 * (account-talents.js), а не внутри resources — проверять их там же, где
 * золото, значит всегда получать ноль.
 */
function balanceOf(user, key) {
  if (key === 'bloodRubies') return Math.floor(Number(user?.bloodRubies) || 0);
  return Math.floor(Number(user?.resources?.[key]) || 0);
}

/** Записать взятый лот в дневной лимит. */
function commitCardCraft(user, recipeId, now = Date.now()) {
  const st = ensureExchangeState(user, now);
  const id = cardRecipe(recipeId)?.id;
  if (!id) return st;
  st.lots[id] = (Number(st.lots[id]) || 0) + 1;
  return st;
}

/**
 * Всё, что нужно экрану: курс, лимиты, остатки и рецепты.
 *
 * Считает СЕРВЕР. Клиент печатает присланное — копия курса или лимита на
 * клиенте в этом проекте уже приводила к тому, что интерфейс обещал одно,
 * а списывалось другое.
 */
function publicExchangeConfig(user, now = Date.now()) {
  return {
    rate: EXCHANGE_RATE,
    resources: [...EXCHANGEABLE],
    daily: {
      cap: dailyExchangeCap(),
      left: remainingToday(user, now),
    },
    recipes: CARD_RECIPES.map((r) => {
      const rubies = Number(r.gain.bloodRubies) || 0;
      /**
       * ВТОРОЙ ПОТОЛОК (2.0.8).
       *
       * Жалоба игрока: «лимит один на всех, а не на аккаунт». Лимиты как раз
       * персональные (user.exchangeDaily, user.rubyEarnToday) — обманывал
       * экран. Рубиновый лот показывал «2 of 2 today», то есть «бери
       * сколько хочешь», а крафт отбивался дневным потолком НАЧИСЛЕНИЯ рубинов
       * (300 в сутки со всех источников), который игрок уже выбрал в боях.
       * Со стороны это выглядело как чужой, общий лимит.
       *
       * Поэтому лот, который платит рубинами, несёт и остаток этого потолка:
       * экран покажет настоящую причину до нажатия, а не после.
       */
      const capLeft = rubies > 0 ? bloodRubyDailyLeft(user, RUBY_SOURCE, now) : null;
      return {
        id: r.id,
        cost: forgeDiscountedCost(user, r),
        gain: { ...r.gain },
        limit: r.limit,
        left: lotRemainingToday(user, r.id, now),
        // null у лотов, которых потолок не касается — клиент их не помечает.
        // Обмен объявлен безлимитным (RUBY_UNCAPPED_SOURCES): bloodRubyDailyLeft
        // отдаёт Infinity, и лот НЕ несёт потолка вовсе — «обмен всегда доступен»
        // (решение владельца). Потолок показываем только там, где он реально бьёт.
        gainCapLeft: Number.isFinite(capLeft) ? capLeft : null,
        gainCapTotal: rubies > 0 && Number.isFinite(capLeft) ? BLOOD_RUBY_DAILY_CAP : null,
        gainCapBlocked: rubies > 0 && Number.isFinite(capLeft) ? capLeft < rubies : false,
      };
    }),
  };
}

module.exports = {
  EXCHANGEABLE,
  EXCHANGE_RATE,
  DAILY_CAP,
  DAILY_CARD_LIMIT,
  SUMMON_CRYSTALS_SINGLE,
  CARD_RECIPES,
  dayKey,
  ensureExchangeState,
  dailyExchangeCap,
  remainingToday,
  lotRemainingToday,
  balanceOf,
  receiveFor,
  planResourceSwap,
  commitResourceSwap,
  cardRecipe,
  planCardCraft,
  commitCardCraft,
  publicExchangeConfig,
};
