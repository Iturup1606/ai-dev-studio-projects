/**
 * Обменник осколков — лавка мирового босса (1.9.65).
 *
 * Валюта — ОСКОЛОК МИРОВОГО БОССА (материал world_boss_shard), тот самый, что
 * событие уже выдаёт за пороги личного урона и за место в суточном рейтинге.
 * Своей валюты у обменника нет и не нужно: осколок ровно для того и задуман,
 * чтобы менять его здесь на призывы, алмазы, материалы и ресурсы замка.
 *
 * Почему лимиты недельные, а не суточные: босс приходит три раза в сутки, и
 * суточный лимит заставлял бы заходить строго каждый день. Недельный позволяет
 * пропустить день без потери — но не даёт скупить всю витрину за один заход.
 *
 * ЦЕНЫ ПОСАЖЕНЫ НА НАГРАДЫ САМОГО СОБЫТИЯ, а не назначены на глаз.
 *
 * Что мировой босс уже выдаёт ДАРОМ за сутки при полном проходе порогов:
 * 280 000 золота, 100 алмазов, 2 карты призыва, 16 материалов и 10 осколков.
 * Плюс за место в суточном рейтинге: первое — 300 алмазов и 50 осколков,
 * десятое — 15 осколков, остальным по 3. Итого от 13 до 60 осколков в день,
 * от 91 до 420 в неделю.
 *
 * Отсюда главный вывод: продавать в обменнике то, что событие и так раздаёт,
 * почти бессмысленно — карта призыва за четыре дня осколков не нужна никому,
 * когда за пороги дают две карты КАЖДЫЙ день. Поэтому витрина перестроена
 * вокруг того, чего в игре взять больше негде.
 *
 * ГЛАВНЫЙ ЛОТ — закалочное ядро. Это валюта ковки снаряжения, и она НЕ
 * покупается ни за какие ресурсы: только дроп с боссов и глубоких этажей. Одна
 * вещь от нуля до +9 съедает 25 ядер при удачных попытках. Пять ядер в неделю
 * стоят 400 осколков — почти весь недельный доход первого места. Это цель, а
 * не мелочь на сдачу.
 *
 * Остальное — по курсу примерно один алмаз за осколок, то есть вровень с тем,
 * что событие платит напрямую. Обменник не удваивает экономику, он даёт ВЫБОР,
 * во что обратить добычу.
 *
 * Материалы и ресурсы замка — утешительная полка для тех, кто не тянет верхние
 * лоты. Их цены подняты вдвое (решение владельца): при прежних они уходили
 * почти даром и обесценивали добычу события.
 */

const {
  addMaterial, getMaterialAmount, canPayMaterials, payMaterials,
} = require('./materials');
const { MATERIALS_BY_RARITY } = require('./craft-config');

/** Чем платят: осколок мирового босса — обычный материал в инвентаре. */
const CURRENCY_MATERIAL = 'world_boss_shard';


/**
 * Витрина. limit — сколько раз за неделю можно купить лот.
 *
 * kind:
 *   resource — идёт в user.resources (gold/wood/stone/iron/crystals/summonCards)
 *   material — конкретный материал по идентификатору (закалочное ядро)
 *   rarity   — материалы кузницы ЗАДАННОЙ РЕДКОСТИ, разложенные по настоящим
 *              материалам так же, как это делают награды босса: common, rare и
 *              epic — это редкости, а не идентификаторы материалов
 */
const LOTS = [
  // ── ЗАКАЛОЧНЫЕ ЯДРА — главное, ради чего сюда ходят ──
  // Валюта ковки: её НЕЛЬЗЯ купить ни за какие ресурсы, только выбить с боссов
  // и глубоких этажей (см. gear-forging.js). Одна вещь от нуля до +9 съедает
  // 25 ядер, и это при удачных попытках. Именно этот лот даёт обменнику смысл.
  { id: 'temper_core', kind: 'material', key: 'temper_core', amount: 1, cost: 120, limit: 5 },
  { id: 'temper_core_pack', kind: 'material', key: 'temper_core', amount: 3, cost: 330, limit: 2 },

  // ── РУНЫ ПЕРЕКОВКИ — вторая валюта снаряжения (1.9.71) ──
  // Основной приток — вторая карта: 25 рун за попытку, 250 в день при полном
  // проходе. Лавка подстроена под этот масштаб (решение владельца): 500 рун в
  // неделю за 300 осколков — примерно четверть недельного дохода с карты.
  // Заметная добавка тому, кто карту не проходит, но не замена ей.
  // Поднимали amount, а не cost: курс к осколкам (0.6 осколка за руну) и так
  // честный, дешевить его незачем.
  { id: 'reforge_rune_pack', kind: 'material', key: 'reforge_rune', amount: 100, cost: 60, limit: 5 },

  // ── Призывы ──
  { id: 'summon_card', kind: 'resource', key: 'summonCards', amount: 1, cost: 100, limit: 3 },
  { id: 'summon_card_bundle', kind: 'resource', key: 'summonCards', amount: 5, cost: 450, limit: 1 },

  // ── Алмазы ──
  { id: 'crystals_small', kind: 'resource', key: 'crystals', amount: 50, cost: 50, limit: 4 },
  { id: 'crystals_big', kind: 'resource', key: 'crystals', amount: 200, cost: 190, limit: 2 },

  // ── Материалы кузницы (редкостью, как в наградах босса) ──
  // 2.0.22 (решение владельца): материалы в обменнике стоят по 500 осколков, а
  // эпический даёт ОДИН, не два — чтобы снаряжение нельзя было собрать закупкой,
  // минуя фарм. Обменник остаётся добавкой, а не заменой добыче.
  { id: 'mat_common', kind: 'rarity', key: 'common', amount: 10, cost: 500, limit: 10 },
  { id: 'mat_rare', kind: 'rarity', key: 'rare', amount: 5, cost: 500, limit: 8 },
  { id: 'mat_epic', kind: 'rarity', key: 'epic', amount: 1, cost: 500, limit: 4 },

  // ── Ресурсы замка: утешительная полка ──
  { id: 'res_gold', kind: 'resource', key: 'gold', amount: 150_000, cost: 20, limit: 10 },
  { id: 'res_wood', kind: 'resource', key: 'wood', amount: 60_000, cost: 16, limit: 10 },
  { id: 'res_stone', kind: 'resource', key: 'stone', amount: 60_000, cost: 16, limit: 10 },
  { id: 'res_iron', kind: 'resource', key: 'iron', amount: 40_000, cost: 18, limit: 10 },
];

const LOT_BY_ID = Object.fromEntries(LOTS.map((l) => [l.id, l]));

/** Ключ недели по UTC: понедельник — начало. */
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

/** Сколько осколков мирового босса у игрока. */
function getShards(user) {
  if (!user) return 0;
  return Math.max(0, Math.floor(getMaterialAmount(user, CURRENCY_MATERIAL) || 0));
}

/** Витрина для клиента: цены, лимиты и сколько ещё можно взять. */
function publicWorldBossShop(user, now = Date.now()) {
  const st = ensureShopState(user, now);
  const shards = getShards(user);
  return {
    currency: CURRENCY_MATERIAL,
    shards,
    week: st.week,
    // Когда лимиты обнулятся — считаем здесь, чтобы экран не делал этого сам
    // и не разошёлся с сервером.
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
        affordable: shards >= l.cost && left > 0,
      };
    }),
  };
}

/**
 * Покупка лота.
 *
 * Выдача идёт ПОСЛЕ списания и только если списание прошло — иначе при нехватке
 * осколков игрок получал бы товар бесплатно. Количество ограничено и остатком
 * недельного лимита, и осколками: просим 5, а хватает на 2 — берём 2 и честно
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

  const shards = getShards(user);
  const affordable = Math.floor(shards / lot.cost);
  if (affordable <= 0) {
    return { ok: false, error: 'NOT_ENOUGH_SHARDS', need: lot.cost, have: shards };
  }

  const count = Math.min(want, left, affordable);
  const spend = count * lot.cost;

  // Списание — ТОЛЬКО через payMaterials. Отрицательное начисление здесь не
  // работает: addMaterial обрезает count снизу нулём (Math.max(0, count)), и
  // попытка «начислить минус» молча ничего не списывала — обменник раздавал
  // товар бесплатно. Поймано тестом покупки, до выкладки.
  const cost = { [CURRENCY_MATERIAL]: spend };
  if (!canPayMaterials(user, cost)) {
    return { ok: false, error: 'NOT_ENOUGH_SHARDS', need: spend, have: shards };
  }
  payMaterials(user, cost);
  st.bought[lot.id] = bought + count;

  const total = lot.amount * count;
  const granted = { kind: lot.kind, key: lot.key, amount: total, materials: [] };
  if (lot.kind === 'resource') {
    if (!user.resources || typeof user.resources !== 'object') user.resources = {};
    user.resources[lot.key] = (user.resources[lot.key] || 0) + total;
  } else if (lot.kind === 'material') {
    // Конкретный материал по идентификатору — так продаются закалочные ядра.
    // Ветки не было, и лот списывал осколки, НЕ выдавая ничего: игрок платил в
    // пустоту. Поймано тестом покупки, до выкладки.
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
    shardsLeft: getShards(user),
    left: lot.limit - st.bought[lot.id],
  };
}

module.exports = {
  CURRENCY_MATERIAL,
  LOTS,
  LOT_BY_ID,
  weekKey,
  ensureShopState,
  getShards,
  publicWorldBossShop,
  buyWorldBossLot,
};
