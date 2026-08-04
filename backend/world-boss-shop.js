/**
 * Обменник охоты — магазин мирового босса (1.9.57).
 *
 * Событие теперь даёт собственную валюту — трофеи охоты (см. MILESTONES и
 * RANK_REWARDS в world-boss.js). Тратятся они только здесь: игрок сам решает,
 * во что обратить добычу — в призывы, алмазы, материалы кузницы, ресурсы или
 * осколки героев.
 *
 * Почему отдельная валюта, а не траты обычных материалов: обменник и сам выдаёт
 * материалы, и менять материалы на материалы бессмысленно. Плюс своя валюта
 * позволяет держать курс события независимо от экономики замка.
 *
 * Почему лимиты недельные, а не суточные: босс приходит три раза в сутки, и
 * суточный лимит заставлял бы заходить строго каждый день. Недельный даёт
 * пропустить день без потери — но не даёт скупить всё за один заход.
 *
 * Шкала цен. За сутки полного участия набегает 130 трофеев с порогов урона плюс
 * от 10 до 90 за место в рейтинге — то есть от 140 до 220 в день и примерно от
 * 1000 до 1500 в неделю. Недельная витрина целиком стоит около 3600: выкупить
 * всё нельзя даже топу, выбирать приходится всегда. Это и есть смысл обменника.
 */

const { addMaterial } = require('./materials');
const { MATERIALS_BY_RARITY } = require('./craft-config');

const TROPHY_FIELD = 'bossTrophies';

/**
 * Витрина. limit — сколько раз за неделю можно купить лот.
 *
 * kind:
 *   resource — идёт в user.resources (gold/crystals/summonCards/wood/stone/iron)
 *   rarity   — материалы кузницы ЗАДАННОЙ РЕДКОСТИ, разложенные по настоящим
 *              материалам ровно так же, как это делают награды босса: common,
 *              rare и epic — это редкости, а не идентификаторы материалов
 *   material — конкретный материал по идентификатору
 *
 * Осколки босса — это тоже материал (world_boss_shard), ровно тот же, что
 * выдают награды события. Отдельного счётчика у них нет: user.heroShards — это
 * карта {героя: сколько}, и класть туда число нельзя.
 */
const LOTS = [
  // ── Призывы: главный запрос игроков, поэтому лимит жёсткий ──
  {
    id: 'summon_card', kind: 'resource', key: 'summonCards', amount: 1, cost: 180, limit: 5,
  },
  {
    id: 'summon_card_bundle', kind: 'resource', key: 'summonCards', amount: 5, cost: 800, limit: 1,
  },

  // ── Алмазы ──
  { id: 'crystals_small', kind: 'resource', key: 'crystals', amount: 50, cost: 120, limit: 4 },
  { id: 'crystals_big', kind: 'resource', key: 'crystals', amount: 200, cost: 420, limit: 2 },

  // ── Материалы кузницы (редкостью, как в наградах босса) ──
  { id: 'mat_common', kind: 'rarity', key: 'common', amount: 10, cost: 40, limit: 10 },
  { id: 'mat_rare', kind: 'rarity', key: 'rare', amount: 5, cost: 90, limit: 8 },
  { id: 'mat_epic', kind: 'rarity', key: 'epic', amount: 2, cost: 200, limit: 4 },

  // ── Ресурсы замка: дёшево и много, это утешительный лот ──
  { id: 'res_gold', kind: 'resource', key: 'gold', amount: 150_000, cost: 60, limit: 10 },
  { id: 'res_wood', kind: 'resource', key: 'wood', amount: 60_000, cost: 45, limit: 10 },
  { id: 'res_stone', kind: 'resource', key: 'stone', amount: 60_000, cost: 45, limit: 10 },
  { id: 'res_iron', kind: 'resource', key: 'iron', amount: 40_000, cost: 55, limit: 10 },

  // ── Осколки босса: тот же материал, что дают награды события ──
  { id: 'boss_shards', kind: 'material', key: 'world_boss_shard', amount: 20, cost: 150, limit: 6 },
];

const LOT_BY_ID = Object.fromEntries(LOTS.map((l) => [l.id, l]));

/** Ключ недели по UTC: понедельник — начало. Тот же приём, что у суток босса. */
function weekKey(now = Date.now()) {
  const d = new Date(now);
  const day = (d.getUTCDay() + 6) % 7; // 0 = понедельник
  d.setUTCDate(d.getUTCDate() - day);
  return d.toISOString().slice(0, 10);
}

/** Счётчики покупок текущей недели. Смена недели обнуляет их лениво, при чтении. */
function ensureShopState(user, now = Date.now()) {
  if (!user) return { week: weekKey(now), bought: {} };
  const week = weekKey(now);
  if (!user.wbShop || user.wbShop.week !== week) {
    user.wbShop = { week, bought: {} };
  }
  if (!user.wbShop.bought || typeof user.wbShop.bought !== 'object') user.wbShop.bought = {};
  return user.wbShop;
}

function getTrophies(user) {
  return Math.max(0, Math.floor(user?.[TROPHY_FIELD] || 0));
}

/** Начислить трофеи. Возвращает сколько реально начислено. */
function addTrophies(user, amount) {
  const n = Math.max(0, Math.floor(amount || 0));
  if (!user || n <= 0) return 0;
  user[TROPHY_FIELD] = getTrophies(user) + n;
  return n;
}

/** Витрина для клиента: цены, лимиты и сколько ещё можно взять. */
function publicWorldBossShop(user, now = Date.now()) {
  const st = ensureShopState(user, now);
  const trophies = getTrophies(user);
  return {
    trophies,
    week: st.week,
    // Когда лимиты обнулятся — чтобы экран не считал это сам и не разошёлся.
    resetAt: Date.parse(`${weekKey(now)}T00:00:00Z`) + 7 * 24 * 3600 * 1000,
    lots: LOTS.map((l) => {
      const bought = Math.max(0, Math.floor(st.bought[l.id] || 0));
      const left = Math.max(0, l.limit - bought);
      return {
        id: l.id,
        kind: l.kind,
        key: l.key,
        amount: l.amount,
        cost: l.cost,
        limit: l.limit,
        left,
        affordable: trophies >= l.cost && left > 0,
      };
    }),
  };
}

/**
 * Покупка лота.
 *
 * Выдача идёт ПОСЛЕ списания и только если списание прошло — иначе при нехватке
 * трофеев игрок получал бы товар бесплатно. Количество ограничено и остатком
 * недельного лимита, и трофеями: просим 5, а хватает на 2 — берём 2 и честно
 * возвращаем, сколько получилось, вместо отказа целиком.
 */
function buyWorldBossLot(user, lotId, qty = 1, now = Date.now()) {
  const lot = LOT_BY_ID[lotId];
  if (!lot) return { ok: false, error: 'UNKNOWN_LOT' };
  if (!user) return { ok: false, error: 'NO_USER' };

  const want = Math.max(1, Math.min(99, Math.floor(Number(qty) || 1)));
  const st = ensureShopState(user, now);
  const bought = Math.max(0, Math.floor(st.bought[lot.id] || 0));
  const left = Math.max(0, lot.limit - bought);
  if (left <= 0) return { ok: false, error: 'LIMIT_REACHED', left: 0 };

  const trophies = getTrophies(user);
  const affordable = Math.floor(trophies / lot.cost);
  if (affordable <= 0) {
    return { ok: false, error: 'NOT_ENOUGH_TROPHIES', need: lot.cost, have: trophies };
  }

  const count = Math.min(want, left, affordable);
  const spend = count * lot.cost;

  user[TROPHY_FIELD] = trophies - spend;
  st.bought[lot.id] = bought + count;

  const total = lot.amount * count;
  const granted = { kind: lot.kind, key: lot.key, amount: total, materials: [] };
  if (lot.kind === 'resource') {
    if (!user.resources || typeof user.resources !== 'object') user.resources = {};
    user.resources[lot.key] = (user.resources[lot.key] || 0) + total;
  } else if (lot.kind === 'material') {
    addMaterial(user, lot.key, total);
    granted.materials.push({ id: lot.key, n: total });
  } else if (lot.kind === 'rarity') {
    // Раскладываем по настоящим материалам этой редкости — тем же перебором,
    // что и награды события, чтобы игрок получал разнообразный набор, а не
    // десять одинаковых камней.
    const pool = MATERIALS_BY_RARITY[lot.key] || [];
    if (!pool.length) return { ok: false, error: 'UNKNOWN_RARITY' };
    const perId = {};
    for (let i = 0; i < total; i += 1) {
      const id = pool[i % pool.length];
      perId[id] = (perId[id] || 0) + 1;
    }
    for (const [id, n] of Object.entries(perId)) {
      addMaterial(user, id, n);
      granted.materials.push({ id, n });
    }
  }

  return {
    ok: true,
    lotId: lot.id,
    count,
    spent: spend,
    granted,
    trophiesLeft: getTrophies(user),
    left: lot.limit - st.bought[lot.id],
  };
}

module.exports = {
  TROPHY_FIELD,
  LOTS,
  LOT_BY_ID,
  weekKey,
  ensureShopState,
  getTrophies,
  addTrophies,
  publicWorldBossShop,
  buyWorldBossLot,
};
