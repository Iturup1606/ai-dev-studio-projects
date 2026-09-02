/**
 * Сборка таблиц лидеров (мощь, этажи, PvP, гильдии).
 *
 * Два пути чтения:
 *  - legacy: полный скан карты игроков + sort (build*Leaderboard) — работает
 *    всегда, используется как fallback.
 *  - ZSET (get*Leaderboard): рейтинги лежат в Redis ZSET (score = метрика,
 *    member = userId) через storage.zaddLeaderboard/ztopLeaderboard. Топ-N
 *    читается без полного скана; записи гидрируются из in-memory users или
 *    storage.loadUser по id. При пустом ZSET — lazy backfill из полного
 *    снапшота (loadAllUsers) и дальше чтение из ZSET.
 *
 * Актуальность ZSET поддерживается хуком updateUserLeaderboards(user,
 * heroPowerFn, storage) — его вызывает server.js после изменений метрик
 * (бои: wins/towerFloor/pveTier, герои: power, здания: prosperity). Плюс
 * чтение самозалечивается: гидрированные записи пересчитываются из свежих
 * записей игроков, а «призраки» удалённых аккаунтов отбрасываются.
 */

const glory = require('./glory');

function defaultMapProgress() {
  return { forest: 0, desert: -1, winter: -1 };
}

function mapStagesCleared(mapProgress) {
  const mp = mapProgress || defaultMapProgress();
  return Object.values(mp).reduce((sum, v) => sum + Math.max(0, (v ?? -1) + 1), 0);
}

// ── Аксессоры формы записи ───────────────────────────────────────────────────
// Гидрация топа может дать ПРОФИЛЬ (тяжёлый, ~85-300 КБ) или КАРТОЧКУ (~700 Б,
// player-cards.js). Синтезировать фальшивые heroes/buildings, чтобы мапперы
// «поверили» карточке, нельзя — это хрупко (особенно calcProsperity из уровней
// зданий). Вместо этого все производные чтения идут через аксессоры: у карточки
// значение уже посчитано при записи, у профиля считается как раньше.
// Паритет обоих путей закреплён тестом leaderboard-card-parity.
const isCardShape = (u) => !!u && u.__card === true;

function heroCountOf(u) {
  return isCardShape(u) ? Number(u.heroesCount || 0) : (u.heroes || []).length;
}

function powerOf(u, heroPowerFn) {
  if (isCardShape(u)) return Number(u.power || 0);
  return heroPowerFn ? heroPowerFn(u) : 0;
}

/**
 * Сезонные борта (застройка, арена) показывают ТОЛЬКО игроков текущего
 * игрового сезона.
 *
 * Сезонный сброс ленивый — он срабатывает при заходе игрока. Пока лидер
 * прошлого сезона не зашёл, в его профиле лежат прежние здания и рейтинг, и
 * без этой проверки он держал бы первое место нового сезона с застройкой,
 * которой у него уже нет. Несезонные борта (мощь, этажи, победы) сброса не
 * знают и фильтра не требуют.
 */
function inCurrentGameSeason(u, now = Date.now()) {
  const own = u?.gameSeasonId || null;
  // Отметки нет (легаси-профиль, тестовая фикстура) — не знаем, значит не
  // выбрасываем: молча опустевший рейтинг хуже одного лишнего участника.
  if (!own) return true;
  const { currentGameSeason } = require('./game-season');
  return own === currentGameSeason(now).seasonId;
}

function prosperityOf(u) {
  if (isCardShape(u)) return Number(u.prosperity || 0);
  return require('./buildings-progression').calcProsperity(u);
}

function mapStagesOf(u) {
  return isCardShape(u) ? Number(u.mapStages || 0) : mapStagesCleared(u.mapProgress);
}

// Аватар: в профиле это lordAvatarTemplateId с фолбэком на первого героя, в
// карточке — готовое поле avatar (посчитано той же формулой при записи).
function avatarOf(u) {
  return isCardShape(u) ? (u.avatar || DEFAULT_LORD_AVATAR) : effectiveLordAvatarId(u);
}

// Рамка портрета: у профиля — equippedFrame, у карточки — готовое поле frame.
// Старые записи без поля читаются как frame_none (без рамки, как раньше).
function frameOf(u) {
  return isCardShape(u) ? (u.frame || 'frame_none') : (u.equippedFrame || 'frame_none');
}

function topBuildingsOf(u) {
  if (isCardShape(u)) return Array.isArray(u.topBuildings) ? u.topBuildings : [];
  const BP = require('./buildings-progression');
  return BP.BUILDING_IDS
    .map((id) => ({ id, level: BP.levelOf(u, id) }))
    .sort((x, y) => y.level - x.level)
    .slice(0, 3);
}

// Рейтинг «Данж» (1.5.8): сортировка по ГЛУБИНЕ подземелья (pveTier), а не по
// победам/башне. Башня и карта — только тай-брейки при равной глубине. Множители
// подобраны так, что глубина всегда доминирует (pveTier·1e6 ≫ towerFloor·1e3).
function floorSortScore(user) {
  const tower = user.towerFloor || 0;
  const pve = user.pveTier || 0;
  const map = mapStagesOf(user);
  return pve * 1_000_000 + tower * 1_000 + map;
}

// Рейтинг «Чемпионы»/«Афродиты» (1.5.8): считаются ТОЛЬКО победы в PvP
// (user.winsByMode.pvp), а не суммарные. Tie-break — глубина данжа. Композит в
// одно число для ZSET.
const WINS_TIER_FACTOR = 1000;
function pvpWinsOf(user) {
  if (isCardShape(user)) return Number(user.winsPvp || 0);
  return (user.winsByMode && Number(user.winsByMode.pvp)) || 0;
}
function winsSortScore(user) {
  const tier = Math.min(Math.max(user.pveTier || 0, 0), WINS_TIER_FACTOR - 1);
  return pvpWinsOf(user) * WINS_TIER_FACTOR + tier;
}

const { DEFAULT_LORD_AVATAR } = require('./hero-migration');
const { isTestAccount } = require('./guest-auth');

function effectiveLordAvatarId(user) {
  return user.lordAvatarTemplateId || user.heroes?.[0]?.templateId || DEFAULT_LORD_AVATAR;
}

// ── Единые мапперы записей: общие для legacy-строителей и ZSET-чтения,
// чтобы форма ответа не расходилась между путями. ──

function powerEntry(u, heroPowerFn) {
  const { displayLordName } = require('./lord-name');
  return {
    id: u.id,
    firstName: displayLordName(u),
    lordAvatarTemplateId: avatarOf(u),
    frame: frameOf(u),
    power: powerOf(u, heroPowerFn),
    heroCount: heroCountOf(u),
    wins: u.wins || 0,
    losses: u.losses || 0,
  };
}

function prosperityEntry(u) {
  const { displayLordName } = require('./lord-name');
  return {
    id: u.id,
    firstName: displayLordName(u),
    lordAvatarTemplateId: avatarOf(u),
    frame: frameOf(u),
    prosperity: prosperityOf(u),
    castleLevel: u.castleLevel || 1,
    topBuildings: topBuildingsOf(u),
  };
}

function floorEntry(u) {
  const { displayLordName } = require('./lord-name');
  return {
    id: u.id,
    firstName: displayLordName(u),
    lordAvatarTemplateId: avatarOf(u),
    frame: frameOf(u),
    towerFloor: u.towerFloor || 0,
    pveTier: u.pveTier || 0,
    mapStages: mapStagesOf(u),
    score: floorSortScore(u),
  };
}

function winsEntry(u) {
  const { displayLordName } = require('./lord-name');
  return {
    id: u.id,
    firstName: displayLordName(u),
    lordAvatarTemplateId: avatarOf(u),
    frame: frameOf(u),
    wins: pvpWinsOf(u),           // «Чемпионы» ранжируются по PvP-победам
    gender: u.gender || 'male',
  };
}

function hasHeroes(u) {
  return heroCountOf(u) > 0;
}

function buildPowerLeaderboard(users, heroPowerFn, limit = 50) {
  return Object.values(users)
    .filter((u) => hasHeroes(u) && !isTestAccount(u.id))
    .map((u) => powerEntry(u, heroPowerFn))
    .sort((a, b) => b.power - a.power)
    .slice(0, limit)
    .map((entry, i) => ({ ...entry, rank: i + 1 }));
}

/**
 * Рейтинг сезона по очкам процветания: кто быстрее отстроил город за 30 дней.
 * Очки считаются ИЗ уровней зданий, поэтому подделать их нельзя.
 */
function buildProsperityLeaderboard(users, limit = 50) {
  const BP = require('./buildings-progression');
  return Object.values(users)
    .filter((u) => !isTestAccount(u.id))
    .map((u) => prosperityEntry(u))
    .filter((row) => row.prosperity > 0)
    .sort((a, b) => b.prosperity - a.prosperity)
    .slice(0, limit)
    .map((entry, i) => ({ ...entry, rank: i + 1 }));
}

function buildFloorLeaderboard(users, limit = 50) {
  return Object.values(users)
    .filter((u) => hasHeroes(u) && !isTestAccount(u.id))
    .map((u) => floorEntry(u))
    .sort((a, b) => b.score - a.score || b.towerFloor - a.towerFloor)
    .slice(0, limit)
    .map((entry, i) => ({ ...entry, rank: i + 1 }));
}

function buildWinsLeaderboard(users, limit = 50) {
  // Сортировка по PvP-победам (как и отображение winsEntry) — раньше сортировали
  // по ОБЩИМ победам, и данж-гриндер обгонял топ PvP при выводе PvP-чисел.
  return Object.values(users)
    .filter((u) => hasHeroes(u) && !isTestAccount(u.id))
    .sort((a, b) => pvpWinsOf(b) - pvpWinsOf(a) || (b.pveTier || 0) - (a.pveTier || 0))
    .slice(0, limit)
    .map((u, i) => ({ ...winsEntry(u), rank: i + 1 }));
}

function buildAphroditesLeaderboard(users, limit = 50) {
  return Object.values(users)
    .filter((u) => hasHeroes(u) && !isTestAccount(u.id) && u.gender === 'female')
    .sort((a, b) => pvpWinsOf(b) - pvpWinsOf(a) || (b.pveTier || 0) - (a.pveTier || 0))
    .slice(0, limit)
    .map((u, i) => ({ ...winsEntry(u), rank: i + 1 }));
}

function buildGuildLeaderboard(guilds, users, heroPowerFn, limit = 30) {
  // Ростер строим по guildId (авторитетно) из ВСЕХ юзеров — g.members мог быть
  // неполным (десинк guildId/members или незагруженные из KV), из-за чего «мощь
  // всего состава» занижалась. Fallback на g.members, если по guildId никого нет.
  // Записи могут быть КАРТОЧКАМИ (power/glory посчитаны при записи) — аксессор
  // powerOf берёт готовое число, для профилей считает heroPowerFn как раньше.
  const byGuild = {};
  for (const u of Object.values(users || {})) {
    if (u && u.guildId) (byGuild[u.guildId] = byGuild[u.guildId] || []).push(u);
  }
  return Object.values(guilds || {})
    .map((g) => {
      const memberUsers = (byGuild[g.id] && byGuild[g.id].length)
        ? byGuild[g.id]
        : (g.members || []).map((id) => users[id]).filter(Boolean);
      const totalPower = memberUsers.reduce((sum, u) => sum + powerOf(u, heroPowerFn), 0);
      // Слава альянса (1.9.32) — сумма славы участников: именно она сортирует
      // таблицу, мощь показывается рядом как второй показатель.
      const totalGlory = glory.allianceGlory(memberUsers);
      const totalDamage = Object.values(g.boss?.damageLog || {}).reduce((s, v) => s + (v || 0), 0);
      return {
        id: g.id,
        name: g.name,
        icon: g.icon || '🛡️',
        memberCount: Math.max(memberUsers.length, g.members?.length || 0),
        maxMembers: g.maxMembers || 20,
        totalPower,
        glory: totalGlory,
        avgPower: memberUsers.length ? Math.round(totalPower / memberUsers.length) : 0,
        bossLevel: g.boss?.level || 1,
        bossDefeated: g.boss?.defeatedCount || 0,
        raidDamage: totalDamage,
      };
    })
    .filter((g) => g.memberCount > 0)
    // Рейтинг альянсов — по СЛАВЕ (решение владельца), мощь остаётся вторым
    // критерием при равенстве.
    .sort((a, b) => b.glory - a.glory || b.totalPower - a.totalPower || b.bossDefeated - a.bossDefeated)
    .slice(0, limit)
    .map((entry, i) => ({ ...entry, rank: i + 1 }));
}

// ── ZSET-рейтинги ──
// Борды: power (мощь), floors (этажи/PvE), wins (PvP), prosperity (застройка),
// aphrodites (PvP среди женских персонажей — тот же скор, отдельный ZSET).
// Гильдейский борт в ZSET не переведён: скор гильдии — агрегат по живым
// member'ам и boss-логу (пересчёт при любом изменении состава/мощи), ключи
// другого домена (guildId), топ мал (≤30) и всё равно требует join с guild
// blob — выгоды от ZSET нет, оставлен на legacy-пути.

// pvp (1.8.3): борт по arenaRating. Раньше и рейтинг арены, и подбор соперников
// строились полным снапшотом всех игроков — при 250 профилях mget перестал
// влезать в лимит Upstash, и оба места молча схлопывались до in-memory карты
// инстанса (2-3 человека). Теперь топ и «10 выше / 10 ниже» читаются из ZSET.
const LEADERBOARD_BOARDS = ['power', 'floors', 'wins', 'prosperity', 'aphrodites', 'pvp'];

// Композит для ZSET: рейтинг доминирует, сезонные очки — тай-брейк (как в
// сортировке legacy-строителя buildPvpLeaderboard). seasonPoints кап 1e5, чтобы
// не переехать в следующий шаг рейтинга.
const PVP_POINTS_CAP = 100_000;
function pvpSortScore(user) {
  const rating = Number(user.arenaRating);
  const base = Number.isFinite(rating) ? rating : 1000;
  const points = Math.min(Math.max(Number(user.seasonPoints) || 0, 0), PVP_POINTS_CAP - 1);
  return base * PVP_POINTS_CAP + points;
}

function pvpEntry(u, heroPowerFn) {
  const { displayLordName } = require('./lord-name');
  return {
    id: u.id,
    firstName: displayLordName(u),
    lordAvatarTemplateId: avatarOf(u),
    frame: frameOf(u),
    arenaRating: u.arenaRating ?? 1000,
    seasonPoints: u.seasonPoints || 0,
    power: powerOf(u, heroPowerFn),
    wins: u.seasonPvpWins || 0,
    losses: u.seasonPvpLosses || 0,
  };
}

/**
 * Скоры игрока по всем бордам. null — игрок НЕ входит в борт (нужен zrem):
 * тестовые аккаунты, нет героев (power/floors/wins/aphrodites), нулевое
 * процветание (prosperity), не female (aphrodites). Фильтры совпадают с
 * legacy-строителями.
 */
function leaderboardScores(user, heroPowerFn) {
  const eligible = hasHeroes(user) && !isTestAccount(user.id);
  const seasonal = inCurrentGameSeason(user);
  const prosperity = isTestAccount(user.id) || !seasonal ? 0 : prosperityOf(user);
  return {
    power: eligible ? powerOf(user, heroPowerFn) : null,
    floors: eligible ? floorSortScore(user) : null,
    wins: eligible ? winsSortScore(user) : null,
    prosperity: prosperity > 0 ? prosperity : null,
    aphrodites: eligible && user.gender === 'female' ? winsSortScore(user) : null,
    pvp: eligible && seasonal ? pvpSortScore(user) : null,
  };
}

/**
 * Хук обновления ZSET при изменении метрик игрока. Best-effort: никогда не
 * бросает и не блокирует игровую логику. Вызывать из server.js после боёв,
 * апгрейда зданий, изменений героев (или централизованно после saveUser).
 */
async function updateUserLeaderboards(user, heroPowerFn, storage) {
  if (!user?.id || !storage || typeof storage.zaddLeaderboard !== 'function') return { ok: false };
  const scores = leaderboardScores(user, heroPowerFn);
  // 1.5.8: пишем в ZSET ТОЛЬКО изменившиеся борды. Раньше каждое сохранение
  // (в т.ч. сбор ресурсов, не меняющий power/wins) слало 5 KV-записей — большой
  // расход на Upstash-лимите. _lbScores — последние запушенные скоры (в профиле).
  const prev = user._lbScores || {};
  const synced = { ...prev };
  let changed = false;
  for (const board of LEADERBOARD_BOARDS) {
    const s = scores[board];
    if (prev[board] === s) continue; // скор борда не изменился — KV не трогаем
    try {
      const r = s == null
        ? await storage.zremLeaderboard(board, user.id)
        : await storage.zaddLeaderboard(board, user.id, s);
      // storage-функции best-effort и НЕ бросают — смотрим на {ok}. Без этой
      // проверки transient-сбой Upstash навсегда помечал борт синхронизированным
      // (prev[board] === s → пропуск), и игрок пропадал из рейтинга до тех пор,
      // пока его скор снова не изменится.
      if (r?.ok === false) continue; // не записалось — повторим при следующем сейве
      synced[board] = s;
      changed = true;
    } catch { /* best-effort: борт повторим при следующем сохранении */ }
  }
  if (changed) user._lbScores = synced;
  return { ok: true };
}

/** Убрать игрока из всех ZSET-бордов (при удалении аккаунта). */
async function removeUserFromLeaderboards(userId, storage) {
  if (!userId || !storage || typeof storage.zremLeaderboard !== 'function') return { ok: false };
  for (const board of LEADERBOARD_BOARDS) {
    try { await storage.zremLeaderboard(board, userId); } catch { /* best-effort */ }
  }
  return { ok: true };
}

/**
 * Миграция: разовое наполнение ZSET из полной карты игроков. Вызывается
 * лениво при первом чтении пустого борта; можно вызвать и вручную из
 * админки/скрипта. Возвращает счётчики записанных member'ов по бордам.
 */
async function backfillLeaderboards(usersMap, heroPowerFn, storage) {
  const counts = { power: 0, floors: 0, wins: 0, prosperity: 0, aphrodites: 0, pvp: 0 };
  if (!storage || typeof storage.zaddLeaderboard !== 'function') return counts;
  for (const u of Object.values(usersMap || {})) {
    if (!u?.id) continue;
    const scores = leaderboardScores(u, heroPowerFn);
    for (const board of LEADERBOARD_BOARDS) {
      if (scores[board] == null) continue;
      try {
        await storage.zaddLeaderboard(board, u.id, scores[board]);
        counts[board] += 1;
      } catch { /* best-effort */ }
    }
  }
  return counts;
}

// Читатели бордов: фильтр членства + маппер записи (без rank — ставится по порядку).
const ZSET_READERS = {
  power: {
    eligible: (u) => hasHeroes(u) && !isTestAccount(u.id),
    entry: (u, heroPowerFn) => powerEntry(u, heroPowerFn),
  },
  floors: {
    eligible: (u) => hasHeroes(u) && !isTestAccount(u.id),
    entry: (u) => floorEntry(u),
  },
  wins: {
    eligible: (u) => hasHeroes(u) && !isTestAccount(u.id),
    entry: (u) => winsEntry(u),
  },
  prosperity: {
    eligible: (u) => !isTestAccount(u.id) && inCurrentGameSeason(u) && prosperityOf(u) > 0,
    entry: (u) => prosperityEntry(u),
  },
  aphrodites: {
    eligible: (u) => hasHeroes(u) && !isTestAccount(u.id) && u.gender === 'female',
    entry: (u) => winsEntry(u),
  },
  pvp: {
    eligible: (u) => hasHeroes(u) && !isTestAccount(u.id) && inCurrentGameSeason(u),
    entry: (u, heroPowerFn) => pvpEntry(u, heroPowerFn),
  },
};

/**
 * Топ-N борта из ZSET. Возвращает null, если ZSET-инфраструктура недоступна
 * или пуста после backfill — вызывающий падает обратно на legacy-строитель.
 *
 * Гидрация: сначала in-memory users (текущий инстанс), затем storage.loadUser
 * по id — полный скан игроков на чтении не нужен. Порядок и скоры
 * пересчитываются из свежих записей игроков (ZSET хранит лишь индекс), поэтому
 * кратковременное расхождение скоров в ZSET не портит ответ; «призраки»
 * удалённых аккаунтов отбрасываются.
 */
async function getZsetLeaderboard(board, { users, loadAllUsers, heroPowerFn, storage, limit = 50 } = {}) {
  const reader = ZSET_READERS[board];
  if (!reader || !storage || typeof storage.ztopLeaderboard !== 'function') return null;
  try {
    let count = await storage.zcardLeaderboard(board);
    let backfilled = null;
    // Разовый backfill нужен не только когда борт ПУСТ. Новый борт (напр. pvp)
    // успевает набрать пару member'ов от обычных сохранений раньше первого
    // чтения — при условии `!count` миграция не запускалась бы никогда, и борт
    // навсегда остался бы с горстью игроков. Поэтому: пусто ИЛИ ни разу не
    // мигрировали (отметка в KV ставится после успешного прохода).
    const everBackfilled = typeof storage.isLeaderboardBackfilled === 'function'
      ? await storage.isLeaderboardBackfilled(board)
      : true;
    if (!count || !everBackfilled) {
      // Ленивая миграция: первый читатель наполняет ZSET из полного снапшота.
      const all = typeof loadAllUsers === 'function' ? await loadAllUsers() : users;
      // Снапшот недоступен (null) — НЕ наполняем из разреженной in-memory карты:
      // одна transient-ошибка KV на момент миграции раньше навсегда оставляла
      // в ZSET лишь горсть игроков (повторный backfill при count>0 не запускался).
      if (!all) return null;
      await backfillLeaderboards(all, heroPowerFn, storage);
      if (typeof storage.markLeaderboardBackfilled === 'function') {
        await storage.markLeaderboardBackfilled(board);
      }
      backfilled = all; // без KV loadUser не работает — гидрируем из этого же снапшота
      count = await storage.zcardLeaderboard(board);
      if (!count) return null;
    }
    const top = await storage.ztopLeaderboard(board, limit);
    if (!top.length) return null;
    // Гидрация: сначала КАРТОЧКИ одним HMGET (~700 Б на игрока против 85-300 КБ
    // профиля — топ-50 это ~35 КБ вместо ~15 МБ). Мапперы работают с карточкой
    // через аксессоры (см. верх файла), паритет закреплён тестом
    // leaderboard-card-parity. Профиль всё равно приоритетнее, если он уже в
    // памяти инстанса: он свежее карточки.
    let needIds = top
      .map(({ member }) => member)
      .filter((id) => !(users?.[id] || backfilled?.[id]));
    let cards = {};
    if (needIds.length && typeof storage.loadPlayerCardsByIds === 'function') {
      try {
        const { isUsableCard } = require('./player-cards');
        const raw = await storage.loadPlayerCardsByIds(needIds);
        // Карточка чужой схемы = карточки НЕТ: иначе аксессоры приняли бы её за
        // профиль (heroCount 0) и eligible выбросил бы игрока из борта. Именно
        // так рейтинг отдал 1 запись вместо 50 после перехода на карточки.
        cards = Object.fromEntries(Object.entries(raw || {}).filter(([, c]) => isUsableCard(c)));
      } catch { cards = {}; }
      needIds = needIds.filter((id) => !cards[id]);
    }
    // Фолбэк: у кого карточки нет — читаем профили батчем (или поштучно на
    // storage без батча).
    let fetched = {};
    if (needIds.length && typeof storage.loadUsersByIds === 'function') {
      try { fetched = await storage.loadUsersByIds(needIds); } catch { fetched = {}; }
    }
    const rows = [];
    for (const { member } of top) {
      let u = users?.[member] || backfilled?.[member] || cards[member] || fetched[member];
      if (!u && typeof storage.loadUser === 'function' && typeof storage.loadUsersByIds !== 'function') {
        try { u = await storage.loadUser(member); } catch { u = null; }
      }
      if (!u || !reader.eligible(u)) continue; // удалённый/отфильтрованный — пропускаем
      rows.push(u);
    }
    // Пересортировка по свежему скору из записей — самозалечивание дрейфа ZSET.
    rows.sort((a, b) => {
      const sa = leaderboardScores(a, heroPowerFn)[board] ?? 0;
      const sb = leaderboardScores(b, heroPowerFn)[board] ?? 0;
      return sb - sa;
    });
    return rows.map((u, i) => ({ ...reader.entry(u, heroPowerFn), rank: i + 1 }));
  } catch (e) {
    console.warn(`⚠️  leaderboard ZSET ${board}:`, e.message);
    return null;
  }
}

const getPowerLeaderboard = (opts) => getZsetLeaderboard('power', opts);
const getFloorLeaderboard = (opts) => getZsetLeaderboard('floors', opts);
const getWinsLeaderboard = (opts) => getZsetLeaderboard('wins', opts);
const getProsperityLeaderboard = (opts) => getZsetLeaderboard('prosperity', opts);
const getAphroditesLeaderboard = (opts) => getZsetLeaderboard('aphrodites', opts);
const getPvpLeaderboardZset = (opts) => getZsetLeaderboard('pvp', opts);

/**
 * Соседи по рейтингу арены: `before` выше и `after` ниже без полного скана.
 * Возвращает массив профилей (не записей борта) — вызывающий сам решает, какую
 * карточку соперника из него собрать. null → ZSET недоступен/пуст, вызывающий
 * падает на legacy-подбор по снапшоту.
 */
async function getPvpNeighbours({ userId, users, storage, before = 10, after = 10 } = {}) {
  if (!userId || !storage || typeof storage.zaroundLeaderboard !== 'function') return null;
  try {
    const count = await storage.zcardLeaderboard('pvp');
    if (!count) return null;
    const around = await storage.zaroundLeaderboard('pvp', userId, before, after);
    if (!around.length) return null;
    // Профили соседей — одним батчем (20+ отдельных GET'ов заметны на арене).
    const needIds = around.map(({ member }) => member).filter((id) => !users?.[id]);
    let fetched = {};
    if (needIds.length && typeof storage.loadUsersByIds === 'function') {
      try { fetched = await storage.loadUsersByIds(needIds); } catch { fetched = {}; }
    }
    const out = [];
    for (const { member } of around) {
      let u = users?.[member] || fetched[member];
      if (!u && typeof storage.loadUser === 'function' && typeof storage.loadUsersByIds !== 'function') {
        try { u = await storage.loadUser(member); } catch { u = null; }
      }
      if (!u || !u.id || u.id === userId) continue;
      if (!hasHeroes(u) || isTestAccount(u.id)) continue;
      out.push(u);
    }
    return out.length ? out : null;
  } catch (e) {
    console.warn('⚠️  pvp neighbours ZSET:', e.message);
    return null;
  }
}

module.exports = {
  DEFAULT_LORD_AVATAR,
  effectiveLordAvatarId,
  buildPowerLeaderboard,
  buildProsperityLeaderboard,
  buildFloorLeaderboard,
  buildWinsLeaderboard,
  buildAphroditesLeaderboard,
  buildGuildLeaderboard,
  mapStagesCleared,
  floorSortScore,
  winsSortScore,
  pvpSortScore,
  LEADERBOARD_BOARDS,
  leaderboardScores,
  updateUserLeaderboards,
  removeUserFromLeaderboards,
  inCurrentGameSeason,
  backfillLeaderboards,
  getZsetLeaderboard,
  getPowerLeaderboard,
  getFloorLeaderboard,
  getWinsLeaderboard,
  getProsperityLeaderboard,
  getAphroditesLeaderboard,
  getPvpLeaderboardZset,
  getPvpNeighbours,
};
