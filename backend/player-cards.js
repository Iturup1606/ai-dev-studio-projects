/**
 * Компактные «карточки» игроков — производный индекс для списков и поиска.
 *
 * Зачем: профиль активного игрока ~85 КБ, и любой список (админка, друзья,
 * рефералы, конкурс, статистика) читал ПОЛНЫЕ профили всех игроков. На 250
 * игроках это 22 МБ на один запрос — вдвое выше лимита Upstash. Чанкование
 * (1.8.3) убрало падения, но 22 МБ трафика на вызов остались.
 *
 * Карточка — 300-400 Б: ровно те поля, которыми пользуются списки и поиск.
 * Полный профиль грузится только для того игрока, которого реально открыли или
 * мутируют.
 *
 * Свойства:
 *  - карточка ПРОИЗВОДНАЯ, не источник истины. Пусто/отстало — читатель падает
 *    на loadAllUsers (уже чанкованный), поэтому индекс не может «потерять» игрока;
 *  - пишется в той же единой точке, что ZSET-борта (saveDataToDisk), best-effort;
 *  - пишется ТОЛЬКО при изменении: в профиле лежит _cardHash последней записанной
 *    карточки. Частые сохранения (сбор ресурсов, таймеры) KV не трогают —
 *    иначе каждый сейв стоил бы лишнюю запись.
 */

const { displayLordName } = require('./lord-name');
const { DEFAULT_LORD_AVATAR } = require('./hero-migration');
const { playerGlory } = require('./glory');

/**
 * Версия схемы карточки. Поднимать при ЛЮБОМ изменении набора полей.
 *
 * Зачем: карточки живут в KV и переживают деплой. Когда гидрация лидербордов
 * перешла на карточки, в индексе лежали записи прежней схемы — без маркера
 * __card и без mapStages/topBuildings/seasonPvp*. Аксессоры приняли их за
 * профиль, heroCount вышел 0, и eligible выбросил из бортов почти всех: рейтинг
 * отдавал 1 запись вместо 50. Теперь карточка чужой версии считается
 * ОТСУТСТВУЮЩЕЙ: читатель берёт профиль, а индекс перезаписывается.
 */
// v5: + glory (слава игрока) — гильдейский лидерборд сортируется по сумме славы
// участников и теперь читается из карточек без полного loadAllUsers.
// v6: + frame (equippedFrame) — рейтинги рисуют рамку портрета; без поля в
// карточке читателю пришлось бы грузить профиль ради одной строки.
const CARD_VERSION = 6;

/**
 * Причина бана в карточке урезается: setAdminBan разрешает 300 символов, а в
 * кириллице это 600 байт — весь бюджет карточки. Алерту достаточно короткой
 * выжимки, полный текст остаётся в профиле и журнале действий. Профильный путь
 * (admin-liveops.banReasonOf) режет ТАК ЖЕ, иначе разъедется паритет.
 */
const BAN_REASON_MAX = 120;

/** Карточку можно использовать, только если она нашей схемы. */
function isUsableCard(card) {
  return !!card && card.__card === true && card.cardVersion === CARD_VERSION;
}

/** Сколько реальных денег занёс игрок (та же формула, что в admin-players). */
function realMoneyUsdOf(user) {
  const history = Array.isArray(user?.purchaseHistory) ? user.purchaseHistory : [];
  const sum = history
    .filter((p) => (p?.status || '') === 'fulfilled')
    .reduce((acc, p) => acc + (Number(p?.priceUsd ?? p?.amountUsd ?? 0) || 0), 0);
  return Math.round(sum * 100) / 100;
}

/**
 * Проекция профиля в карточку. heroPowerFn может бросить на битом профиле —
 * ловим, мощь тогда 0 (карточка всё равно полезна для поиска и списков).
 */
function buildPlayerCard(user, heroPowerFn) {
  if (!user?.id) return null;
  let power = 0;
  try { power = heroPowerFn ? Number(heroPowerFn(user)) || 0 : 0; } catch { power = 0; }
  let prosperity = 0;
  try {
    prosperity = Number(require('./buildings-progression').calcProsperity(user)) || 0;
  } catch { prosperity = 0; }

  // Производные от тяжёлых полей считаем ЗДЕСЬ и кладём числами: сами
  // mapProgress/buildings в карточку не попадают, иначе она станет копией профиля.
  let mapStages = 0;
  let topBuildings = [];
  try {
    const LB = require('./leaderboards');
    mapStages = LB.mapStagesCleared(user.mapProgress);
  } catch { mapStages = 0; }
  try {
    const BP = require('./buildings-progression');
    topBuildings = BP.BUILDING_IDS
      .map((id) => ({ id, level: BP.levelOf(user, id) }))
      .sort((a, b) => b.level - a.level)
      .slice(0, 3);
  } catch { topBuildings = []; }

  // Незавершённые оплаты — для алерта liveops «оплата прошла, награда не выдана».
  // Детали режем до 3 на игрока (сам алерт всё равно показывает не больше 20
  // глобально), а СЧЁТЧИК держим точный — он выводится в алерте как есть.
  const history = Array.isArray(user.purchaseHistory) ? user.purchaseHistory : [];
  const pending = history.filter((p) => {
    const status = String(p?.status || '');
    return status && status !== 'fulfilled';
  });
  const pendingPurchases = pending.slice(0, 3).map((p) => ({
    orderId: p.orderId || null,
    productId: p.productId || null,
    status: String(p.status || ''),
    usd: Number(p.finalPriceUsd ?? p.priceUsd) || 0,
    at: p.at || p.confirmedAt || null,
  }));

  // Админ-бан: поля в модели ПЛОСКИЕ (security.adminBanned/adminBanUntil/
  // adminBanAt, см. anti-cheat/security-profile.js). Прежняя карточка читала
  // несуществующий путь security.adminBan.banned и всегда отдавала false.
  const sec = user.security || {};
  const banUntil = sec.adminBanUntil || null;
  const banActive = !!sec.adminBanned && !(banUntil && Date.now() >= banUntil);

  const name = displayLordName(user);
  return {
    // Маркер формы: аксессоры лидербордов по нему понимают, что перед ними
    // карточка, и берут готовые производные вместо пересчёта из сырых полей.
    __card: true,
    cardVersion: CARD_VERSION,
    id: user.id,
    // Сезон, к которому относятся сезонные метрики карточки (процветание и
    // арена). Сезонный сброс ленивый: у не заходившего игрока в профиле лежат
    // прошлосезонные здания и рейтинг, и без этой отметки он занимал бы верх
    // таблиц нового сезона (см. leaderboards.inCurrentGameSeason).
    gameSeasonId: user.gameSeasonId || null,
    name,
    // firstName-алиас: потребители, которые зовут displayLordName(u), работают с
    // карточкой без правок (в ней уже готовое отображаемое имя).
    firstName: name,
    username: user.username || null,
    emailLower: user.emailLower || (user.email ? String(user.email).toLowerCase() : null),
    avatar: user.lordAvatarTemplateId || user.heroes?.[0]?.templateId || DEFAULT_LORD_AVATAR,
    // Рамка портрета — рейтинги рисуют её из карточки (2.x, запрос игроков).
    frame: user.equippedFrame || 'frame_none',
    gender: user.gender || 'male',
    lordLevel: user.lordLevel ?? user.level ?? 1,
    heroesCount: Array.isArray(user.heroes) ? user.heroes.length : 0,
    power,
    // Слава игрока (1.9.32) — гильдейский борт сортируется по сумме славы
    // членов; без неё в карточке читателю пришлось бы грузить профили.
    glory: playerGlory(user),
    prosperity,
    castleLevel: user.castleLevel || 1,
    arenaRating: user.arenaRating ?? 1000,
    seasonPoints: user.seasonPoints || 0,
    seasonPvpWins: user.seasonPvpWins || 0,
    seasonPvpLosses: user.seasonPvpLosses || 0,
    winsPvp: (user.winsByMode && Number(user.winsByMode.pvp)) || 0,
    wins: user.wins || 0,
    losses: user.losses || 0,
    pveTier: user.pveTier || 0,
    towerFloor: user.towerFloor || 0,
    mapStages,
    topBuildings,
    guildId: user.guildId || null,
    referredBy: user.referredBy || null,
    contestMonth: user.contestMonth ?? null,
    contestRefs: user.contestRefs || 0,
    crystals: Math.floor(user.resources?.crystals || 0),
    realMoneyUsd: realMoneyUsdOf(user),
    purchasesCount: (Array.isArray(user.purchaseHistory) ? user.purchaseHistory : [])
      .filter((p) => (p?.status || '') === 'fulfilled').length,
    lifetimeDiamonds: Number(user.lifetimeCrystalsPurchased || 0),
    lastPurchaseAt: (Array.isArray(user.purchaseHistory) ? user.purchaseHistory : [])
      .filter((p) => (p?.status || '') === 'fulfilled')
      .reduce((mx, p) => Math.max(mx, Number(p.at || p.fulfilledAt || 0)), 0) || null,
    lastActive: user.lastUpdate || user.updatedAt || null,
    // lastUpdate-алиас: фильтры «активные за N дней» (рассылка, сегменты,
    // сортировка списка админки) читают именно это поле профиля.
    lastUpdate: user.lastUpdate || user.updatedAt || 0,
    createdAt: user.createdAt || 0,
    lordNick: user.lordNick || null,
    banned: !!sec.adminBanned,
    banActive,
    bannedAt: sec.adminBanAt || null,
    // Причина нужна алерту «блокировки за сутки», режем до BAN_REASON_MAX.
    banReason: String(sec.adminBanReason || '').slice(0, BAN_REASON_MAX),
    openTickets: (Array.isArray(user.supportTickets) ? user.supportTickets : [])
      .filter((t) => (t?.status || 'open') === 'open').length,
    pendingPurchasesCount: pending.length,
    pendingPurchases,
  };
}

/** Дешёвый отпечаток карточки — по нему решаем, нужна ли запись в KV. */
function cardHash(card) {
  if (!card) return '';
  // JSON стабилен: ключи задаются литералом выше в фиксированном порядке.
  const json = JSON.stringify(card);
  let h = 5381;
  for (let i = 0; i < json.length; i += 1) {
    h = ((h << 5) + h + json.charCodeAt(i)) | 0;
  }
  return `${json.length}:${(h >>> 0).toString(36)}`;
}

/**
 * Хук записи карточки. Вызывается из saveDataToDisk рядом с
 * updateUserLeaderboards. Возвращает { ok, written } — written=false, когда
 * карточка не менялась (это нормальный и самый частый путь).
 */
async function updatePlayerCard(user, heroPowerFn, storage) {
  if (!user?.id || !storage || typeof storage.savePlayerCard !== 'function') {
    return { ok: false, written: false };
  }
  const card = buildPlayerCard(user, heroPowerFn);
  if (!card) return { ok: false, written: false };
  const hash = cardHash(card);
  if (user._cardHash === hash) return { ok: true, written: false };
  const res = await storage.savePlayerCard(user.id, card);
  // Не записалось (transient KV) — хеш НЕ обновляем, повторим на следующем сейве.
  if (res?.ok === false) return { ok: false, written: false };
  user._cardHash = hash;
  return { ok: true, written: true };
}

/** Разовое наполнение индекса карточек из полного снапшота игроков. */
async function backfillPlayerCards(usersMap, heroPowerFn, storage) {
  if (!storage || typeof storage.savePlayerCards !== 'function') return { ok: false, count: 0 };
  const cards = {};
  let count = 0;
  for (const u of Object.values(usersMap || {})) {
    const card = buildPlayerCard(u, heroPowerFn);
    if (!card) continue;
    cards[card.id] = card;
    count += 1;
  }
  if (!count) return { ok: true, count: 0 };
  const res = await storage.savePlayerCards(cards);
  return { ok: res?.ok !== false, count };
}

// Источник полного снапшота для самозалечивания индекса. Регистрируется один раз
// из server.js — так модуль не тянет server.js обратно (циклический require).
let healDeps = null;
/** @param {{ loadAllUsers: () => Promise<object|null>, heroPowerFn: Function }} deps */
function registerCardBackfillDeps(deps) {
  healDeps = deps && typeof deps.loadAllUsers === 'function' ? deps : null;
}

// Индекс не должен быть «почти полным»: карточка появляется при сохранении, а
// неактивный игрок мог не сохраняться месяц. Если читатели предпочтут неполный
// индекс профилям, такой игрок молча выпадет из списков — ровно тот класс багов,
// который мы и лечим. Поэтому: неполный индекс → null (читаем профили) + разовое
// самозалечивание в фоне.
const CARDS_COMPLETE_RATIO = 0.98;
let healInFlight = null;

function healPlayerCards(storage) {
  if (!healDeps || healInFlight) return;
  healInFlight = (async () => {
    try {
      const all = await healDeps.loadAllUsers();
      if (!all) return;
      const r = await backfillPlayerCards(all, healDeps.heroPowerFn, storage);
      console.log(`💾  player cards backfill: ${r.count} карточек`);
    } catch (e) {
      console.error('⚠️  healPlayerCards:', e.message);
    } finally {
      healInFlight = null;
    }
  })();
  // Serverless: лямбда замерзает сразу после ответа, и fire-and-forget работа
  // до конца не доживает — индекс так и не наполнился бы (та же ловушка, что с
  // un-awaited сохранением прогресса). Кладём наполнение в очередь запроса:
  // persistMiddleware дождётся его перед ответом. Плата — один запрос дольше на
  // время наполнения, зато ровно один раз.
  try {
    require('./request-persist').enqueueSave(healInFlight);
  } catch { /* вне контекста запроса (скрипты/тесты) — просто фоновая работа */ }
}

/**
 * Карточки всех игроков: { id → card } либо null, если индекс пуст, недоступен
 * или НЕПОЛОН (вызывающий падает на полный снапшот профилей).
 */
async function loadPlayerCards(storage) {
  if (!storage || typeof storage.loadAllPlayerCards !== 'function') return null;
  try {
    const raw = await storage.loadAllPlayerCards();
    // Карточки чужой схемы отбрасываем — иначе потребитель принял бы их за
    // профиль и молча получил бы нули (см. CARD_VERSION).
    const cards = raw
      ? Object.fromEntries(Object.entries(raw).filter(([, c]) => isUsableCard(c)))
      : null;
    const count = cards ? Object.keys(cards).length : 0;
    if (!count) {
      healPlayerCards(storage);
      return null;
    }
    if (typeof storage.countIndexedUsers === 'function') {
      const indexed = await storage.countIndexedUsers();
      if (indexed > 0 && count < Math.floor(indexed * CARDS_COMPLETE_RATIO)) {
        console.warn('[player-cards][incomplete]', JSON.stringify({ cards: count, indexed }));
        healPlayerCards(storage);
        return null; // читаем профили, пока индекс не догонит базу
      }
    }
    return cards;
  } catch (e) {
    console.error('⚠️  loadPlayerCards:', e.message);
    return null;
  }
}

module.exports = {
  CARD_VERSION,
  BAN_REASON_MAX,
  isUsableCard,
  buildPlayerCard,
  cardHash,
  updatePlayerCard,
  backfillPlayerCards,
  loadPlayerCards,
  registerCardBackfillDeps,
  realMoneyUsdOf,
  CARDS_COMPLETE_RATIO,
};
