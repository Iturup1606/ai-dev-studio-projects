const { publicRatingRewards } = require('../rating-rewards');
const { previousSeasonBoard } = require('../season-archive');
const { loadPlayerCards } = require('../player-cards');
const {
  buildPowerLeaderboard,
  buildFloorLeaderboard,
  buildProsperityLeaderboard,
  buildWinsLeaderboard,
  buildAphroditesLeaderboard,
  buildGuildLeaderboard,
  getPowerLeaderboard,
  getFloorLeaderboard,
  getProsperityLeaderboard,
  getWinsLeaderboard,
  getAphroditesLeaderboard,
} = require('../leaderboards');

const RANK_TIERS = [
  { id: 't1', minPower: 250, name: 'Бронзовый сундук', icon: '🥉', gold: 2000, crystals: 10 },
  { id: 't2', minPower: 750, name: 'Серебряный сундук', icon: '🥈', gold: 5000, crystals: 25 },
  { id: 't3', minPower: 1900, name: 'Золотой сундук', icon: '🥇', gold: 12000, crystals: 60 },
  { id: 't4', minPower: 4400, name: 'Сундук Героя', icon: '🏆', gold: 25000, crystals: 120 },
  { id: 't5', minPower: 8800, name: 'Сундук Легенды', icon: '👑', gold: 50000, crystals: 250 },
];

// ── TTL-кэш ответов лидербордов ──
// Публичные борды — горячий read-путь (гидрация ZSET / полный скан игроков),
// а мгновенная консистентность топам не нужна: 30 секунд устаревания для
// игрока неотличимы, но срезают повторные пересчёты под нагрузкой. Ключ —
// (board, limit): разные limit кэшируются раздельно. Инвалидация — только по
// TTL; кэш лежит ПОВЕРХ ZSET/legacy-путей и не меняет их логику.
const LEADERBOARD_CACHE_TTL_MS = 30_000;
// Экспортирован для тестов (ручная инвалидация/сдвиг времени).
const leaderboardResponseCache = new Map();

function readLeaderboardCache(board, limit) {
  const key = `${board}:${limit}`;
  const hit = leaderboardResponseCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at >= LEADERBOARD_CACHE_TTL_MS) {
    leaderboardResponseCache.delete(key);
    return null;
  }
  return hit.payload;
}

function writeLeaderboardCache(board, limit, payload) {
  leaderboardResponseCache.set(`${board}:${limit}`, { at: Date.now(), payload });
}

// ── Shared-кэш гильдейского борта в KV ──
// In-memory кэш выше локален для инстанса: N serverless-инстансов пересчитывали
// бы один и тот же борт N раз (а сборка тянет индекс карточек целиком). Общий
// JSON-снимок в Redis с тем же TTL срезает пересчёты до одного на TTL на всю
// флоту. В file-mode redis нет (getRedis() → null) — остаётся in-memory кэш.
const GUILD_BOARD_KV_KEY = 'aob:lb:guilds:';

async function readGuildBoardKvCache(storage, limit) {
  try {
    const redis = storage && typeof storage.getRedis === 'function' ? storage.getRedis() : null;
    if (!redis) return null;
    const raw = await redis.get(GUILD_BOARD_KV_KEY + limit);
    if (!raw) return null;
    // Upstash-клиент сам десериализует JSON — принимаем и строку, и объект.
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (e) {
    console.warn('⚠️  guild leaderboard kv-cache read:', e.message);
    return null;
  }
}

async function writeGuildBoardKvCache(storage, limit, payload) {
  try {
    const redis = storage && typeof storage.getRedis === 'function' ? storage.getRedis() : null;
    if (!redis) return;
    await redis.set(GUILD_BOARD_KV_KEY + limit, JSON.stringify(payload), { px: LEADERBOARD_CACHE_TTL_MS });
  } catch (e) {
    console.warn('⚠️  guild leaderboard kv-cache write:', e.message);
  }
}

function registerLeaderboardRoutes(app, deps) {
  const {
    users,
    getGuilds,
    heroPower,
    ac,
    publicState,
    saveDataToDisk,
    storage,
  } = deps;

  // На KV in-memory `users` содержит только игроков текущего serverless-инстанса.
  // Собираем полную карту из KV-индекса и накрываем свежими in-memory копиями.
  async function allUsers() {
    try {
      const all = storage ? await storage.loadAllUsers() : null;
      if (all) return { ...all, ...users };
    } catch (e) {
      console.error('⚠️  loadAllUsers leaderboard:', e.message);
    }
    return users;
  }

  // Состав для гильдейского борта БЕЗ полного loadAllUsers: индекс карточек
  // (power/glory посчитаны при записи) + свежие in-memory профили поверх.
  // Индекс недоступен/неполон → loadPlayerCards вернёт null (и запустит
  // самозалечивание, §17) — тогда legacy-путь по полному снапшоту профилей.
  async function guildBoardUsers(guilds) {
    const cards = storage ? await loadPlayerCards(storage) : null;
    if (!cards) return allUsers();
    const merged = { ...cards, ...users };
    // Добор членов гильдий, которых нет ни в карточках, ни в памяти инстанса
    // (индекс допускает долю отставания; карточка могла быть старой версии и
    // отфильтрована): читаем их профили батчем, иначе мощь и слава гильдии
    // занижались бы — тот же класс бага, что «1 запись вместо 50».
    const missing = new Set();
    for (const g of Object.values(guilds || {})) {
      for (const id of g.members || []) {
        if (!merged[id]) missing.add(id);
      }
    }
    if (missing.size && typeof storage.loadUsersByIds === 'function') {
      try {
        const fetched = await storage.loadUsersByIds([...missing]);
        for (const [id, u] of Object.entries(fetched || {})) {
          if (u) merged[id] = u;
        }
      } catch (e) {
        console.warn('⚠️  guild leaderboard member fetch:', e.message);
      }
    }
    return merged;
  }

  // Строгий вариант allUsers для ленивого backfill ZSET: при сбое KV-снапшота
  // возвращает null — getZsetLeaderboard прервёт миграцию и читатель упадёт на
  // legacy-путь, вместо того чтобы навсегда наполнить борт из разреженной
  // in-memory карты этого инстанса (на KV в users лишь игроки текущих запросов).
  async function allUsersStrict() {
    if (!storage || typeof storage.loadAllUsers !== 'function') return users;
    try {
      const all = await storage.loadAllUsers();
      if (!all) return null;
      return { ...all, ...users };
    } catch (e) {
      console.error('⚠️  loadAllUsers leaderboard (zset backfill):', e.message);
      return null;
    }
  }

  // Быстрый путь: топ из ZSET без полного скана. loadAllUsers нужен только
  // для ленивого backfill при пустом ZSET. null → legacy-путь со сканом.
  function zsetOpts(limit) {
    return { users, loadAllUsers: allUsersStrict, heroPowerFn: heroPower, storage, limit };
  }

  // 1.9.79: таблица наград сезона — экран рейтинга рисует её в строках, но не
  // хранит у себя. Доски без наград (альянс, башня) сюда просто не попадают.
  app.get('/api/leaderboard/rewards', (_req, res) => {
    res.json(publicRatingRewards());
  });

  /**
   * Итоги ЗАКРЫВШЕГОСЯ сезона (2.0.22, просьба владельца).
   *
   * Живые доски после вайпа показывают уже новый сезон, и узнать, кто победил
   * в прошлом, игроку было неоткуда. Таблица неизменна — это история, —
   * поэтому лежит снимком (season-archive.js), а не пересобирается из
   * профилей: очки там обнулены сбросом.
   *
   * Кэш не нужен: ответ статичен, считается из массива в памяти.
   */
  app.get('/api/leaderboard/previous-season', (req, res) => {
    const board = String(req.query.board || 'prosperity');
    const data = previousSeasonBoard(board);
    if (!data) return res.status(400).json({ error: 'Неизвестная доска', code: 'UNKNOWN_BOARD' });
    res.json({ ...data, previousSeason: true });
  });

  app.get('/api/leaderboard', async (req, res) => {
    const limit = Math.min(100, Math.max(10, parseInt(req.query.limit, 10) || 50));
    const cached = readLeaderboardCache('power', limit);
    if (cached) return res.json(cached);
    const fromZset = await getPowerLeaderboard(zsetOpts(limit));
    const leaderboard = fromZset || buildPowerLeaderboard(await allUsers(), heroPower, limit);
    const payload = { leaderboard, mode: 'power' };
    writeLeaderboardCache('power', limit, payload);
    res.json(payload);
  });

  // Сезонный рейтинг застройки — главный зачёт 30-дневного сезона.
  app.get('/api/leaderboard/prosperity', async (req, res) => {
    const limit = Math.min(100, Math.max(10, parseInt(req.query.limit, 10) || 50));
    const cached = readLeaderboardCache('prosperity', limit);
    if (cached) return res.json(cached);
    const fromZset = await getProsperityLeaderboard(zsetOpts(limit));
    const leaderboard = fromZset || buildProsperityLeaderboard(await allUsers(), limit);
    const payload = { leaderboard, mode: 'prosperity' };
    writeLeaderboardCache('prosperity', limit, payload);
    res.json(payload);
  });

  app.get('/api/leaderboard/floors', async (req, res) => {
    const limit = Math.min(100, Math.max(10, parseInt(req.query.limit, 10) || 50));
    const cached = readLeaderboardCache('floors', limit);
    if (cached) return res.json(cached);
    const fromZset = await getFloorLeaderboard(zsetOpts(limit));
    const leaderboard = fromZset || buildFloorLeaderboard(await allUsers(), limit);
    const payload = { leaderboard, mode: 'floors' };
    writeLeaderboardCache('floors', limit, payload);
    res.json(payload);
  });

  app.get('/api/leaderboard/wins', async (req, res) => {
    const limit = Math.min(100, Math.max(10, parseInt(req.query.limit, 10) || 50));
    const cached = readLeaderboardCache('wins', limit);
    if (cached) return res.json(cached);
    const fromZset = await getWinsLeaderboard(zsetOpts(limit));
    const leaderboard = fromZset || buildWinsLeaderboard(await allUsers(), limit);
    const payload = { leaderboard, mode: 'wins' };
    writeLeaderboardCache('wins', limit, payload);
    res.json(payload);
  });

  app.get('/api/leaderboard/aphrodites', async (req, res) => {
    const limit = Math.min(100, Math.max(10, parseInt(req.query.limit, 10) || 50));
    const cached = readLeaderboardCache('aphrodites', limit);
    if (cached) return res.json(cached);
    const fromZset = await getAphroditesLeaderboard(zsetOpts(limit));
    const leaderboard = fromZset || buildAphroditesLeaderboard(await allUsers(), limit);
    const payload = { leaderboard, mode: 'aphrodites' };
    writeLeaderboardCache('aphrodites', limit, payload);
    res.json(payload);
  });

  // Гильдейский борт: скор — живой агрегат по member'ам и boss-логу, топ мал
  // (≤30), выгоды от ZSET нет (см. leaderboards.js). Но и полного loadAllUsers
  // больше нет: состав считается из индекса карточек (power/glory уже в
  // карточке), профили дочитываются только для членов без годной карточки.
  // Поверх — двухслойный кэш: in-memory инстанса + shared JSON-снимок в KV,
  // чтобы N инстансов не считали одно и то же.
  app.get('/api/leaderboard/guilds', async (req, res) => {
    const limit = Math.min(50, Math.max(10, parseInt(req.query.limit, 10) || 30));
    const cached = readLeaderboardCache('guilds', limit);
    if (cached) return res.json(cached);
    const shared = await readGuildBoardKvCache(storage, limit);
    if (shared) {
      writeLeaderboardCache('guilds', limit, shared);
      return res.json(shared);
    }
    const guilds = getGuilds();
    const leaderboard = buildGuildLeaderboard(guilds, await guildBoardUsers(guilds), heroPower, limit);
    const payload = { leaderboard, mode: 'guilds' };
    writeLeaderboardCache('guilds', limit, payload);
    await writeGuildBoardKvCache(storage, limit, payload);
    res.json(payload);
  });

  app.get('/api/rank/tiers/:userId', (req, res) => {
    const user = users[req.params.userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    const power = heroPower(user);
    const tiers = RANK_TIERS.map((t) => ({
      ...t,
      unlocked: power >= t.minPower,
      claimed: (user.claimedRankTiers || []).includes(t.id),
    }));
    res.json({ tiers, power });
  });

  app.post('/api/rank/claim', (req, res) => {
    const { userId, tierId } = req.body;
    const user = users[userId];
    if (!user) return res.status(404).json({ error: 'not found' });

    const lock = ac.assertActionAllowed(user, 'rewards');
    if (!lock.ok) return res.status(403).json(lock);

    const tier = RANK_TIERS.find((t) => t.id === tierId);
    if (!tier) return res.status(400).json({ error: 'unknown tier' });

    const power = heroPower(user);
    if (power < tier.minPower) return res.status(400).json({ error: 'power too low' });
    if ((user.claimedRankTiers || []).includes(tierId)) return res.status(400).json({ error: 'already claimed' });

    const dup = ac.assertNotClaimed(user, 'rank', tierId);
    if (!dup.ok) return res.status(400).json(dup);

    const requestId = req.securityContext?.requestId;
    user.claimedRankTiers = [...(user.claimedRankTiers || []), tierId];
    ac.applyResourceChange(user, { gold: tier.gold, crystals: tier.crystals }, {
      actionType: 'rank_claim',
      requestId,
      meta: { tierId },
    });
    ac.recordClaim(user, 'rank', tierId, { requestId });
    ac.runAntiAbuseChecks(user, 'reward', req, { tierId });

    saveDataToDisk();
    res.json({ tier, user: publicState(user) });
  });
}

module.exports = {
  registerLeaderboardRoutes,
  RANK_TIERS,
  LEADERBOARD_CACHE_TTL_MS,
  leaderboardResponseCache,
};
