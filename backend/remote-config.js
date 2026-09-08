/**
 * Правка баланса без деплоя.
 *
 * Раньше любая настройка (кап алмазов, цены крафта, шансы призыва, сложность
 * данжа) была константой в коде: изменение = коммит + деплой + ожидание сборки.
 * Здесь — тонкий слой оверрайдов поверх тех же констант:
 *
 *   const cap = cfg('economy.crystalDayCap', ECON_DAY_CRYSTAL_CAP_TOTAL);
 *
 * Если оверрайда нет — возвращается значение из кода, поэтому подключать можно
 * постепенно и безопасно. Значения хранятся в KV (aob:config), кэш 30 секунд,
 * менять может только владелец. Белый список ниже — единственный источник
 * правды: что не описано, то поменять нельзя (защита от опечатки в ключе и от
 * записи произвольных полей).
 */
const CONFIG_KEY = 'aob:config';
const CACHE_TTL_MS = 30 * 1000;

/**
 * Белый список настраиваемых значений.
 * type: 'number' | 'boolean'; min/max — жёсткие границы (защита от «0 алмазов
 * за победу» или «×1000 к дропу» по ошибке).
 */
const SCHEMA = {
  'economy.crystalDayCap': {
    type: 'number', min: 0, max: 5000, group: 'Экономика',
    label: 'Дневной кап наградных алмазов', hint: 'Сколько 💎 игрок может получить за сутки со всех источников.',
  },
  'economy.chestCrystalMax': {
    type: 'number', min: 0, max: 500, group: 'Экономика',
    label: 'Максимум алмазов из сундука', hint: 'Верхняя граница 💎 за один сундук.',
  },
  'economy.referralRewardCrystals': {
    type: 'number', min: 0, max: 1000, group: 'Экономика',
    label: 'Награда за реферала (алмазы)', hint: 'Сколько 💎 получает пригласивший.',
  },
  'summon.legendaryChance': {
    type: 'number', min: 0, max: 100, group: 'Призыв',
    label: 'Шанс легенды, %', hint: 'Кристальный алтарь.',
  },
  'summon.pityMax': {
    type: 'number', min: 1, max: 200, group: 'Призыв',
    label: 'Гарант легенды через N призывов', hint: 'Счётчик невезения на кристальном алтаре.',
  },
  'dungeon.hardFloor': {
    type: 'number', min: 10, max: 1000, group: 'Сложность',
    label: 'Этаж начала крутой зоны', hint: 'С этого этажа сложность данжа растёт быстрее.',
  },
  'dungeon.hardSlope': {
    type: 'number', min: 0.05, max: 3, group: 'Сложность',
    label: 'Прирост сложности за этаж', hint: 'В крутой зоне. Больше — резче стена.',
  },
  'dungeon.tailSlope': {
    type: 'number', min: 0.02, max: 0.045, group: 'Сложность',
    label: 'Прирост сложности хвоста данжа', hint: 'После 500 этажа, за этаж. Меньше — мягче глубокие этажи (длиннее бои).',
  },
  'pvp.dailyLimit': {
    type: 'number', min: 1, max: 100, group: 'PvP',
    label: 'Боёв арены в день', hint: 'Дневной пул PvP-боёв.',
  },
  'events.dropMultiplier': {
    type: 'number', min: 0.1, max: 10, group: 'Ивенты',
    label: 'Множитель наград', hint: 'Общий множитель наград за бои: 2 = «x2 дропа».',
  },
  'events.active': {
    type: 'boolean', group: 'Ивенты',
    label: 'Ивент включён', hint: 'Пока выключен, множитель наград не применяется.',
  },
  // ── Акции (1.9.37). Включаются прямо из панели, без выкладки. ──
  'promo.weeklyLegendary': {
    type: 'boolean', group: 'Акции',
    label: 'Легендарки недели',
    hint: 'Три легендарных героя за $30 (якорь $60). Ротация раз в неделю, лимит 1 покупка каждого.',
  },
  'promo.mythicDaily': {
    type: 'boolean', group: 'Акции',
    label: 'Мифики дня',
    hint: 'Три мифических героя за $60 (якорь $120, −50%). Живёт одни сутки, лимит 3 покупки одного героя.',
  },
  'promo.mythicDailyPriceUsd': {
    type: 'number', min: 1, max: 500, group: 'Акции',
    label: 'Цена мификов, $', hint: 'Зачёркнутая цена считается как двойная от этой.',
  },
  'promo.mythicDailyLimit': {
    type: 'number', min: 1, max: 10, group: 'Акции',
    label: 'Лимит покупок одного мифика', hint: 'Сколько раз за сутки можно купить одного и того же героя.',
  },
  'promo.freeSkillReset': {
    type: 'boolean', group: 'Акции',
    label: 'Бесплатный сброс навыков', hint: 'Акция: бесплатный сброс навыков и экспертизы героя с полным возвратом алмазов.',
  },
  'promo.freeSkillResetEndsAt': {
    type: 'number', min: 0, group: 'Акции',
    label: 'Конец акции сброса навыков', hint: 'Unix ms. После этой даты кнопка скрывается, остаток попыток сгорает.',
  },
  'promo.freeSkillResetAttempts': {
    type: 'number', min: 1, max: 10, group: 'Акции',
    label: 'Попыток бесплатного сброса', hint: 'Сколько бесплатных сбросов на ИГРОКА даёт акция (не на героя).',
  },
};

let cache = null;
let cacheAt = 0;
let storageRef = null;

function init(storage) {
  storageRef = storage || null;
}

function invalidate() {
  cache = null;
  cacheAt = 0;
}

/** Приводим значение к типу схемы и зажимаем в границы. null — значение невалидно. */
function coerce(key, raw) {
  const meta = SCHEMA[key];
  if (!meta) return null;
  if (meta.type === 'boolean') {
    if (typeof raw === 'boolean') return raw;
    if (raw === 'true' || raw === 1 || raw === '1') return true;
    if (raw === 'false' || raw === 0 || raw === '0') return false;
    return null;
  }
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  if (meta.min != null && n < meta.min) return null;
  if (meta.max != null && n > meta.max) return null;
  return n;
}

/** Фоновое обновление кэша: геттер cfg() синхронный и ждать KV не может. */
function refresh() {
  if (!storageRef || !storageRef.useKv || typeof storageRef.getRedis !== 'function') return;
  const now = Date.now();
  if (cacheAt && now - cacheAt < CACHE_TTL_MS) return;
  cacheAt = now; // помечаем сразу, чтобы не запускать десяток параллельных чтений
  Promise.resolve()
    .then(async () => {
      const redis = storageRef.getRedis();
      if (!redis) return;
      const raw = await redis.get(CONFIG_KEY);
      const parsed = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : {};
      cache = parsed && typeof parsed === 'object' ? parsed : {};
    })
    .catch((e) => console.warn('⚠️  remote-config refresh:', e.message));
}

/**
 * Значение настройки. Синхронный — вызывается из горячего игрового кода.
 * @param {string} key      ключ из SCHEMA
 * @param {*} fallback      значение из кода (используется, если оверрайда нет)
 */
function cfg(key, fallback) {
  refresh();
  if (!cache || !(key in cache)) return fallback;
  const value = coerce(key, cache[key]);
  return value == null ? fallback : value;
}

/** Текущие оверрайды + схема — для редактора в панели. */
async function readAll() {
  if (storageRef && storageRef.useKv && typeof storageRef.getRedis === 'function') {
    try {
      const redis = storageRef.getRedis();
      const raw = redis ? await redis.get(CONFIG_KEY) : null;
      const parsed = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : {};
      cache = parsed && typeof parsed === 'object' ? parsed : {};
      cacheAt = Date.now();
    } catch (e) {
      console.warn('⚠️  remote-config read:', e.message);
    }
  }
  return { overrides: { ...(cache || {}) }, schema: SCHEMA };
}

/**
 * Применить изменения. Принимает только ключи из SCHEMA и валидные значения.
 * Значение null/'' удаляет оверрайд (возврат к константе из кода).
 * @returns {{applied: object, rejected: object}}
 */
async function writeAll(patch) {
  const current = { ...((await readAll()).overrides) };
  const applied = {};
  const rejected = {};
  for (const [key, raw] of Object.entries(patch || {})) {
    if (!SCHEMA[key]) { rejected[key] = 'неизвестный ключ'; continue; }
    if (raw === null || raw === '' || raw === undefined) {
      delete current[key];
      applied[key] = null; // сброс к значению из кода
      continue;
    }
    const value = coerce(key, raw);
    if (value == null) {
      const m = SCHEMA[key];
      rejected[key] = m.type === 'boolean' ? 'ожидается да/нет' : `допустимо от ${m.min} до ${m.max}`;
      continue;
    }
    current[key] = value;
    applied[key] = value;
  }
  if (storageRef && storageRef.useKv && typeof storageRef.getRedis === 'function') {
    try {
      const redis = storageRef.getRedis();
      if (redis) await redis.set(CONFIG_KEY, JSON.stringify(current));
    } catch (e) {
      console.warn('⚠️  remote-config write:', e.message);
      throw e;
    }
  }
  cache = current;
  cacheAt = Date.now();
  return { applied, rejected, overrides: current };
}

module.exports = { init, cfg, readAll, writeAll, invalidate, SCHEMA, CONFIG_KEY, _coerce: coerce };
