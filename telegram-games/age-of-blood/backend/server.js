// ============================================================
//  ЭПОХА КРОВИ — Backend (Node.js + Express, in-memory + автосохранение)
//  Зависимости: только express и cors — ничего лишнего!
//  Прогресс: Vercel KV (production) или game-data.json (локально). См. storage.js, DEPLOY.md
// ============================================================
const express = require('express');
const cors    = require('cors');
const fs      = require('fs');
const path    = require('path');
const storage = require('./storage');
const {
  CRAFT_RECIPES, RECIPE_BY_ID, enrichRecipe,
  calcEquipStatBonus, aggregateEquipSpecials,
} = require('./equipment-data');
const {
  normalizeResourceKey,
  normalizeUserResources,
  getResourceAmount,
  notEnoughRes,
  insufficientCostError,
  unknownResourceTypeError,
  canPayCost,
  payCost,
} = require('./resources');
const { resolveSkillFx } = require('./battle-effects');
const {
  migrateUserBackpack,
  backpackUsedSlots,
  backpackAddItem,
  backpackRemoveItem,
  backpackCount,
  legacyCardBackpack,
  getBackpackGrid,
} = require('./backpack');
const {
  BUILDINGS_META,
  researchCost,
  upgradeCost,
  castleUpgradeCost,
  heroLevelUpCost,
  skillUpgradeCost,
  amuletUpgradeCost,
  territoryExpandCost,
  backpackExpandCost,
  starUpCost,
  speedupCost,
} = require('./economy');
const {
  isSolanaRuntimeLoaded,
  publicSolanaConfigSafe,
  getTreasuryStatusSafe,
  registerSolanaRoutesSafe,
} = require('./solana-loader');
const { ensureSolanaUser, publicSolanaState } = require('./token-economy');
const { getSolanaProductionReadiness } = require('./solana-config');
const {
  ensurePvpSeasonUser,
  publicSeasonState,
  pickPvpOpponent: pickPvpOpponentSeason,
  applyPvpSeasonOutcome,
  buildPvpLeaderboard,
  getSeasonTier,
  formatSeasonCountdown,
  currentSeasonInfo,
} = require('./pvp-season');
const {
  buildPowerLeaderboard,
  buildFloorLeaderboard,
  buildGuildLeaderboard,
} = require('./leaderboards');
const { registerAntiCheat, createGameSecurityState } = require('./anti-cheat');
const { ensureSecurityProfile, appendBattleLog } = require('./anti-cheat/security-profile');
const { CRITICAL_API_ROUTES } = require('./api-routes-manifest');
const { authMiddleware, createAuthFromInit, signSession, ALLOW_GUEST, BOT_TOKEN } = require('./auth/middleware');
const { initMonitoring, monitoringMiddleware } = require('./monitoring');
const {
  updateMapProgressOnWin,
  recordTokenEvent,
  defaultMapProgress,
} = require('./token-events');
const { parseTerritorySlotKey } = require('./validation/schemas');

const LORD_XP_PER_BATTLE = 25;

// На Vercel (serverless) нет долгоживущего процесса — данные в KV/Redis (см. storage.js).
const IS_VERCEL = storage.IS_VERCEL;

const app = express();
initMonitoring();

const corsOrigins = process.env.CORS_ORIGINS
  ? process.env.CORS_ORIGINS.split(',').map((s) => s.trim())
  : null;
app.use(cors(corsOrigins ? { origin: corsOrigins, credentials: true } : undefined));
app.use(express.json({ limit: '256kb' }));

// Загрузка сохранения перед обработкой запросов (важно для Vercel cold start)
app.use((req, res, next) => {
  ensureDataLoaded().then(() => next()).catch(next);
});

// На Vercel дожидаемся записи в KV перед отправкой ответа
if (IS_VERCEL) {
  app.use((req, res, next) => {
    const wrap = (fn) => async (...args) => {
      const out = fn(...args);
      await flushPendingSave();
      return out;
    };
    res.json = wrap(res.json.bind(res));
    res.send = wrap(res.send.bind(res));
    next();
  });
}

// Статика: иконки снаряжения и прочие /images/* (из public или из собранного dist)
const imageDirs = [
  path.join(__dirname, '../frontend/public/images'),
  path.join(__dirname, '../frontend/dist/images'),
];
for (const dir of imageDirs) {
  if (fs.existsSync(dir)) {
    app.use('/images', express.static(dir));
    break;
  }
}

// Проверка живости API (диагностика деплоя и мониторинга)
async function buildHealthPayload() {
  const info = storage.getStorageInfo();
  let ping = { ok: false };
  try {
    ping = await storage.pingStorage();
  } catch (e) {
    ping = { ok: false, error: e.message };
  }

  const storageReady = !!(info.persistent && ping.ok);
  const storageWarning = IS_VERCEL && !storageReady
    ? 'KV не настроен — прогресс не сохраняется между инвокациями'
    : null;

  let solana = { enabled: false, runtimeLoaded: isSolanaRuntimeLoaded() };
  try {
    const readiness = getSolanaProductionReadiness();
    const treasury = await getTreasuryStatusSafe();
    solana = {
      enabled: readiness.checks.tokenMintConfigured,
      runtimeLoaded: isSolanaRuntimeLoaded(),
      productionReady: readiness.ready,
      network: readiness.network,
      payoutsEnabled: readiness.checks.payoutsEnabled,
      treasuryOk: treasury.ok,
      treasuryTokenBalance: treasury.tokenBalance ?? null,
      solLow: treasury.solLow ?? false,
      tokenLow: treasury.tokenLow ?? false,
      optional: !readiness.checks.tokenMintConfigured,
    };
  } catch (e) {
    solana = { enabled: false, runtimeLoaded: isSolanaRuntimeLoaded(), error: e.message, optional: true };
  }

  return {
    ok: true,
    service: 'age-of-blood-api',
    version: '1.0.0',
    stage: 'web3-production',
    storage: {
      ...info,
      ping,
      ready: storageReady,
      warning: storageWarning,
    },
    solana,
    data: {
      users: Object.keys(users).length,
      guilds: Object.keys(guildsRef || {}).length,
    },
    timestamp: Date.now(),
  };
}

app.get('/api/health', async (req, res) => {
  try {
    const payload = await buildHealthPayload();
    res.status(200).json(payload);
  } catch (e) {
    res.status(500).json({ ok: false, service: 'age-of-blood-api', error: e.message });
  }
});

app.get('/health', async (req, res) => {
  try {
    const payload = await buildHealthPayload();
    res.status(200).json(payload);
  } catch (e) {
    res.status(500).json({ ok: false, service: 'age-of-blood-api', error: e.message });
  }
});

/** Список критичных маршрутов для smoke-теста (проверка: npm run smoke:api) */
app.get('/api/health/routes', (_req, res) => {
  res.json({
    ok: true,
    count: CRITICAL_API_ROUTES.length,
    routes: CRITICAL_API_ROUTES.map((r) => ({ method: r.method, path: r.path })),
    hint: 'npm run smoke:api — проверка после деплоя',
    timestamp: Date.now(),
  });
});

// ============================================================
//  СПРАВОЧНИКИ
// ============================================================
const MAX_BUILDING_LEVEL = 20;
function requiredCastleLevelForBuilding(buildingLevel) {
  return Math.ceil((buildingLevel + 1) / 4);
}
function castleGateError(needLvl) {
  return {
    error: `Нужен Замок ${needLvl} уровня — улучшайте во вкладке «Замок»`,
    needCastleLevel: needLvl,
    action: 'castle_upgrade',
  };
}

// ── Таймеры прокачки: длительность растёт с уровнем, ускоряется алмазами ──
function buildingUpgradeDuration(level) { return 30 * level; }               // секунды
function castleUpgradeDuration(castleLevel) { return 600 * castleLevel; }    // секунды
function researchUpgradeDuration(tier) { return 300 * (tier + 1); }          // секунды

// ── Лимит боёв на Арене: 12 максимум, +1 каждые 5 минут ──
const ARENA_ENERGY_MAX = 12;
const ARENA_ENERGY_REGEN_MS = 5 * 60 * 1000;
function getArenaEnergy(user) {
  if (user.arenaEnergy === undefined) { user.arenaEnergy = ARENA_ENERGY_MAX; user.arenaEnergyUpdatedAt = Date.now(); }
  if (user.arenaEnergy >= ARENA_ENERGY_MAX) return ARENA_ENERGY_MAX;
  const elapsed = Date.now() - (user.arenaEnergyUpdatedAt || Date.now());
  const regen = Math.floor(elapsed / ARENA_ENERGY_REGEN_MS);
  if (regen > 0) {
    user.arenaEnergy = Math.min(ARENA_ENERGY_MAX, user.arenaEnergy + regen);
    user.arenaEnergyUpdatedAt += regen * ARENA_ENERGY_REGEN_MS;
  }
  return user.arenaEnergy;
}
function msUntilNextArenaEnergy(user) {
  if (getArenaEnergy(user) >= ARENA_ENERGY_MAX) return 0;
  return ARENA_ENERGY_REGEN_MS - (Date.now() - user.arenaEnergyUpdatedAt);
}

// Если таймер истёк — применяем результат и освобождаем очередь. Вызывается перед любой проверкой "занято ли".
function autoClaimConstruction(user) {
  const q = user.constructionQueue;
  if (!q || Date.now() < q.finishAt) return null;
  if (q.type === 'building') user.buildings[q.key].level = q.targetLevel;
  else if (q.type === 'castle') user.castleLevel = q.targetLevel;
  user.constructionQueue = null;
  return q;
}
function autoClaimResearch(user) {
  const q = user.researchQueue;
  if (!q || Date.now() < q.finishAt) return null;
  user.research = user.research || {};
  user.research[q.nodeId] = q.targetTier;
  user.researchQueue = null;
  return q;
}

const HERO_TEMPLATES = [
  { id: 'bronislav', name: 'Грим Щитоносец', maxStars: 5, tier: 2, element: 'neutral', base: { str:11,int:6,sta:17,agi:7,acc:8 }, skills: [{ slot:1, icon:'🛡️', name:'Стальной Блок', unlockLevel:1 }, { slot:2, icon:'⚔️', name:'Щит Родины', unlockLevel:1 }, { slot:3, icon:'🪨', name:'Каменная Кожа', unlockLevel:30 }, { slot:4, icon:'🌋', name:'Гнев Горы', unlockLevel:40 }] },
  { id: 'zhdan', name: 'Эйрон Лучник', maxStars: 5, tier: 2, element: 'lightning', base: { str:7,int:7,sta:8,agi:14,acc:15 }, skills: [{ slot:1, icon:'🏹', name:'Меткий Выстрел', unlockLevel:1 }, { slot:2, icon:'💨', name:'Быстрая Очередь', unlockLevel:1 }, { slot:3, icon:'🌿', name:'Ядовитая Стрела', unlockLevel:30 }, { slot:4, icon:'🌪️', name:'Вихрь Стрел', unlockLevel:40 }] },
  { id: 'istoma', name: 'Сестра Эйра', maxStars: 5, tier: 2, element: 'ice', base: { str:7,int:14,sta:11,agi:9,acc:10 }, skills: [{ slot:1, icon:'💧', name:'Живая Вода', unlockLevel:1 }, { slot:2, icon:'🔵', name:'Ледяные Путы', unlockLevel:1 }, { slot:3, icon:'🌊', name:'Прилив Сил', unlockLevel:30 }, { slot:4, icon:'🌀', name:'Волна Исцеления', unlockLevel:40 }] },
  { id: 'ogneslav', name: 'Пламенный Всадник', maxStars: 5, tier: 3, element: 'fire', base: { str:18,int:7,sta:14,agi:17,acc:13 }, skills: [{ slot:1, icon:'🐎', name:'Кавалерийский Таран', unlockLevel:1 }, { slot:2, icon:'🌪️', name:'Вихревая Атака', unlockLevel:1 }, { slot:3, icon:'🔥', name:'Пламенный Копьё', unlockLevel:30 }, { slot:4, icon:'👑', name:'Маршал Бури', unlockLevel:40 }] },
  { id: 'mlada', name: 'Астра Пламя', maxStars: 5, tier: 3, element: 'ice', base: { str:8,int:20,sta:10,agi:13,acc:15 }, skills: [{ slot:1, icon:'🔮', name:'Шаровая Молния', unlockLevel:1 }, { slot:2, icon:'🌙', name:'Лунная Пелена', unlockLevel:1 }, { slot:3, icon:'💫', name:'Звёздный Ливень', unlockLevel:30 }, { slot:4, icon:'✨', name:'Астральный Взрыв', unlockLevel:40 }] },
  { id: 'zvenislava', name: 'Вендетта', maxStars: 5, tier: 3, element: 'neutral', base: { str:9,int:11,sta:10,agi:19,acc:20 }, skills: [{ slot:1, icon:'🏹', name:'Выстрел Сквозь', unlockLevel:1 }, { slot:2, icon:'🌿', name:'Отравленный Клинок', unlockLevel:1 }, { slot:3, icon:'🦅', name:'Орлиный Взор', unlockLevel:30 }, { slot:4, icon:'💀', name:'Казнь', unlockLevel:40 }] },
  { id: 'vseslav', name: 'Ноктис Тень', maxStars: 5, tier: 3, element: 'neutral', base: { str:15,int:13,sta:11,agi:18,acc:16 }, skills: [{ slot:1, icon:'🗡️', name:'Удар из Тени', unlockLevel:1 }, { slot:2, icon:'🌑', name:'Тёмный Шаг', unlockLevel:1 }, { slot:3, icon:'💀', name:'Отравленный Клинок', unlockLevel:30 }, { slot:4, icon:'🌀', name:'Вихрь Теней', unlockLevel:40 }] },
  { id: 'svetozar', name: 'Аэлиана', maxStars: 10, tier: 4, element: 'fire', base: { str:10,int:25,sta:14,agi:16,acc:19 }, skills: [{ slot:1, icon:'⚡', name:'Удар Рассвета', unlockLevel:1 }, { slot:2, icon:'🌟', name:'Ореол Света', unlockLevel:1 }, { slot:3, icon:'✨', name:'Небесное Пламя', unlockLevel:30 }, { slot:4, icon:'👑', name:'Воля Небес', unlockLevel:40 }] },
  { id: 'yaroslav', name: 'Торвуд Буревой', maxStars: 10, tier: 4, element: 'lightning', base: { str:24,int:10,sta:20,agi:23,acc:15 }, skills: [{ slot:1, icon:'🗡️', name:'Удар Грозы', unlockLevel:1 }, { slot:2, icon:'💢', name:'Боевой Клич', unlockLevel:1 }, { slot:3, icon:'⚡', name:'Гром и Молния', unlockLevel:30 }, { slot:4, icon:'🌩️', name:'Буря Войны', unlockLevel:40 }] },
  { id: 'miroslava', name: 'Малазар', maxStars: 10, tier: 4, element: 'neutral', base: { str:23,int:11,sta:26,agi:9,acc:11 }, skills: [{ slot:1, icon:'😈', name:'Демонический Рывок', unlockLevel:1 }, { slot:2, icon:'🔴', name:'Аура Хаоса', unlockLevel:1 }, { slot:3, icon:'🌑', name:'Тёмное Сердце', unlockLevel:30 }, { slot:4, icon:'👹', name:'Гнев Бездны', unlockLevel:40 }] },
  { id: 'bog_yarosti', name: 'Секирник Ярости', maxStars: 10, tier: 5, element: 'lightning', base: { str:29,int:12,sta:28,agi:16,acc:14 }, skills: [{ slot:1, icon:'🪓', name:'Ярость Секиры', unlockLevel:1 }, { slot:2, icon:'⚡', name:'Громовой Раскол', unlockLevel:1 }, { slot:3, icon:'🛡️', name:'Гранитная Кожа', unlockLevel:30 }, { slot:4, icon:'🌩️', name:'Гнев Громовержца', unlockLevel:40 }] },
  { id: 'gromovaya_pech', name: 'Печь Грома', maxStars: 10, tier: 5, element: 'fire', base: { str:10,int:32,sta:19,agi:16,acc:21 }, skills: [{ slot:1, icon:'🔥', name:'Горнило Силы', unlockLevel:1 }, { slot:2, icon:'🌋', name:'Извержение', unlockLevel:1 }, { slot:3, icon:'✨', name:'Раскалённый Оплот', unlockLevel:30 }, { slot:4, icon:'💥', name:'Взрыв Горнила', unlockLevel:40 }] },
  { id: 'brynhilda', name: 'Бринхильда', maxStars: 10, tier: 5, element: 'lightning', base: { str:28,int:11,sta:18,agi:27,acc:17 }, skills: [{ slot:1, icon:'🐴', name:'Валькирийский Натиск', unlockLevel:1 }, { slot:2, icon:'⚡', name:'Удар Молнии', unlockLevel:1 }, { slot:3, icon:'🌪️', name:'Ветер Войны', unlockLevel:30 }, { slot:4, icon:'🦅', name:'Крылья Валькирии', unlockLevel:40 }] },
  { id: 'boginia_voiny', name: 'Богиня Войны', maxStars: 10, tier: 5, element: 'fire', base: { str:21,int:27,sta:15,agi:19,acc:21 }, skills: [{ slot:1, icon:'⚔️', name:'Клятва Победы', unlockLevel:1 }, { slot:2, icon:'🌟', name:'Божественный Меч', unlockLevel:1 }, { slot:3, icon:'🛡️', name:'Покровительство', unlockLevel:30 }, { slot:4, icon:'👸', name:'Суд Богини', unlockLevel:40 }] },
  { id: 'kuklovod', name: 'Кукловод Бездны', maxStars: 10, tier: 5, element: 'neutral', base: { str:8,int:31,sta:13,agi:18,acc:27 }, skills: [{ slot:1, icon:'🪆', name:'Нити Судьбы', unlockLevel:1 }, { slot:2, icon:'🌑', name:'Марионетка', unlockLevel:1 }, { slot:3, icon:'🕷️', name:'Паутина Хаоса', unlockLevel:30 }, { slot:4, icon:'💀', name:'Оборвать Нити', unlockLevel:40 }] },
  { id: 'zhelezny_shon', name: 'Железная Рука', maxStars: 10, tier: 5, element: 'neutral', base: { str:23,int:13,sta:41,agi:9,acc:13 }, skills: [{ slot:1, icon:'🦾', name:'Железный Кулак', unlockLevel:1 }, { slot:2, icon:'🛡️', name:'Стена из Стали', unlockLevel:1 }, { slot:3, icon:'⛓️', name:'Железные Цепи', unlockLevel:30 }, { slot:4, icon:'🌋', name:'Несокрушимый', unlockLevel:40 }] },
  { id: 'mudry_mag', name: 'Арканный Мудрец', maxStars: 10, tier: 5, element: 'neutral', base: { str:9,int:33,sta:17,agi:16,acc:22 }, skills: [{ slot:1, icon:'📖', name:'Тайные Знания', unlockLevel:1 }, { slot:2, icon:'✨', name:'Аркановый Залп', unlockLevel:1 }, { slot:3, icon:'🌀', name:'Волшебный Щит', unlockLevel:30 }, { slot:4, icon:'💫', name:'Откровение Мудрости', unlockLevel:40 }] },
  { id: 'devyatihvostaya', name: 'Лиса Девяти Хвостов', maxStars: 10, tier: 5, element: 'ice', base: { str:10,int:27,sta:15,agi:24,acc:22 }, skills: [{ slot:1, icon:'🦊', name:'Лисья Магия', unlockLevel:1 }, { slot:2, icon:'🌕', name:'Лунный Обман', unlockLevel:1 }, { slot:3, icon:'💜', name:'Чары Лисы', unlockLevel:30 }, { slot:4, icon:'🌙', name:'Девять Хвостов', unlockLevel:40 }] },
  { id: 'rytsar_zari', name: 'Рыцарь Рассвета', maxStars: 10, tier: 5, element: 'fire', base: { str:25,int:14,sta:29,agi:16,acc:15 }, skills: [{ slot:1, icon:'☀️', name:'Доспехи Рассвета', unlockLevel:1 }, { slot:2, icon:'⚔️', name:'Рассветный Удар', unlockLevel:1 }, { slot:3, icon:'🌅', name:'Свет Исцеления', unlockLevel:30 }, { slot:4, icon:'🌞', name:'Восход Победы', unlockLevel:40 }] },
  { id: 'povelitel_haosa', name: 'Повелитель Хаоса', maxStars: 10, tier: 5, element: 'neutral', base: { str:16,int:30,sta:17,agi:17,acc:20 }, skills: [{ slot:1, icon:'🔴', name:'Аура Хаоса', unlockLevel:1 }, { slot:2, icon:'💥', name:'Вихрь Хаоса', unlockLevel:1 }, { slot:3, icon:'🌀', name:'Разрыв Реальности', unlockLevel:30 }, { slot:4, icon:'🌌', name:'Конец Порядка', unlockLevel:40 }] },
  { id: 'vedma_char', name: 'Ведьма Зелий', maxStars: 10, tier: 5, element: 'neutral', base: { str:8,int:29,sta:12,agi:21,acc:28 }, skills: [{ slot:1, icon:'🍄', name:'Зелье Слабости', unlockLevel:1 }, { slot:2, icon:'💜', name:'Проклятие Чар', unlockLevel:1 }, { slot:3, icon:'🕸️', name:'Сглаз', unlockLevel:30 }, { slot:4, icon:'💀', name:'Зелье Смерти', unlockLevel:40 }] },
  { id: 'svet_slavy', name: 'Свет Славы', maxStars: 10, tier: 5, element: 'fire', base: { str:15,int:22,sta:32,agi:12,acc:16 }, skills: [{ slot:1, icon:'🌟', name:'Ореол Защиты', unlockLevel:1 }, { slot:2, icon:'☀️', name:'Луч Света', unlockLevel:1 }, { slot:3, icon:'🛡️', name:'Стена Света', unlockLevel:30 }, { slot:4, icon:'👼', name:'Слава Небес', unlockLevel:40 }] },
  { id: 'koroleva_morgana', name: 'Королева Моргана', maxStars: 10, tier: 5, element: 'neutral', base: { str:14,int:28,sta:25,agi:13,acc:18 }, skills: [{ slot:1, icon:'👑', name:'Власть Королевы', unlockLevel:1 }, { slot:2, icon:'🌑', name:'Тёмный Приговор', unlockLevel:1 }, { slot:3, icon:'🗡️', name:'Тронный Щит', unlockLevel:30 }, { slot:4, icon:'🌌', name:'Ночь Морганы', unlockLevel:40 }] },
  { id: 'prizrachny_klinok', name: 'Святой Клинка', maxStars: 10, tier: 5, element: 'neutral', base: { str:28,int:13,sta:12,agi:30,acc:25 }, skills: [{ slot:1, icon:'👻', name:'Призрачный Шаг', unlockLevel:1 }, { slot:2, icon:'🗡️', name:'Удар из Ниоткуда', unlockLevel:1 }, { slot:3, icon:'🌑', name:'Тень Смерти', unlockLevel:30 }, { slot:4, icon:'💀', name:'Финальная Тень', unlockLevel:40 }] },
  { id: 'hranitel_bezdny', name: 'Страж Нежити', maxStars: 10, tier: 5, element: 'neutral', base: { str:16,int:22,sta:35,agi:10,acc:15 }, skills: [{ slot:1, icon:'🌀', name:'Врата Бездны', unlockLevel:1 }, { slot:2, icon:'⛓️', name:'Цепи Бездны', unlockLevel:1 }, { slot:3, icon:'🌑', name:'Поглощение', unlockLevel:30 }, { slot:4, icon:'💀', name:'Засасывание в Бездну', unlockLevel:40 }] },
  { id: 'povelitel_drakonov', name: 'Повелитель Драконов', maxStars: 10, tier: 5, element: 'fire', base: { str:23,int:27,sta:16,agi:24,acc:19 }, skills: [{ slot:1, icon:'🐉', name:'Зов Дракона', unlockLevel:1 }, { slot:2, icon:'🔥', name:'Дыхание Огня', unlockLevel:1 }, { slot:3, icon:'🌋', name:'Чешуя Дракона', unlockLevel:30 }, { slot:4, icon:'💥', name:'Ярость Дракона', unlockLevel:40 }] },
  { id: 'bozhestvenny_strazh', name: 'Божественный Страж', maxStars: 10, tier: 5, element: 'fire', base: { str:16,int:24,sta:32,agi:10,acc:15 }, skills: [{ slot:1, icon:'✝️', name:'Божественная Аура', unlockLevel:1 }, { slot:2, icon:'🛡️', name:'Щит Веры', unlockLevel:1 }, { slot:3, icon:'💫', name:'Благословение', unlockLevel:30 }, { slot:4, icon:'👼', name:'Суд Небес', unlockLevel:40 }] },
  { id: 'pavshaya_princessa', name: 'Падшая Принцесса', maxStars: 10, tier: 5, element: 'ice', base: { str:10,int:30,sta:16,agi:20,acc:22 }, skills: [{ slot:1, icon:'🌙', name:'Звёздная Пыль', unlockLevel:1 }, { slot:2, icon:'💫', name:'Падающие Звёзды', unlockLevel:1 }, { slot:3, icon:'🌌', name:'Небесная Милость', unlockLevel:30 }, { slot:4, icon:'👸', name:'Ночь Принцессы', unlockLevel:40 }] },
  { id: 'krovavyy_berserk', name: 'Кровавый Берсерк', maxStars: 10, tier: 5, element: 'fire', base: { str:31,int:8,sta:25,agi:21,acc:13 }, skills: [{ slot:1, icon:'💢', name:'Берсеркерская Ярость', unlockLevel:1 }, { slot:2, icon:'🔴', name:'Кровавый Вихрь', unlockLevel:1 }, { slot:3, icon:'🩸', name:'Кровавая Жажда', unlockLevel:30 }, { slot:4, icon:'💀', name:'Последняя Ярость', unlockLevel:40 }] },
  { id: 'korol_mertvyh', name: 'Король Мёртвых', maxStars: 10, tier: 5, element: 'neutral', base: { str:11,int:31,sta:15,agi:15,acc:26 }, skills: [{ slot:1, icon:'💀', name:'Армия Мертвецов', unlockLevel:1 }, { slot:2, icon:'🦴', name:'Волна Смерти', unlockLevel:1 }, { slot:3, icon:'🌑', name:'Некромантия', unlockLevel:30 }, { slot:4, icon:'☠️', name:'Конец Эпохи', unlockLevel:40 }] },
  { id: 'vladyka_shtormov', name: 'Владыка Штормов', maxStars: 10, tier: 5, element: 'lightning', base: { str:20,int:28,sta:15,agi:26,acc:21 }, skills: [{ slot:1, icon:'⛈️', name:'Аура Шторма', unlockLevel:1 }, { slot:2, icon:'🌪️', name:'Торнадо', unlockLevel:1 }, { slot:3, icon:'⚡', name:'Цепная Молния', unlockLevel:30 }, { slot:4, icon:'🌩️', name:'Конец Света', unlockLevel:40 }] },
  { id: 'kuznechny_grom', name: 'Кузнец Грома', maxStars: 10, tier: 4, element: 'fire', base: { str:16,int:8,sta:35,agi:12,acc:13 }, skills: [{ slot:1, icon:'🔨', name:'Молот Кузни', unlockLevel:1 }, { slot:2, icon:'🛡️', name:'Наковальня Щита', unlockLevel:1 }, { slot:3, icon:'🔥', name:'Раскалённый Панцирь', unlockLevel:30 }, { slot:4, icon:'⚒️', name:'Гнев Кузнеца', unlockLevel:40 }] },
  { id: 'ledyanaya_strazha', name: 'Ледяная Стража', maxStars: 10, tier: 4, element: 'ice', base: { str:8,int:34,sta:14,agi:14,acc:16 }, skills: [{ slot:1, icon:'❄️', name:'Ледяной Укол', unlockLevel:1 }, { slot:2, icon:'🧊', name:'Морозная Пелена', unlockLevel:1 }, { slot:3, icon:'🌨️', name:'Вьюга', unlockLevel:30 }, { slot:4, icon:'⛄', name:'Вечная Мерзлота', unlockLevel:40 }] },
  { id: 'sokoliny_glaz', name: 'Соколиный Глаз', maxStars: 10, tier: 4, element: 'lightning', base: { str:10,int:12,sta:14,agi:26,acc:26 }, skills: [{ slot:1, icon:'🏹', name:'Соколиный Взор', unlockLevel:1 }, { slot:2, icon:'🦅', name:'Пикирующий Удар', unlockLevel:1 }, { slot:3, icon:'💨', name:'Ветер Охоты', unlockLevel:30 }, { slot:4, icon:'🎯', name:'Смертельная Точность', unlockLevel:40 }] },
  { id: 'burevoy_veter', name: 'Буревой Ветер', maxStars: 10, tier: 4, element: 'lightning', base: { str:24,int:10,sta:16,agi:24,acc:14 }, skills: [{ slot:1, icon:'🐎', name:'Штормовой Разгон', unlockLevel:1 }, { slot:2, icon:'🌬️', name:'Порыв Бури', unlockLevel:1 }, { slot:3, icon:'⚡', name:'Молниеносный Наскок', unlockLevel:30 }, { slot:4, icon:'🌀', name:'Вихрь Ветров', unlockLevel:40 }] },
  { id: 'tihaya_smert', name: 'Тихая Смерть', maxStars: 10, tier: 4, element: 'neutral', base: { str:22,int:10,sta:13,agi:22,acc:21 }, skills: [{ slot:1, icon:'🗡️', name:'Безмолвный Клинок', unlockLevel:1 }, { slot:2, icon:'🌑', name:'Шаг во Тьме', unlockLevel:1 }, { slot:3, icon:'💀', name:'Смертельный Укол', unlockLevel:30 }, { slot:4, icon:'⚰️', name:'Тихая Жатва', unlockLevel:40 }] },
  { id: 'strannik_pustoshei', name: 'Странник Пустошей', maxStars: 10, tier: 4, element: 'neutral', base: { str:17,int:17,sta:17,agi:17,acc:17 }, skills: [{ slot:1, icon:'🥾', name:'Шаг Странника', unlockLevel:1 }, { slot:2, icon:'🌵', name:'Дух Пустоши', unlockLevel:1 }, { slot:3, icon:'☀️', name:'Стойкость Пустыни', unlockLevel:30 }, { slot:4, icon:'🧭', name:'Зов Странствий', unlockLevel:40 }] },
  { id: 'klinok_rassveta', name: 'Клинок Рассвета', maxStars: 10, tier: 4, element: 'fire', base: { str:28,int:8,sta:18,agi:16,acc:12 }, skills: [{ slot:1, icon:'⚔️', name:'Рассветный Разруб', unlockLevel:1 }, { slot:2, icon:'🌅', name:'Первый Луч', unlockLevel:1 }, { slot:3, icon:'🔥', name:'Пламя Зари', unlockLevel:30 }, { slot:4, icon:'☀️', name:'Клинок Солнца', unlockLevel:40 }] },
  { id: 'ognenny_strazh', name: 'Огненный Страж', maxStars: 10, tier: 4, element: 'fire', base: { str:18,int:10,sta:34,agi:9,acc:11 }, skills: [{ slot:1, icon:'🔥', name:'Пылающий Щит', unlockLevel:1 }, { slot:2, icon:'🌋', name:'Огненная Стена', unlockLevel:1 }, { slot:3, icon:'🛡️', name:'Несгораемый Панцирь', unlockLevel:30 }, { slot:4, icon:'☄️', name:'Огненный Гнев', unlockLevel:40 }] },
  { id: 'boginya_boya', name: 'Воительница Пламени', maxStars: 10, tier: 5, element: 'fire', base: { str:31,int:13,sta:18,agi:23,acc:17 }, skills: [{ slot:1, icon:'👊', name:'Кулак Богини', unlockLevel:1 }, { slot:2, icon:'🔥', name:'Пламенный Удар', unlockLevel:1 }, { slot:3, icon:'💥', name:'Ярость Воина', unlockLevel:30 }, { slot:4, icon:'🌋', name:'Божественный Гнев', unlockLevel:40 }] },
];

// ── Отряды врагов: те же герои каталога, сборка меняется с уровнем сложности ──
const ENEMY_SQUAD_ROTATIONS = [
  ['bronislav', 'zhdan', 'istoma'],
  ['ogneslav', 'mlada', 'vseslav'],
  ['zvenislava', 'kuznechny_grom', 'yaroslav'],
  ['ledyanaya_strazha', 'sokoliny_glaz', 'burevoy_veter'],
  ['klinok_rassveta', 'ognenny_strazh', 'strannik_pustoshei'],
  ['gromovaya_pech', 'brynhilda', 'rytsar_zari'],
  ['kuklovod', 'vedma_char', 'koroleva_morgana'],
  ['povelitel_haosa', 'krovavyy_berserk', 'vladyka_shtormov'],
  ['bog_yarosti', 'korol_mertvyh', 'povelitel_drakonov'],
  ['boginia_voiny', 'bozhestvenny_strazh', 'boginya_boya'],
];

function pveDifficulty(user, ctx = {}) {
  if (ctx.worldIdx != null && ctx.stageIdx != null) return ctx.worldIdx * 10 + ctx.stageIdx + 1;
  if (ctx.floor != null) return ctx.floor;
  if (ctx.waveNum != null) return 3 + ctx.waveNum * 2;
  return Math.max(0, user.pveTier ?? user.wins ?? 0);
}

function enemyCountForDifficulty(d, ctx = {}) {
  if (ctx.forceCount != null) return ctx.forceCount;
  if (ctx.isBoss) return 3;
  if (d <= 1) return 1;
  if (d <= 10) return 2;
  return 3;
}

function maxHeroTierForDifficulty(d) {
  if (d < 5) return 2;
  if (d < 12) return 3;
  if (d < 22) return 4;
  return 5;
}

function buildEnemyHeroTeam(user, ctx = {}) {
  const difficulty = ctx.difficulty ?? pveDifficulty(user, ctx);
  const count = enemyCountForDifficulty(difficulty, ctx);
  const squadIdx = Math.floor(difficulty / 3) % ENEMY_SQUAD_ROTATIONS.length;
  const squad = ENEMY_SQUAD_ROTATIONS[squadIdx];
  const maxTier = maxHeroTierForDifficulty(difficulty);
  const pool = HERO_TEMPLATES.filter(t => t.tier <= maxTier);
  const used = new Set();
  const templates = [];

  for (let i = 0; i < count; i++) {
    let t = HERO_TEMPLATES.find(x => x.id === squad[i % squad.length]);
    if (!t || t.tier > maxTier || used.has(t.id)) {
      const avail = pool.filter(p => !used.has(p.id));
      t = avail[(squadIdx + i + difficulty) % Math.max(1, avail.length)] || pool[i % pool.length];
    }
    if (t) { templates.push(t); used.add(t.id); }
  }

  const level = Math.max(1, Math.floor(2 + difficulty * 0.55));
  const powerMult = 1 + difficulty * 0.042;
  const bossMult = ctx.isBoss ? 1.4 : 1;
  const waveMult = ctx.waveScale || 1;

  return templates.map((template, i) => {
    const lvl = level + i;
    const statMult = (1 + (lvl - 1) * 0.055) * powerMult * bossMult * waveMult;
    const base = template.base;
    const stats = {
      str: Math.round(base.str * statMult),
      int: Math.round(base.int * statMult),
      sta: Math.round(base.sta * statMult),
      agi: Math.round(base.agi * statMult),
      acc: Math.round(base.acc * statMult),
    };
    const maxHp = Math.round((stats.sta * 40 + 600) * bossMult * waveMult);
    const skillLvl = Math.min(40, Math.max(1, Math.floor(lvl / 2)));
    return {
      templateId: template.id,
      name: template.name,
      element: template.element,
      level: lvl,
      stats,
      maxHp,
      role: inferRole(stats),
      skills: (template.skills || []).map(s => ({
        ...s,
        level: s.unlockLevel <= skillLvl ? skillLvl : 0,
      })),
    };
  });
}

function battleBackgroundTheme(ctx = {}) {
  if (ctx.isPvp) return (ctx.difficulty || 0) % 2 === 0 ? 'pvp-desert' : 'pvp-castle';
  if (ctx.worldIdx === 1) return 'desert';
  if (ctx.worldIdx === 2) return 'winter';
  if (ctx.worldIdx === 0) return 'forest';
  // Башня — лесная поляна на ранних этажах (без темы ruins с каменными плитами)
  if (ctx.floor != null) {
    if (ctx.floor <= 20) return 'forest';
    if (ctx.floor <= 40) return 'desert';
    return 'winter';
  }
  const d = ctx.difficulty || 0;
  if (d < 10) return 'forest';
  if (d < 22) return 'forest';
  return 'winter';
}

function enemyPreviewFromTeam(team) {
  return team.map(e => ({
    name: e.name,
    templateId: e.templateId,
    level: e.level,
    image: e.image || null,
    isBoss: !!e.isBoss,
  }));
}

// ── Супер-монстры на каждом 10-м этаже арены ──
const SUPER_MONSTER_TEMPLATES = {
  10: {
    templateId: 'boss_swamp_hydra',
    name: 'Пожиратель Топей',
    element: 'neutral',
    role: 'tank',
    image: '/images/monsters/boss-floor-10.png',
    base: { str: 24, int: 9, sta: 32, agi: 8, acc: 11 },
    skills: [
      { slot: 1, icon: '🐊', name: 'Топейное Сокрушение', unlockLevel: 1 },
      { slot: 2, icon: '☠️', name: 'Ядовитая Миазма', unlockLevel: 1 },
      { slot: 3, icon: '🛡️', name: 'Чешуя Болота', unlockLevel: 1 },
      { slot: 4, icon: '🌊', name: 'Прилив Тьмы', unlockLevel: 1 },
    ],
  },
  20: {
    templateId: 'boss_sand_colossus',
    name: 'Колосс Пустошей',
    element: 'fire',
    role: 'tank',
    image: '/images/monsters/boss-floor-20.png',
    base: { str: 26, int: 11, sta: 30, agi: 10, acc: 13 },
    skills: [
      { slot: 1, icon: '🦂', name: 'Удар Песков', unlockLevel: 1 },
      { slot: 2, icon: '🔥', name: 'Огненная Буря', unlockLevel: 1 },
      { slot: 3, icon: '🪨', name: 'Каменная Броня', unlockLevel: 1 },
      { slot: 4, icon: '🌪️', name: 'Песчаный Вихрь', unlockLevel: 1 },
    ],
  },
  30: {
    templateId: 'boss_frost_lich',
    name: 'Ледяной Лич',
    element: 'ice',
    role: 'mage',
    image: '/images/monsters/boss-floor-30.png',
    base: { str: 11, int: 30, sta: 18, agi: 14, acc: 20 },
    skills: [
      { slot: 1, icon: '❄️', name: 'Ледяной Шип', unlockLevel: 1 },
      { slot: 2, icon: '🌀', name: 'Метель', unlockLevel: 1 },
      { slot: 3, icon: '💀', name: 'Проклятие Холода', unlockLevel: 1 },
      { slot: 4, icon: '🧊', name: 'Вечная Зима', unlockLevel: 1 },
    ],
  },
};

function superMonsterTemplateForFloor(floor) {
  const key = floor <= 30 ? floor : (((Math.floor(floor / 10) - 1) % 3) + 1) * 10;
  return SUPER_MONSTER_TEMPLATES[key] || SUPER_MONSTER_TEMPLATES[10];
}

function buildSuperMonsterTeam(floor, teamAvgLevel = 5) {
  const def = superMonsterTemplateForFloor(floor);
  const bossTier = Math.floor(floor / 10);
  const scale = Math.pow(1.105, floor);
  const heroCurve = 1 + teamAvgLevel * 0.08;
  const lvl = Math.max(1, Math.floor(3 + floor * 0.6));
  const statMult = (1 + (lvl - 1) * 0.06) * (1 + floor * 0.045) * heroCurve * 1.55;
  const stats = {
    str: Math.round(def.base.str * statMult),
    int: Math.round(def.base.int * statMult),
    sta: Math.round(def.base.sta * statMult * 1.25),
    agi: Math.round(def.base.agi * statMult),
    acc: Math.round(def.base.acc * statMult),
  };
  const maxHp = Math.round((stats.sta * 52 + 900 * bossTier) * scale);
  const skillLvl = Math.min(40, Math.max(1, Math.floor(lvl / 2)));
  return [{
    templateId: def.templateId,
    name: def.name,
    element: def.element,
    level: lvl,
    stats,
    maxHp,
    role: def.role,
    image: def.image,
    isBoss: true,
    skills: def.skills.map(s => ({
      ...s,
      level: s.unlockLevel <= skillLvl ? skillLvl : 0,
    })),
  }];
}

function buildPveEnemies(user, ctx, teamAvgLevel) {
  if (ctx.isBoss && ctx.floor != null) {
    return buildSuperMonsterTeam(ctx.floor, teamAvgLevel);
  }
  const difficulty = ctx.difficulty ?? pveDifficulty(user, ctx);
  return buildEnemyHeroTeam(user, {
    ...ctx,
    difficulty,
    forceCount: ctx.isBoss ? 1 : undefined,
  });
}

const STAR_POOLS = { 5:[], 4:[], 3:[], 2:[] };
HERO_TEMPLATES.forEach(h => STAR_POOLS[h.tier].push(h));

const GACHA_RATES = [
  { stars:5, chance:3 }, { stars:4, chance:15 },
  { stars:3, chance:27 }, { stars:2, chance:55 },
];

function rollHero(forceMin4 = false, forceStars = null) {
  if (forceStars) {
    const pool = STAR_POOLS[forceStars];
    return pool[Math.floor(Math.random() * pool.length)];
  }
  let roll = Math.random() * 100, acc = 0, stars = 2;
  for (const t of GACHA_RATES) { acc += t.chance; if (roll <= acc) { stars = t.stars; break; } }
  if (forceMin4 && stars < 4) stars = 4;
  const pool = STAR_POOLS[stars];
  return pool[Math.floor(Math.random() * pool.length)];
}

const SKILL_NAMES  = ['Удар клинка','Боевой клич','Защитная стойка','Разрушительный шторм'];
const SKILL_UNLOCK = [1, 1, 30, 40];

// ── Роль героя, определяется автоматически по преобладающему стату ──
// (роль реально влияет на бой: кого выбирают в цель и по кому бьют)
function inferRole(base) {
  const { str, int, sta, agi, acc } = base;
  const max = Math.max(str, int, sta, agi, acc);
  if (sta === max) return 'tank';                       // танк — тянет удары на себя
  if (int === max) return 'mage';                        // маг — бьёт по самым незащищённым
  if (agi === max || acc === max) return 'archer';       // лучник — добивает слабых
  if (str === max && agi >= int) return 'cavalry';       // конница — быстрые силовики
  return 'assassin';                                     // ассасин — фокусит слабых, высокий крит
}

// вес "внимания" — насколько часто роль становится случайной целью
const THREAT_WEIGHT = { tank: 4, cavalry: 1.4, support: 1, mage: 0.8, archer: 0.8, assassin: 0.8, boss: 1, dummy: 1, melee: 1 };

// ── Контр-система ролей (по кругу): каждая роль сильна против одной и слаба против другой ──
const ROLE_COUNTER = { tank: 'cavalry', cavalry: 'archer', archer: 'assassin', assassin: 'mage', mage: 'tank' };
const ROLE_COUNTER_BONUS = 1.18; // +18% урона если роль контрит роль цели
function roleCounterMultiplier(attackerRole, defenderRole) {
  return ROLE_COUNTER[attackerRole] === defenderRole ? ROLE_COUNTER_BONUS : 1;
}

// ── Контр-система стихий (по кругу): огонь > лёд > молния > огонь. Нейтральные ни с кем не контрят. ──
const ELEMENT_COUNTER = { fire: 'ice', ice: 'lightning', lightning: 'fire' };
const ELEMENT_COUNTER_BONUS = 1.15; // +15% урона если стихия контрит стихию цели
function elementCounterMultiplier(attackerElement, defenderElement) {
  return ELEMENT_COUNTER[attackerElement] === defenderElement ? ELEMENT_COUNTER_BONUS : 1;
}

// кто выбирает цель осознанно (фокус на слабых), а не по весу
function pickTarget(attacker, enemies, focusTargetName) {
  if (!enemies.length) return null;
  // Фокус-цель, выбранная игроком перед боем — приоритет для команды A, пока цель жива
  if (focusTargetName && attacker.side === 'A') {
    const focused = enemies.find(e => e.name === focusTargetName);
    if (focused) return focused;
  }
  if (attacker.role === 'assassin' || attacker.role === 'archer') {
    // добивают того, у кого меньше всего осталось HP
    return enemies.reduce((min, e) => (e.curHp < min.curHp ? e : min), enemies[0]);
  }
  if (attacker.role === 'mage') {
    // бьют по самому незащищённому (низкая Выносливость)
    return enemies.reduce((min, e) => (e.stats.sta < min.stats.sta ? e : min), enemies[0]);
  }
  // остальные — взвешенный случайный выбор; танки тянут внимание на себя
  const weights = enemies.map(e => THREAT_WEIGHT[e.role] || 1);
  const total = weights.reduce((s, w) => s + w, 0);
  let roll = Math.random() * total;
  for (let i = 0; i < enemies.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return enemies[i];
  }
  return enemies[enemies.length - 1];
}

// ── Крит и уклонение: Точность против Ловкости ──
function resolveHit(attacker, baseDamage) {
  const acc = attacker.stats.acc || 0;
  const specs = attacker.equipSpecials || {};
  const critChance = Math.max(0.05, Math.min(0.40, acc * 0.004));
  const isCrit = Math.random() < critChance;
  const critMult = 1.8 + (specs.critDamage || 0);
  let dmg = Math.round(baseDamage * (isCrit ? critMult : 1) * (0.9 + Math.random() * 0.2));
  if (specs.finalDamage) dmg = Math.round(dmg * (1 + specs.finalDamage));
  return { damage: dmg, isCrit };
}
function checkDodge(attacker, defender) {
  const chance = Math.max(0, Math.min(0.35, (defender.stats.agi - attacker.stats.acc) * 0.004));
  return Math.random() < chance;
}

// ── Ярость: копится с каждым действием и полученным уроном.
//    При 100 ульта срабатывает ГАРАНТИРОВАННО (не по шансу) — реальное "накопил и взорвался" ──
const RAGE_PER_ACTION = 16;
const RAGE_PER_HIT_TAKEN = 12;
const RAGE_PER_CRIT_TAKEN = 20;
const RAGE_MAX = 100;

// ── Статусные эффекты: оглушение/заморозка пропускают ход; молчание/ослепление/проклятие блокируют навыки ──
const CC_SKIP_TURN = new Set(['stun', 'freeze']);
const CC_BLOCK_SKILLS = new Set(['silence', 'blind', 'curse']);

function hasActiveStatus(fighter, types, currentRound) {
  return (fighter.statuses || []).some((s) => types.has(s.type) && s.expiresRound > currentRound);
}

function applyStatusToTarget(target, statusType, duration, currentRound) {
  if (!statusType || duration <= 0) return;
  if (!target.statuses) target.statuses = [];
  target.statuses = target.statuses.filter((s) => s.type !== statusType);
  target.statuses.push({ type: statusType, expiresRound: currentRound + duration });
}

function expireStatuses(fighters, currentRound) {
  fighters.forEach((f) => {
    if (f.statuses) f.statuses = f.statuses.filter((s) => s.expiresRound > currentRound);
  });
}

// ── Выбор действия: обычная атака или один из 4 навыков ──
function chooseAction(attacker, options = {}) {
  const { skillsBlocked = false } = options;
  if (skillsBlocked) return { type: 'attack', skill: null };

  const skills = attacker.skills || [];
  const lvl = attacker.level || 1;
  const s4 = skills.find(s => s.slot === 4);
  const s3 = skills.find(s => s.slot === 3);
  const s2 = skills.find(s => s.slot === 2);
  const s1 = skills.find(s => s.slot === 1);

  // Ультимейт — гарантированно срабатывает, как только ярость заполнена (не случайно!)
  if (s4 && lvl >= (s4.unlockLevel || 40) && (attacker.rage || 0) >= RAGE_MAX) {
    attacker.rage = 0;
    return { type: 'ultimate', skill: s4 };
  }
  if (s3 && lvl >= (s3.unlockLevel || 30) && (attacker.cds[3] || 0) === 0 && Math.random() < 0.4) {
    attacker.cds[3] = 5; return { type: 'support', skill: s3 };
  }
  if (s2 && (attacker.cds[2] || 0) === 0 && Math.random() < 0.35) {
    attacker.cds[2] = 4; return { type: 'aoe', skill: s2 };
  }
  if (s1 && (attacker.cds[1] || 0) === 0 && Math.random() < 0.3) {
    attacker.cds[1] = 3; return { type: 'power', skill: s1 };
  }
  return { type: 'attack', skill: null };
}

function tickCooldowns(fighter) {
  for (const k of [1,2,3,4]) {
    if (fighter.cds[k] > 0) fighter.cds[k] -= 1;
  }
}

// ============================================================
//  ХРАНИЛИЩЕ  (объект в памяти + автосохранение)
//  Локально — game-data.json; на Vercel — Upstash Redis / Vercel KV.
// ============================================================

const users = {};
let guildsRef = null; // заполнится ниже, после объявления guilds
let pendingSave = null;
let gameSecurity = createGameSecurityState();
/** @type {ReturnType<typeof registerAntiCheat> | null} */
let ac = null;

const kingdomWorld = {
  nodes: {},
  marches: {},
  terrain: {},
  garrisons: [],
  nextMarchId: 1,
  version: 0,
};

function applyPersistedState(parsed) {
  if (!parsed) return;
  if (parsed.users) Object.assign(users, parsed.users);
  if (parsed.guilds && guildsRef) Object.assign(guildsRef, parsed.guilds);
  if (parsed.gameSecurity) {
    Object.assign(gameSecurity, createGameSecurityState(), parsed.gameSecurity);
  }
  // kingdom — отключено, данные карты не загружаем

  // ── миграция: доливаем новые поля игрокам, созданным до этого обновления ──
  Object.values(users).forEach(u => {
    ensureSecurityProfile(u);
    ensureSolanaUser(u);
    if (u.castleLevel === undefined)    u.castleLevel = 1;
    if (!u.research)                    u.research = {};
    if (!u.territory)                   u.territory = {};
    if (!u.territorySlots)              u.territorySlots = { gold: 2, wood: 2, stone: 2 };
    if (!u.heroShards)                  u.heroShards = {};
    if (u.lifetimeCrystalsPurchased === undefined) u.lifetimeCrystalsPurchased = 0;
    if (u.towerFloor === undefined) u.towerFloor = 0;
    if (u.constructionQueue === undefined) u.constructionQueue = null;
    if (u.researchQueue === undefined) u.researchQueue = null;
    if (u.heroDust === undefined) u.heroDust = 0;
    if (!u.amulets) u.amulets = {};
    migrateUserBackpack(u);
    if (u.arenaEnergy === undefined) { u.arenaEnergy = 12; u.arenaEnergyUpdatedAt = Date.now(); }
    normalizeUserResources(u);
    if (u.summonPity === undefined) u.summonPity = 0;
    if (u.lordLevel === undefined) u.lordLevel = 1;
    if (u.lordXp === undefined) u.lordXp = 0;
    if (!u.mapProgress) u.mapProgress = defaultMapProgress();
    delete u.kingdomCity;
    normalizeEquipment(u);

    // Чистим "призрачные" записи героев со старых сохранений:
    const validIds = new Set(HERO_TEMPLATES.map(t => t.id));
    const seen = {};
    const cleaned = [];
    u.heroes.forEach(h => {
      if (!validIds.has(h.templateId)) {
        return;
      }
      if (!seen[h.templateId]) {
        seen[h.templateId] = h;
        cleaned.push(h);
      } else {
        const kept = seen[h.templateId];
        if (h.stars > kept.stars || (h.stars === kept.stars && h.level > kept.level)) {
          const idx = cleaned.indexOf(kept);
          cleaned[idx] = h;
          seen[h.templateId] = h;
        }
        backpackAddItem(u, 'card', h.templateId, 1);
      }
    });
    if (cleaned.length !== u.heroes.length) {
      console.log(`🧹 Игрок ${u.id}: убрано ${u.heroes.length - cleaned.length} "призрачных"/дублирующихся записей героев`);
      u.heroes = cleaned;
    }
  });
}

async function loadDataFromDisk() {
  try {
    const parsed = await storage.loadAllUsersForStartup();
    applyPersistedState(parsed);
    console.log(`💾  Прогресс загружен (${storage.getStorageMode()}): ${Object.keys(users).length} игрок(ов)`);
  } catch (e) {
    console.error('⚠️  Не удалось загрузить сохранение:', e.message);
  }
}

let loadPromise = null;
function ensureDataLoaded() {
  if (!loadPromise) loadPromise = loadDataFromDisk();
  return loadPromise;
}

function saveDataToDisk() {
  const current = storage.saveGameData({ users, guilds: guildsRef || {}, gameSecurity })
    .catch(e => {
      console.error('⚠️  Не удалось сохранить прогресс:', e.message);
    })
    .finally(() => {
      if (pendingSave === current) pendingSave = null;
    });
  pendingSave = current;
  return current;
}

async function flushPendingSave() {
  if (pendingSave) await pendingSave;
}

/** Повторная загрузка из KV, если игрок не в памяти (race между serverless-инвокациями). */
async function findUser(userId) {
  if (users[userId]) return users[userId];
  if (!storage.useKv) return null;
  try {
    const fresh = await storage.loadUser(userId);
    if (fresh) {
      users[userId] = fresh;
      ensureSecurityProfile(users[userId]);
      ensureSolanaUser(users[userId]);
      normalizeUserResources(users[userId]);
      return users[userId];
    }
  } catch (e) {
    console.error('⚠️  findUser KV reload:', e.message);
  }
  return null;
}

const EXPEDITION_DURATION_MS = 4 * 60 * 60 * 1000;

function publicExpedition(user) {
  const exp = user?.expedition;
  if (!exp?.readyAt) {
    return { active: false, readyAt: null, ready: false };
  }
  const now = Date.now();
  return { active: true, readyAt: exp.readyAt, ready: now >= exp.readyAt };
}

function newBuildings() {
  const b = {};
  Object.keys(BUILDINGS_META).forEach(k => { b[k] = { level: 1 }; });
  return b;
}

// ============================================================
//  VIP-УРОВНИ — постоянный бонус за общую сумму приобретённых алмазов
//  (задел под реальный донат: как только подключится оплата,
//   каждая покупка алмазов будет увеличивать lifetimeCrystalsPurchased)
// ============================================================
// ============================================================
//  АМУЛЕТЫ — раздел экипировки (Кузница). Не дают статы, дают боевые
//  способности, которые растут по уровню (1-10) и открывают бонус на максимуме.
// ============================================================
const AMULETS = [
  {
    id: 'seal_piercing', name: 'Печать Пробития', icon: '🔺',
    slots: 2,
    unlockLordLevel: 14,
    maxLevel: 10,
    costRes: 'gold',
    effectPerLevel: 0.01, // +1% крита по защите отряда противника за уровень
    desc: (lvl) => `Во время боя даёт +${lvl*1}% крит. удара по отряду противника`,
    bonusAtMax: '🎁 Ур.10: +15% крит. удара по отряду противника вместо обычного бонуса',
  },
  {
    id: 'seal_thorns', name: 'Печать Шипов', icon: '🌵',
    slots: 2,
    unlockLordLevel: 10,
    maxLevel: 10,
    costRes: 'gold',
    effectPerLevel: 0.008, // +0.8% возврата урона атакующему за уровень
    desc: (lvl) => `Возвращает атакующему ${(lvl*0.8).toFixed(1)}% полученного урона`,
    bonusAtMax: '🎁 Ур.10: возврат урона срабатывает даже при уклонении',
  },
  {
    id: 'seal_vampire', name: 'Печать Вампира', icon: '🩸',
    slots: 1,
    unlockLordLevel: 6,
    maxLevel: 10,
    costRes: 'gold',
    effectPerLevel: 0.006, // +0.6% лайфстила от нанесённого урона за уровень
    desc: (lvl) => `Отряд лечится на ${(lvl*0.6).toFixed(1)}% от нанесённого урона`,
    bonusAtMax: '🎁 Ур.10: лечение срабатывает и от урона по площади',
  },
  {
    id: 'seal_endurance', name: 'Печать Стойкости', icon: '🛡️',
    slots: 1,
    unlockLordLevel: 4,
    maxLevel: 10,
    costRes: 'gold',
    effectPerLevel: 0.01, // -1% получаемого урона за уровень
    desc: (lvl) => `Снижает получаемый урон на ${lvl*1}%`,
    bonusAtMax: '🎁 Ур.10: первый смертельный удар в бою оставляет 1 HP (раз за бой)',
  },
];
const AMULET_MAX_SLOTS = 6; // общий пул мест под все надетые амулеты сразу

function getAmuletEffect(user, amuletId) {
  const lvl = (user.amulets && user.amulets[amuletId]) || 0;
  const amulet = AMULETS.find(a => a.id === amuletId);
  return amulet ? lvl * amulet.effectPerLevel : 0;
}
function usedAmuletSlots(user) {
  if (!user.amulets) return 0;
  return Object.entries(user.amulets).reduce((sum, [id, lvl]) => {
    if (lvl <= 0) return sum;
    const a = AMULETS.find(x => x.id === id);
    return sum + (a ? a.slots : 0);
  }, 0);
}

const VIP_LEVELS = [
  { level:0, need:0,    bonusIncome:0,    bonusCombat:0,    shopDiscount:0    },
  { level:1, need:100,  bonusIncome:0.03, bonusCombat:0.02, shopDiscount:0.03 },
  { level:2, need:300,  bonusIncome:0.06, bonusCombat:0.04, shopDiscount:0.05 },
  { level:3, need:700,  bonusIncome:0.10, bonusCombat:0.07, shopDiscount:0.08 },
  { level:4, need:1500, bonusIncome:0.15, bonusCombat:0.10, shopDiscount:0.12 },
  { level:5, need:3000, bonusIncome:0.20, bonusCombat:0.15, shopDiscount:0.15 },
];
function getVipTier(user) {
  const spent = user.lifetimeCrystalsPurchased || 0;
  let tier = VIP_LEVELS[0];
  for (const t of VIP_LEVELS) { if (spent >= t.need) tier = t; }
  return tier;
}
function getVipProgress(user) {
  const spent = user.lifetimeCrystalsPurchased || 0;
  const tier = getVipTier(user);
  const nextTier = VIP_LEVELS.find(t => t.level === tier.level + 1);
  return { ...tier, spent, next: nextTier || null };
}

function calcIncome(buildings, user = null) {
  const researchBonus = user ? getResearchEffect(user, 'production') : 0;
  const vipBonus = user ? getVipTier(user).bonusIncome : 0;
  const bonus = 1 + researchBonus + vipBonus;
  return {
    gold:     (2 + buildings.kazarma.level * 0.5 + buildings.akademiya.level * 0.3) * bonus,
    wood:     (1.5 + buildings.kuznitsa.level * 0.4) * bonus,
    stone:    (1 + buildings.sokrovischnitsa.level * 0.3) * bonus,
    crystals: 0, // алмазы не фармятся пассивно — только донат, награды PvE-боссов, ежедневки, сундуки
  };
}

// Кап золота растёт с сокровищницей: ур.1 = 15K, ур.5 = 55K, ур.10 = 105K —
// хватает на ~1.5 часа оффлайна на старте и на большие покупки позже
function goldCapFor(user) {
  return 5000 + user.buildings.sokrovischnitsa.level * 10000;
}

function applyPassiveIncome(user) {
  normalizeUserResources(user);
  const now = Date.now();
  const sec = (now - user.lastUpdate) / 1000;
  if (sec <= 0) return;
  const income = calcIncome(user.buildings, user);
  const goldCap = goldCapFor(user);
  // копим только пассивным доходом до капа; награды боёв/сундуков капом не режутся
  if (user.resources.gold < goldCap) {
    user.resources.gold = Math.min(goldCap, user.resources.gold + income.gold * sec);
  }
  user.resources.wood    += income.wood    * sec;
  user.resources.stone   += income.stone   * sec;
  user.resources.crystals+= income.crystals* sec;
  user.lastUpdate = now;
}

function statsAtLevel(hero) {
  const mult = (1 + (hero.level-1)*0.06) * (1 + (hero.stars-1)*0.12);
  const b = hero.base;
  const exp = hero.expertise || { str:0, int:0, sta:0, agi:0, acc:0 };
  return {
    str:Math.round(b.str*mult*(1+exp.str*0.03)), int:Math.round(b.int*mult*(1+exp.int*0.03)),
    sta:Math.round(b.sta*mult*(1+exp.sta*0.03)), agi:Math.round(b.agi*mult*(1+exp.agi*0.03)),
    acc:Math.round(b.acc*mult*(1+exp.acc*0.03)),
  };
}

// Очков экспертизы — 1 за каждые 5 уровней героя (макс 10 на 50 уровне)
function expertisePointsEarned(level) { return Math.floor(level / 5); }
function expertisePointsSpent(expertise) {
  if (!expertise) return 0;
  return Object.values(expertise).reduce((s,v) => s+v, 0);
}

function heroMaxHp(hero, kazarmaLvl) {
  const s = statsAtLevel(hero);
  return Math.round((s.sta * 40 + 600) * (1 + kazarmaLvl * 0.05));
}

function lordXpToNext(level) {
  return Math.max(100, (level || 1) * 100);
}

function publicLordState(user) {
  const level = user.lordLevel || 1;
  return { level, xp: user.lordXp || 0, xpToNext: lordXpToNext(level) };
}

function addLordXpServer(user, rawAmount) {
  const akademiyaLevel = user.buildings?.akademiya?.level || 1;
  const bonus = 1 + akademiyaLevel * 0.06;
  const amount = Math.round(Math.max(0, rawAmount) * bonus);
  let level = user.lordLevel || 1;
  let xp = (user.lordXp || 0) + amount;
  let xpToNext = lordXpToNext(level);
  while (xp >= xpToNext) {
    xp -= xpToNext;
    level += 1;
    xpToNext = lordXpToNext(level);
  }
  user.lordLevel = level;
  user.lordXp = xp;
  return publicLordState(user);
}

function ensureUser(userId, profile = {}, refBy = null) {
  if (users[userId]) return users[userId];
  users[userId] = {
    id: userId,
    firstName: profile.first_name || 'Герой',
    resources: { gold:1200, wood:600, stone:450, crystals:80, iron:0, summonCards:0 },
    buildings: newBuildings(),
    heroes: [],
    lastUpdate: Date.now(),
    firstLogin: true,
    guildId: null,
    // ── новая статистика ──
    wins: 0,
    losses: 0,
    referredBy: null,
    referralCount: 0,
    loginStreak: 0,
    lastLoginDay: null,      // строка 'YYYY-MM-DD'
    dailyClaimedToday: false,
    lastSpinAt: 0,
    claimedRankTiers: [],    // список уже полученных сундуков за ранг мощи
    // ── уровень замка (шлюз для остального) ──
    castleLevel: 1,
    // ── исследовательский институт: { nodeId: tier } ──
    research: {},
    // ── территория: { slotKey: { claimed, claimedAt } } ──
    territory: {},
    // ── сколько участков каждого ресурса открыто (расширение территории) ──
    territorySlots: { gold: 2, wood: 2, stone: 2 },
    // ── осколки героев для бесплатного открытия ──
    heroShards: {}, // { templateId: count }
    // ── VIP: сколько алмазов всего приобретено (задел под реальный донат) ──
    lifetimeCrystalsPurchased: 0,
    // ── Башня: максимальный пройденный этаж ──
    towerFloor: 0,
    pveTier: 0,
    // ── Таймеры прокачки: одна стройка (здания+замок) и одно исследование одновременно ──
    constructionQueue: null, // { type:'building'|'castle', key, targetLevel, finishAt }
    researchQueue: null,     // { nodeId, targetTier, finishAt }
    heroDust: 0,
    // ── Реликвии ──
    amulets: {}, // { amuletId: level }
    // ── Рюкзак: карты, снаряжение, сундуки, материалы (ключи "type:id") ──
    backpackItems: {},
    backpackSlots: 40,
    // ── Лимит боёв на арене ──
    arenaEnergy: 12,
    arenaEnergyUpdatedAt: Date.now(),
    summonPity: 0,
    tutorialStep: 0,
    lordAvatarTemplateId: null,
    expedition: null, // { readyAt } — поход героев (Маяк)
    solana: null, // wallet, token balance, claims — см. token-economy.js
    lordLevel: 1,
    lordXp: 0,
    arenaRating: 1000,
    seasonId: null,
    seasonPoints: 0,
    seasonRewardsClaimed: [],
    seasonPvpWins: 0,
    seasonPvpLosses: 0,
    mapProgress: defaultMapProgress(),
  };
  ensureSolanaUser(users[userId]);
  ensureSecurityProfile(users[userId]);
  normalizeUserResources(users[userId]);
  // засчитываем реферала (только у нового игрока, только один раз)
  if (refBy && users[refBy] && refBy !== userId) {
    users[userId].referredBy = refBy;
    users[refBy].referralCount = (users[refBy].referralCount || 0) + 1;
    users[refBy].resources.crystals += 50; // награда пригласившему
    users[refBy].resources.gold     += 300;
  }
  return users[userId];
}

// ── Дневной вход: строка сегодняшней даты по UTC ──
function todayStr() {
  return new Date().toISOString().slice(0, 10); // 'YYYY-MM-DD'
}

// Обновляет стрик входа при каждом /api/init. Не даёт награду сама — только считает дни.
function touchDailyLogin(user) {
  const today = todayStr();
  if (user.lastLoginDay === today) return; // уже заходил сегодня
  const y = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  if (user.lastLoginDay === y) {
    user.loginStreak = (user.loginStreak % 7) + 1; // продолжаем стрик, цикл 7 дней
  } else {
    user.loginStreak = 1; // пропустил день — начинаем заново
  }
  user.lastLoginDay = today;
  user.dailyClaimedToday = false;
}

const DAILY_REWARDS = [
  { day:1, gold:100,  wood:0,   stone:0,   crystals:0  },
  { day:2, gold:150,  wood:100, stone:0,   crystals:0  },
  { day:3, gold:200,  wood:0,   stone:100, crystals:5  },
  { day:4, gold:250,  wood:150, stone:100, crystals:0  },
  { day:5, gold:300,  wood:0,   stone:0,   crystals:10 },
  { day:6, gold:400,  wood:200, stone:150, crystals:10 },
  { day:7, gold:600,  wood:300, stone:250, crystals:40 }, // финал недели — жирная награда
];

// ============================================================
//  ЕЖЕДНЕВНЫЕ ЗАДАНИЯ — серверные, сброс раз в день
// ============================================================
const DAILY_QUEST_DEFS = [
  { id: 'battles3',  icon: '⚔️', title: 'Проведи 3 боя',            metric: 'battles',           target: 3, reward: { gold: 800,  crystals: 30 } },
  { id: 'pveWin1',   icon: '👹', title: 'Победи на этаже монстров',  metric: 'pveWins',           target: 1, reward: { crystals: 40 } },
  { id: 'summon1',   icon: '✨', title: 'Призови героя на Алтаре',   metric: 'summons',           target: 1, reward: { gold: 500,  crystals: 20 } },
  { id: 'craft1',    icon: '⚒️', title: 'Скрафтуй снаряжение',       metric: 'crafts',            target: 1, reward: { crystals: 30 } },
  { id: 'chest1',    icon: '🎁', title: 'Открой сундук',             metric: 'chestsOpened',      target: 1, reward: { gold: 600,  crystals: 15 } },
  { id: 'collect1',  icon: '⛏️', title: 'Собери ресурсы с шахты',    metric: 'territoryCollects', target: 1, reward: { gold: 400,  wood: 300 } },
  { id: 'levelup2',  icon: '📈', title: 'Прокачай героев 2 раза',    metric: 'heroLevelUps',      target: 2, reward: { gold: 500,  crystals: 15 } },
];

function ensureDailyQuests(user) {
  const today = new Date().toISOString().slice(0, 10);
  if (!user.dailyQuests || user.dailyQuests.date !== today) {
    user.dailyQuests = { date: today, progress: {}, claimed: [] };
  }
  return user.dailyQuests;
}

function questProgress(user, metric, amount = 1) {
  const dq = ensureDailyQuests(user);
  dq.progress[metric] = (dq.progress[metric] || 0) + amount;
}

function publicDailyQuests(user) {
  const dq = ensureDailyQuests(user);
  return DAILY_QUEST_DEFS.map((q) => {
    const progress = Math.min(dq.progress[q.metric] || 0, q.target);
    const claimed = dq.claimed.includes(q.id);
    return { id: q.id, icon: q.icon, title: q.title, target: q.target, progress, claimed, claimable: progress >= q.target && !claimed, reward: q.reward };
  });
}

// ============================================================
//  Anti-cheat middleware + Solana routes (до всех защищённых handlers)
// ============================================================
ac = registerAntiCheat(app, { gameSecurity, users, saveDataToDisk, publicState });
registerSolanaRoutesSafe(app, { users, saveDataToDisk, publicState, antiCheat: ac });
app.use(authMiddleware);

app.post('/api/quests/claim', (req, res) => {
  const { userId, questId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const lock = ac.assertActionAllowed(user, 'rewards');
  if (!lock.ok) return res.status(403).json(lock);
  applyPassiveIncome(user);

  const def = DAILY_QUEST_DEFS.find((q) => q.id === questId);
  if (!def) return res.status(400).json({ error: 'Неизвестное задание' });
  const dq = ensureDailyQuests(user);
  if (dq.claimed.includes(questId)) return res.status(400).json({ error: 'Награда уже получена' });
  if ((dq.progress[def.metric] || 0) < def.target) return res.status(400).json({ error: 'Задание ещё не выполнено' });

  const claimId = `quest_${questId}_${dq.dayKey || 'today'}`;
  const dup = ac.assertNotClaimed(user, 'quest', claimId);
  if (!dup.ok) return res.status(400).json(dup);

  dq.claimed.push(questId);
  const requestId = req.securityContext?.requestId;
  ac.applyResourceChange(user, def.reward, {
    actionType: 'quest_claim',
    requestId,
    meta: { questId, claimId },
  });
  ac.recordClaim(user, 'quest', claimId, { requestId });
  ac.runAntiAbuseChecks(user, 'reward', req, { questId });
  saveDataToDisk();
  res.json({ questId, reward: def.reward, user: publicState(user) });
});

app.post('/api/tutorial/advance', (req, res) => {
  const { userId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  if (user.tutorialStep == null) user.tutorialStep = 0;
  if (user.tutorialStep >= 0 && user.tutorialStep < 5) user.tutorialStep += 1;
  saveDataToDisk();
  res.json({ user: publicState(user) });
});

app.post('/api/tutorial/skip', (req, res) => {
  const { userId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  user.tutorialStep = -1;
  saveDataToDisk();
  res.json({ user: publicState(user) });
});

// ── Общая мощь игрока (герои) — используется в рейтинге и тирах наград ──
function heroPower(user) {
  return user.heroes.reduce((sum, h) => {
    const s = statsAtLevel(h);
    return sum + s.str + s.int + s.sta + s.agi + s.acc;
  }, 0);
}

// ── Тиры наград за мощь (сундуки) ──
const RANK_TIERS = [
  { id:'t1', minPower:200,   name:'Бронзовый сундук',  icon:'🥉', gold:200,  crystals:10 },
  { id:'t2', minPower:600,   name:'Серебряный сундук', icon:'🥈', gold:500,  crystals:25 },
  { id:'t3', minPower:1500,  name:'Золотой сундук',    icon:'🥇', gold:1200, crystals:60 },
  { id:'t4', minPower:3500,  name:'Сундук Героя',      icon:'🏆', gold:2500, crystals:120 },
  { id:'t5', minPower:7000,  name:'Сундук Легенды',    icon:'👑', gold:5000, crystals:250 },
];

// ============================================================
//  ИССЛЕДОВАТЕЛЬСКИЙ ИНСТИТУТ — постоянные % бонусы, несколько тиров
// ============================================================
const RESEARCH_NODES = [
  // ── Экономика ──
  { id:'production',  icon:'🌾', name:'Производство',       desc:'Доход всех ресурсов',       category:'economy', maxTier:5, costRes:'gold',  effectPerTier:0.06 },
  { id:'fortune',      icon:'💎', name:'Удача',              desc:'Больше алмазов из наград',   category:'economy', maxTier:5, costRes:'stone', effectPerTier:0.05 },
  { id:'excavation',   icon:'⛏️', name:'Раскопки',           desc:'Доход с территории',         category:'economy', maxTier:5, costRes:'stone', effectPerTier:0.07 },
  // ── Военное дело ──
  { id:'combat_power', icon:'⚔️', name:'Боевая мощь',        desc:'Урон в бою',                 category:'military', maxTier:5, costRes:'gold',  effectPerTier:0.04 },
  { id:'defense',      icon:'🛡️', name:'Защита',             desc:'Больше HP отряда',           category:'military', maxTier:5, costRes:'gold',  effectPerTier:0.05 },
  { id:'precision',    icon:'🎯', name:'Точность',           desc:'Шанс критического удара',    category:'military', maxTier:5, costRes:'wood',  effectPerTier:0.05 },
  { id:'evasion',      icon:'💨', name:'Уклонение',          desc:'Шанс избежать удара',        category:'military', maxTier:5, costRes:'wood',  effectPerTier:0.05 },
  // ── Развитие ──
  { id:'construction', icon:'🔨', name:'Строительство',      desc:'Скидка на прокачку зданий',  category:'growth', maxTier:5, costRes:'wood',  effectPerTier:0.05 },
  { id:'training',     icon:'🎓', name:'Подготовка героев',  desc:'Скидка на прокачку героев',  category:'growth', maxTier:5, costRes:'wood',  effectPerTier:0.05 },
  { id:'expedition',   icon:'🚩', name:'Экспедиции',         desc:'Награда за поход героев',    category:'growth', maxTier:5, costRes:'stone', effectPerTier:0.08 },
];
const RESEARCH_CATEGORIES = [
  { id:'economy',  name:'Экономика',     icon:'🌾' },
  { id:'military', name:'Военное дело',  icon:'⚔️' },
  { id:'growth',   name:'Развитие',      icon:'📈' },
];
const RESEARCH_UNLOCK_CASTLE_LVL = 2; // институт открывается с 2 уровня Замка

function getResearchEffect(user, nodeId) {
  const tier = (user.research && user.research[nodeId]) || 0;
  const node = RESEARCH_NODES.find(n => n.id === nodeId);
  return node ? tier * node.effectPerTier : 0;
}

function publicState(user) {
  applyPassiveIncome(user);
  autoClaimConstruction(user);
  autoClaimResearch(user);
  ensurePvpSeasonUser(user);
  return {
    id:        user.id,
    firstName: user.firstName,
    resources: {
      gold:     Math.floor(user.resources.gold),
      wood:     Math.floor(user.resources.wood),
      stone:    Math.floor(user.resources.stone),
      iron:     Math.floor(user.resources.iron || 0),
      crystals: Math.floor(user.resources.crystals),
      summonCards: Math.floor(user.resources.summonCards || 0),
    },
    income:    calcIncome(user.buildings, user),
    buildings: user.buildings,
    heroes:    user.heroes.map(h => ({
      ...h,
      stats: statsAtLevel(h),
      maxHp: heroMaxHp(h, user.buildings.kazarma.level),
    })),
    firstLogin: user.firstLogin,
    guildId: user.guildId || null,
    // ── новое ──
    wins: user.wins || 0,
    losses: user.losses || 0,
    power: heroPower(user),
    referralCount: user.referralCount || 0,
    loginStreak: user.loginStreak || 0,
    dailyClaimedToday: !!user.dailyClaimedToday,
    claimedRankTiers: user.claimedRankTiers || [],
    lastSpinAt: user.lastSpinAt || 0,
    // ── замок / институт / территория / осколки ──
    castleLevel: user.castleLevel || 1,
    research: user.research || {},
    territory: user.territory || {},
    territorySlots: user.territorySlots || { gold:2, wood:2, stone:2 },
    heroShards: user.heroShards || {},
    expeditionBonus: getResearchEffect(user, 'expedition'),
    expedition: publicExpedition(user),
    vip: getVipProgress(user),
    towerFloor: user.towerFloor || 0,
    pveTier: user.pveTier || 0,
    heroDust: Math.floor(user.heroDust || 0),
    amulets: user.amulets || {},
    amuletSlotsUsed: usedAmuletSlots(user),
    amuletSlotsMax: AMULET_MAX_SLOTS,
    backpack: legacyCardBackpack(user),
    backpackItems: { ...(user.backpackItems || {}) },
    backpackGrid: getBackpackGrid(user).slots,
    backpackUsed: backpackUsedSlots(user),
    backpackSlots: user.backpackSlots || 40,
    goldCap: goldCapFor(user),
    dailyQuests: publicDailyQuests(user),
    tutorialStep: user.tutorialStep ?? -1,
    arenaEnergy: getArenaEnergy(user),
    arenaEnergyMax: ARENA_ENERGY_MAX,
    msUntilNextArenaEnergy: msUntilNextArenaEnergy(user),
    constructionQueue: user.constructionQueue || null,
    researchQueue: user.researchQueue || null,
    summonPity: user.summonPity || 0,
    equipped: user.equipped || {},
    equipmentInventory: user.equipmentInventory || [],
    equipmentBonus: calcEquipStatBonus(getEquippedItems(user)),
    equipmentSpecials: aggregateEquipSpecials(getEquippedItems(user)),
    lordAvatarTemplateId: user.lordAvatarTemplateId || null,
    lord: publicLordState(user),
    mapProgress: user.mapProgress || defaultMapProgress(),
    solana: publicSolanaState(user),
    arenaRating: user.arenaRating ?? 1000,
    season: publicSeasonState(user),
  };
}

function pickPvpOpponent(userId) {
  return pickPvpOpponentSeason(userId, users, heroPower);
}

function addHeroToUser(user, template) {
  const existing = user.heroes.find(h => h.templateId === template.id);
  if (existing) {
    // Дубликат идёт в рюкзак — игрок сам решает, сливать ли его в звезду или разрушить на пыль (common/rare)
    const add = backpackAddItem(user, 'card', template.id, 1);
    if (!add.ok) {
      const fallbackDust = 15;
      user.heroDust = (user.heroDust || 0) + fallbackDust;
      return { ...existing, stats: statsAtLevel(existing), isDuplicate: true, wentToBackpack: false, backpackFull: true, dustGained: fallbackDust };
    }
    return { ...existing, stats: statsAtLevel(existing), isDuplicate: true, wentToBackpack: true, dustGained: 0 };
  }
  const hero = {
    uid:        template.id + '_' + Math.random().toString(36).slice(2, 9),
    templateId: template.id,
    name:       template.name,
    maxStars:   template.maxStars,
    stars:      1,
    level:      1,
    hp:         1000,
    healAt:     0,
    image:      `/images/heroes/${template.id}.png`,
    base:       template.base,
    element:    template.element || 'neutral',
    skills:     (template.skills || SKILL_NAMES.map((n,i) => ({ name:n, slot:i+1, unlockLevel:SKILL_UNLOCK[i] })))
                  .map(s => ({ ...s, level: 0 })),
    expertise:  { str:0, int:0, sta:0, agi:0, acc:0 },
  };
  user.heroes.push(hero);
  return { ...hero, stats: statsAtLevel(hero), isDuplicate: false, dustGained: 0 };
}

// Сколько карт-дублей нужно слить, чтобы поднять героя с текущей звезды на следующую (растёт: 2,3,4,5,6...)
function fusionCardsNeeded(currentStars) {
  return currentStars + 1;
}

// Цена звезды растёт с текущим числом звёзд и редкостью героя (легендарки дороже)

// ============================================================
//  РОУТЫ
// ============================================================

app.post('/api/init', (req, res) => {
  let userId;
  let profile = {};
  let ref = req.body.ref;
  let sessionToken = null;

  if (req.body.initData && BOT_TOKEN) {
    const auth = createAuthFromInit(req.body.initData);
    if (!auth.ok) return res.status(401).json({ error: auth.error, code: 'INIT_DATA_INVALID' });
    userId = auth.userId;
    profile = auth.profile || {};
    sessionToken = auth.sessionToken;
    if (auth.startParam?.startsWith('ref_')) ref = auth.startParam.slice(4);
  } else if (ALLOW_GUEST && req.body.userId) {
    userId = String(req.body.userId);
    profile = req.body.profile || {};
    sessionToken = signSession(userId);
  } else {
    return res.status(401).json({
      error: 'Откройте игру через Telegram или включите AUTH_ALLOW_GUEST=1 для локальной разработки',
      code: 'AUTH_REQUIRED',
    });
  }

  const isNewUser = !users[userId];
  const user = ensureUser(userId, profile, ref);

  // ── Офлайн-доход: сколько ресурсов накопилось, пока игрока не было ──
  const beforeGold = user.resources.gold, beforeWood = user.resources.wood;
  const beforeStone = user.resources.stone, beforeCrystals = user.resources.crystals;
  const elapsedMs = Date.now() - user.lastUpdate;
  applyPassiveIncome(user);
  const offlineGain = {
    gold:     Math.floor(user.resources.gold     - beforeGold),
    wood:     Math.floor(user.resources.wood     - beforeWood),
    stone:    Math.floor(user.resources.stone    - beforeStone),
    crystals: Math.floor(user.resources.crystals - beforeCrystals),
  };
  // Показываем попап офлайн-дохода только если отсутствовал больше 2 минут и это не первый вход
  const showOfflinePopup = !isNewUser && elapsedMs > 2 * 60 * 1000 &&
    (offlineGain.gold > 0 || offlineGain.wood > 0 || offlineGain.stone > 0 || offlineGain.crystals > 0);

  // ── Дневной вход ──
  touchDailyLogin(user);
  ensurePvpSeasonUser(user);

  let starterPulls = null;
  if (user.firstLogin && user.heroes.length === 0) {
    // Гарантированный приветственный набор: 1 эпический + 1 редкий + 1 обычный (не случайно, как в обычной гаче)
    starterPulls = [
      addHeroToUser(user, rollHero(false, 4)), // эпический
      addHeroToUser(user, rollHero(false, 3)), // редкий
      addHeroToUser(user, rollHero(false, 2)), // обычный
    ];
    user.firstLogin = false;
  }

  saveDataToDisk();
  res.json({
    user: publicState(user),
    sessionToken,
    starterPulls,
    offline: showOfflinePopup ? { ...offlineGain, awaySeconds: Math.round(elapsedMs/1000) } : null,
    equipmentCatalog: CRAFT_RECIPES.map(enrichRecipe),
    authMode: BOT_TOKEN ? 'telegram' : 'guest',
  });
});

app.get('/api/user/:userId', async (req, res) => {
  const user = await findUser(req.params.userId);
  if (!user) return res.status(404).json({ error: 'not found' });
  res.json({ user: publicState(user) });
});

// Lord XP is granted server-side after battles — client cannot add XP directly.
app.post('/api/lord/add-xp', (_req, res) => {
  res.status(403).json({
    error: 'Опыт лорда начисляется автоматически после боёв',
    code: 'LORD_XP_SERVER_ONLY',
  });
});

// ── Поход героев (Маяк в Замке) ──
app.get('/api/expedition/status/:userId', async (req, res) => {
  const user = await findUser(req.params.userId);
  if (!user) return res.status(404).json({ error: 'not found' });
  res.json({ expedition: publicExpedition(user) });
});

app.post('/api/expedition/start', async (req, res) => {
  const { userId } = req.body;
  const user = await findUser(userId);
  if (!user) return res.status(404).json({ error: 'not found' });
  applyPassiveIncome(user);
  const current = publicExpedition(user);
  if (current.active && !current.ready) {
    return res.status(400).json({ error: 'Отряд уже в походе' });
  }
  user.expedition = { readyAt: Date.now() + EXPEDITION_DURATION_MS };
  saveDataToDisk();
  res.json({ expedition: publicExpedition(user), user: publicState(user) });
});

app.post('/api/expedition/claim', async (req, res) => {
  const { userId } = req.body;
  const user = await findUser(userId);
  if (!user) return res.status(404).json({ error: 'not found' });
  applyPassiveIncome(user);
  const current = publicExpedition(user);
  if (!current.active) return res.status(400).json({ error: 'Нет активного похода' });
  if (!current.ready) return res.status(400).json({ error: 'Поход ещё не завершён' });
  const bonus = 1 + getResearchEffect(user, 'expedition');
  const goldReward = Math.round(100 * bonus);
  user.resources.gold += goldReward;
  user.expedition = null;
  saveDataToDisk();
  res.json({ goldReward, expedition: publicExpedition(user), user: publicState(user) });
});

app.post('/api/profile/avatar', (req, res) => {
  const { userId, templateId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  if (templateId == null || templateId === '') {
    user.lordAvatarTemplateId = null;
    saveDataToDisk();
    return res.json({ user: publicState(user) });
  }
  const owned = (user.heroes || []).some((h) => h.templateId === templateId);
  if (!owned) return res.status(400).json({ error: 'Герой не в коллекции' });
  user.lordAvatarTemplateId = templateId;
  saveDataToDisk();
  res.json({ user: publicState(user) });
});

app.get('/api/battle/pvp-preview/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const lock = ac.assertActionAllowed(user, 'pvp');
  if (!lock.ok) return res.status(403).json(lock);
  ensurePvpSeasonUser(user);
  const preview = pickPvpOpponent(req.params.userId);
  preview.userRating = user.arenaRating ?? 1000;
  const session = ac.createPvpSession(user, preview);
  saveDataToDisk();
  res.json({ ...preview, pvpSessionId: session.pvpSessionId, pvpExpiresAt: session.expiresAt });
});

app.post('/api/building/upgrade', (req, res) => {
  const { userId, building } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  if (!BUILDINGS_META[building]) return res.status(400).json({ error: 'unknown building' });

  applyPassiveIncome(user);
  autoClaimConstruction(user);
  if (user.constructionQueue) return res.status(400).json({ error: 'Стройка уже идёт', queue: user.constructionQueue });

  const lvl = user.buildings[building].level;
  if (lvl >= MAX_BUILDING_LEVEL) return res.status(400).json({ error: 'max level' });

  // ── Замок-шлюз: здание не может обогнать уровень Замка более чем на фиксированный запас ──
  const castleCap = (user.castleLevel || 1) * 4;
  if (lvl >= castleCap) {
    const needLvl = requiredCastleLevelForBuilding(lvl);
    return res.status(400).json(castleGateError(needLvl));
  }

  const discount = getResearchEffect(user, 'construction');
  const cost   = Math.round(upgradeCost(building, lvl) * (1 - discount));
  const resKey = BUILDINGS_META[building].resource;
  const have = getResourceAmount(user, resKey);
  if (have < cost) return res.status(400).json({ error: notEnoughRes(resKey, cost, have), missingResource: resKey });

  user.resources[resKey] -= cost;
  const duration = Math.round(buildingUpgradeDuration(lvl) * (1 - discount));
  user.constructionQueue = { type:'building', key:building, targetLevel: lvl+1, finishAt: Date.now() + duration*1000 };
  res.json({ user: publicState(user) });
});

app.post('/api/building/claim', (req, res) => {
  const { userId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const claimed = autoClaimConstruction(user);
  if (!claimed) return res.status(400).json({ error: 'not ready' });
  res.json({ claimed, user: publicState(user) });
});

app.post('/api/building/speedup', (req, res) => {
  const { userId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  autoClaimConstruction(user);
  const q = user.constructionQueue;
  if (!q) return res.status(400).json({ error: 'nothing to speed up' });

  const secondsLeft = Math.max(0, Math.round((q.finishAt - Date.now())/1000));
  const cost = speedupCost(secondsLeft);
  if (getResourceAmount(user, 'crystals') < cost) return res.status(400).json({ error: notEnoughRes('crystals', cost, getResourceAmount(user, 'crystals')) });

  user.resources.crystals -= cost;
  q.finishAt = Date.now();
  const claimed = autoClaimConstruction(user);
  res.json({ cost, claimed, user: publicState(user) });
});

const SUMMON_PITY_MAX = 30;
const SUMMON_COST = { single: { cards: 1, crystals: 100 }, multi: { cards: 10, crystals: 900 } };

app.post('/api/summon', (req, res) => {
  const { userId, count } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  applyPassiveIncome(user);

  const n = count === 10 ? 10 : 1;
  const costs = n === 10 ? SUMMON_COST.multi : SUMMON_COST.single;
  const cards = user.resources.summonCards || 0;
  let paidWith = null;

  if (cards >= costs.cards) {
    user.resources.summonCards -= costs.cards;
    paidWith = 'card';
  } else if (user.resources.crystals >= costs.crystals) {
    user.resources.crystals -= costs.crystals;
    paidWith = 'crystals';
  } else if (cards > 0) {
    return res.status(400).json({ error: `Нужно ${costs.cards} карт призыва или ${costs.crystals} алмазов` });
  } else {
    return res.status(400).json({ error: `Нужно ${costs.crystals} алмазов` });
  }

  const pulls = [];
  for (let i = 0; i < n; i += 1) {
    user.summonPity = (user.summonPity || 0) + 1;
    const forceLegendary = user.summonPity >= SUMMON_PITY_MAX;
    const template = rollHero(false, forceLegendary ? 5 : null);
    if (template.tier === 5) user.summonPity = 0;
    pulls.push(addHeroToUser(user, template));
  }

  questProgress(user, 'summons', n);
  saveDataToDisk();
  res.json({ user: publicState(user), pulls, paidWith, summonPity: user.summonPity || 0 });
});

app.get('/api/equipment/catalog', (_req, res) => {
  res.json({ recipes: CRAFT_RECIPES.map(enrichRecipe) });
});

app.post('/api/equipment/craft', (req, res) => {
  const { userId, recipeId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  applyPassiveIncome(user);
  normalizeEquipment(user);

  const recipe = RECIPE_BY_ID[recipeId];
  if (!recipe) return res.status(400).json({ error: 'unknown recipe' });

  const maxHeroLevel = user.heroes.reduce((m, h) => Math.max(m, h.level || 1), 0);
  if (maxHeroLevel < recipe.reqLevel) return res.status(400).json({ error: `Нужен герой ${recipe.reqLevel} уровня` });

  const discount = kuznitsaDiscount(user);
  const cost = applyCraftCost(recipe.cost, discount);
  if (!canPayCost(user, cost)) return res.status(400).json({ error: insufficientCostError(user, cost) });

  payCost(user, cost);
  if (!user.equipmentInventory.includes(recipeId)) {
    const add = backpackAddItem(user, 'equip', recipeId, 1);
    if (!add.ok) return res.status(400).json({ error: 'Рюкзак полон — освободите место' });
    user.equipmentInventory.push(recipeId);
  }
  questProgress(user, 'crafts');
  saveDataToDisk();
  res.json({ user: publicState(user), item: enrichRecipe(recipe), costPaid: cost });
});

app.post('/api/equipment/equip', (req, res) => {
  const { userId, recipeId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  normalizeEquipment(user);

  const recipe = RECIPE_BY_ID[recipeId];
  if (!recipe) return res.status(400).json({ error: 'unknown recipe' });
  if (!user.equipmentInventory.includes(recipeId)) return res.status(400).json({ error: 'item not owned' });

  user.equipped[recipe.slot] = recipeId;
  saveDataToDisk();
  res.json({ user: publicState(user) });
});

app.post('/api/equipment/unequip', (req, res) => {
  const { userId, slot } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  normalizeEquipment(user);

  if (!user.equipped[slot]) return res.status(400).json({ error: 'slot empty' });
  delete user.equipped[slot];
  saveDataToDisk();
  res.json({ user: publicState(user) });
});

app.post('/api/hero/levelup', (req, res) => {
  const { userId, heroUid } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  applyPassiveIncome(user);

  const hero = user.heroes.find(h => h.uid === heroUid);
  if (!hero) return res.status(404).json({ error: 'hero not found' });
  if (hero.level >= 50) return res.status(400).json({ error: 'max level' });

  const trainingDiscount = getResearchEffect(user, 'training');
  const cost = Math.round(heroLevelUpCost(hero.level) * (1 - trainingDiscount));
  if (getResourceAmount(user, 'gold') < cost) return res.status(400).json({ error: notEnoughRes('gold', cost, getResourceAmount(user, 'gold')) });

  user.resources.gold -= cost;
  hero.level += 1;
  questProgress(user, 'heroLevelUps');
  saveDataToDisk();
  res.json({ user: publicState(user) });
});

app.post('/api/hero/skill/upgrade', (req, res) => {
  const { userId, heroUid, slot } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  applyPassiveIncome(user);

  const hero  = user.heroes.find(h => h.uid === heroUid);
  if (!hero)  return res.status(404).json({ error: 'hero not found' });
  const skill = hero.skills.find(s => s.slot === slot);
  if (!skill) return res.status(400).json({ error: 'no such skill' });
  if (hero.level < skill.unlockLevel) return res.status(400).json({ error: 'skill locked' });

  const labLevel = user.buildings.laboratoriya?.level || 1;
  const labDiscount = Math.min(0.6, labLevel * 0.04); // -4% за уровень, максимум -60%
  const cost = Math.round(skillUpgradeCost(skill.level) * (1 - labDiscount));
  if (getResourceAmount(user, 'crystals') < cost) return res.status(400).json({ error: notEnoughRes('crystals', cost, getResourceAmount(user, 'crystals')) });

  user.resources.crystals -= cost;
  skill.level += 1;
  res.json({ user: publicState(user), costPaid: cost, labDiscountPct: Math.round(labDiscount*100) });
});

// ── Снаряжение лорда ──
function normalizeEquipment(user) {
  if (!user.equipped) user.equipped = {};
  if (!Array.isArray(user.equipmentInventory)) user.equipmentInventory = [];
}

function getEquippedItems(user) {
  normalizeEquipment(user);
  const out = {};
  Object.entries(user.equipped).forEach(([slot, id]) => {
    if (!id) return;
    const recipe = RECIPE_BY_ID[id];
    if (recipe) out[slot] = enrichRecipe(recipe);
  });
  return out;
}

function applyEquipmentToTeam(team, user) {
  const equipped = getEquippedItems(user);
  const statBonus = calcEquipStatBonus(equipped);
  const equipSpecials = aggregateEquipSpecials(equipped);
  return team.map(f => ({
    ...f,
    stats: {
      str: f.stats.str + statBonus.str,
      int: f.stats.int + statBonus.int,
      sta: f.stats.sta + statBonus.sta,
      agi: f.stats.agi + statBonus.agi,
      acc: f.stats.acc + statBonus.acc,
    },
    maxHp: f.maxHp + Math.round(statBonus.sta * 35),
    equipSpecials,
  }));
}

function kuznitsaDiscount(user) {
  const lvl = user.buildings?.kuznitsa?.level || 1;
  return Math.min(0.6, (lvl - 1) * 0.04);
}

function applyCraftCost(cost, discount) {
  const out = {};
  Object.entries(cost).forEach(([k, v]) => {
    out[k] = Math.round(v * (1 - discount));
  });
  return out;
}

// ── Боевая симуляция ────────────────────────────────────────
function simulateBattle(teamA, teamB, focusTargetName = null) {
  // Готовим бойцов: текущее HP, роль (по статам), кулдауны навыков, ярость
  const prep = (list, side) => list.map(h => ({
    ...h,
    curHp: h.maxHp,
    side,
    role: h.role || inferRole(h.stats),
    skills: h.skills || [],
    level: h.level || 1,
    cds: { 1:0, 2:0, 3:0, 4:0 },
    rage: 0,
    statuses: [],
  }));
  const a = prep(teamA, 'A');
  const b = prep(teamB, 'B');
  const log = [];
  let round = 1;

  const aliveA = () => a.filter(f => f.curHp > 0);
  const aliveB = () => b.filter(f => f.curHp > 0);
  const baseDamage = (f) => f.stats.str * 1.8 + f.stats.int * 0.6;

  function pushHit(attacker, target, dmgRaw, isCrit, kind, skillName, actionType) {
    const fx = resolveSkillFx(skillName, kind, actionType);
    if (checkDodge(attacker, target)) {
      log.push({
        round, attacker: attacker.name, target: target.name, damage: 0, targetHpLeft: target.curHp,
        kind: 'dodge', skillName: skillName || null, actionType: actionType || kind,
        attackerRage: attacker.rage, targetRage: target.rage,
        fxType: fx.groundFx, statusApply: fx.statusApply, statusDuration: fx.statusDuration,
      });
      return;
    }
    const roleMult = roleCounterMultiplier(attacker.role, target.role);
    const elemMult = elementCounterMultiplier(attacker.element, target.element);
    const counterMult = roleMult * elemMult;
    let dmg = Math.max(1, Math.round(dmgRaw * counterMult));
    const absorb = target.equipSpecials?.damageAbsorb || 0;
    if (absorb > 0) dmg = Math.max(1, Math.round(dmg * (1 - Math.min(0.55, absorb))));
    target.curHp = Math.max(0, target.curHp - dmg);

    // Ярость: атакующий копит за собственное действие, цель — за полученный урон
    attacker.rage = Math.min(RAGE_MAX, (attacker.rage || 0) + RAGE_PER_ACTION);
    target.rage   = Math.min(RAGE_MAX, (target.rage || 0) + (isCrit ? RAGE_PER_CRIT_TAKEN : RAGE_PER_HIT_TAKEN));

    log.push({
      round, attacker: attacker.name, target: target.name,
      damage: dmg, targetHpLeft: target.curHp,
      kind: isCrit ? 'crit' : kind, skillName: skillName || null,
      actionType: actionType || kind,
      isCounter: counterMult > 1,
      attackerRage: attacker.rage, targetRage: target.rage,
      fxType: fx.groundFx, statusApply: fx.statusApply, statusDuration: fx.statusDuration,
    });
    if (fx.statusApply && fx.statusDuration > 0) {
      applyStatusToTarget(target, fx.statusApply, fx.statusDuration, round);
    }
  }

  function actTurn(fighter, enemies, allies) {
    if (fighter.curHp <= 0) return;
    tickCooldowns(fighter);

    if (hasActiveStatus(fighter, CC_SKIP_TURN, round)) {
      const cc = (fighter.statuses || []).find(s => CC_SKIP_TURN.has(s.type) && s.expiresRound > round);
      log.push({
        round, attacker: fighter.name, target: fighter.name,
        damage: 0, targetHpLeft: fighter.curHp, kind: 'skip',
        skillName: null, actionType: 'skip',
        statusApply: cc?.type || 'stun', statusDuration: cc ? cc.expiresRound - round : 1,
        attackerRage: fighter.rage, targetRage: fighter.rage,
      });
      return;
    }

    const liveEnemies = enemies.filter(e => e.curHp > 0);
    if (!liveEnemies.length) return;

    const focus = fighter.side === 'A' ? focusTargetName : null;
    const skillsBlocked = hasActiveStatus(fighter, CC_BLOCK_SKILLS, round);
    const action = chooseAction(fighter, { skillsBlocked });
    const base = baseDamage(fighter);

    if (action.type === 'aoe') {
      // навык 2 — урон по всем живым врагам
      liveEnemies.forEach(tgt => {
        const { damage, isCrit } = resolveHit(fighter, base * 0.65);
        pushHit(fighter, tgt, damage, isCrit, 'aoe', action.skill.name, 'aoe');
      });
      return;
    }

    if (action.type === 'support') {
      // навык 3 — лечим союзника с наименьшим % HP (или себя)
      const liveAllies = allies.filter(f => f.curHp > 0);
      const target = liveAllies.reduce((min, f) =>
        (f.curHp / f.maxHp) < (min.curHp / min.maxHp) ? f : min, fighter);
      const heal = Math.round(target.maxHp * 0.18);
      target.curHp = Math.min(target.maxHp, target.curHp + heal);
      fighter.rage = Math.min(RAGE_MAX, (fighter.rage || 0) + RAGE_PER_ACTION);
      const fx = resolveSkillFx(action.skill.name, 'heal', 'support');
      log.push({
        round, attacker: fighter.name, target: target.name,
        damage: -heal, targetHpLeft: target.curHp, kind: 'heal', skillName: action.skill.name,
        actionType: 'support',
        attackerRage: fighter.rage, targetRage: target.rage,
        fxType: fx.groundFx, statusApply: fx.statusApply, statusDuration: fx.statusDuration,
      });
      return;
    }

    if (action.type === 'ultimate') {
      // навык 4 — мощный удар по приоритетной цели (уважает фокус-цель игрока)
      const tgt = pickTarget(fighter, liveEnemies, focus);
      const { damage, isCrit } = resolveHit(fighter, base * 2.2);
      pushHit(fighter, tgt, damage, isCrit, 'ultimate', action.skill.name, 'ultimate');
      return;
    }

    if (action.type === 'power') {
      // навык 1 — усиленная одиночная атака
      const tgt = pickTarget(fighter, liveEnemies, focus);
      const { damage, isCrit } = resolveHit(fighter, base * 1.4);
      pushHit(fighter, tgt, damage, isCrit, 'power', action.skill.name, 'power');
      return;
    }

    // обычная автоатака
    const tgt = pickTarget(fighter, liveEnemies, focus);
    const { damage, isCrit } = resolveHit(fighter, base);
    pushHit(fighter, tgt, damage, isCrit, 'attack', null, 'attack');

    // Скорость атаки — шанс дополнительного удара
    const atkSpd = fighter.equipSpecials?.attackSpeed || 0;
    if (atkSpd > 0 && Math.random() < atkSpd && tgt.curHp > 0) {
      const live2 = enemies.filter(e => e.curHp > 0);
      if (live2.length) {
        const tgt2 = pickTarget(fighter, live2, focus);
        const extra = resolveHit(fighter, base * 0.75);
        pushHit(fighter, tgt2, extra.damage, extra.isCrit, 'attack', 'Доп. удар', 'attack');
      }
    }
  }

  while (aliveA().length > 0 && aliveB().length > 0 && round <= 20) {
    expireStatuses([...a, ...b], round);
    // Инициатива: все живые бойцы обеих сторон бьют по одному в этом раунде,
    // порядок — по Ловкости (с небольшим случайным разбросом, чтобы не было 100% предсказуемо)
    const order = [...aliveA(), ...aliveB()]
      .map(f => ({ f, roll: f.stats.agi * (0.85 + Math.random() * 0.3) }))
      .sort((x, y) => y.roll - x.roll)
      .map(x => x.f);

    for (const fighter of order) {
      if (fighter.curHp <= 0) continue;
      if (aliveA().length === 0 || aliveB().length === 0) break;
      if (fighter.side === 'A') actTurn(fighter, b, a);
      else actTurn(fighter, a, b);
    }
    round++;
  }

  const winner = aliveA().length > aliveB().length ? 'A'
               : aliveB().length > aliveA().length ? 'B' : 'draw';
  const powerOf = (f) => f.stats.str + f.stats.int + f.stats.sta + f.stats.agi + f.stats.acc;
  return {
    winner, log,
    teamAResult: a.map(h => ({ name:h.name, templateId:h.templateId, hpLeft:h.curHp, maxHp:h.maxHp, role:h.role })),
    teamBResult: b.map(h => ({ name:h.name, templateId:h.templateId, hpLeft:h.curHp, maxHp:h.maxHp, role:h.role })),
    powerA: a.reduce((s,h) => s + powerOf(h), 0),
    powerB: b.reduce((s,h) => s + powerOf(h), 0),
  };
}

function applyBattleDmg(user, heroUids) {
  const dmgPer = Math.round(5000 / Math.max(1, heroUids.length));
  heroUids.forEach(uid => {
    const h = user.heroes.find(h => h.uid === uid);
    if (!h) return;
    h.hp = Math.max(1, (h.hp || 1000) - dmgPer);
    h.healAt = Date.now() + 5*60*1000;
  });
}

// Казарма даёт +ATK в любом бою, Арена даёт дополнительный бонус только в PvP,
// Институт добавляет Защиту (HP), Точность (крит) и Уклонение (AGI)
function applyBuildingCombatBonus(team, buildings, isPvp, researchBonus = 0, vipBonus = 0, extra = {}) {
  const kazarmaBonus = 1 + ((buildings.kazarma?.level || 1) * 0.03);
  const arenaBonus   = isPvp ? 1 + ((buildings.arena?.level || 1) * 0.04) : 1;
  const mult = kazarmaBonus * arenaBonus * (1 + researchBonus + vipBonus);
  const defMult = 1 + (extra.defense || 0);
  const accMult = 1 + (extra.precision || 0);
  const agiMult = 1 + (extra.evasion || 0);
  return team.map(f => ({
    ...f,
    stats: {
      ...f.stats,
      str: Math.round(f.stats.str * mult),
      int: Math.round(f.stats.int * mult),
      acc: Math.round(f.stats.acc * accMult),
      agi: Math.round(f.stats.agi * agiMult),
    },
    maxHp: f.maxHp ? Math.round(f.maxHp * defMult) : f.maxHp,
  }));
}

// ── Синергия отряда: 2+ героя одной стихии ИЛИ одной роли в команде дают бонус +8% (за каждый тип, суммируется) ──
function applySquadSynergy(team) {
  if (!team || team.length < 2) return team;
  const elemCounts = {};
  const roleCounts = {};
  team.forEach(h => {
    const el = h.element || 'neutral';
    if (el !== 'neutral') elemCounts[el] = (elemCounts[el] || 0) + 1;
    const role = h.role || inferRole(h.stats);
    roleCounts[role] = (roleCounts[role] || 0) + 1;
  });
  const hasElemSynergy = Object.values(elemCounts).some(c => c >= 2);
  const hasRoleSynergy = Object.values(roleCounts).some(c => c >= 2);
  if (!hasElemSynergy && !hasRoleSynergy) return team;

  const mult = 1 + (hasElemSynergy ? 0.08 : 0) + (hasRoleSynergy ? 0.08 : 0);
  return team.map(f => ({
    ...f,
    stats: { ...f.stats, str: Math.round(f.stats.str * mult), int: Math.round(f.stats.int * mult) },
    synergyBonus: Math.round((mult - 1) * 100), // отдаём фронту для честного отображения
  }));
}

app.post('/api/battle/pve-preview', (req, res) => {
  const { userId, worldIdx, stageIdx, floor, waveNum } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const lock = ac.assertActionAllowed(user, 'battles');
  if (!lock.ok) return res.status(403).json(lock);

  const resolvedFloor = floor ?? ((user.pveTier || 0) + 1);
  const ctx = {
    worldIdx, stageIdx, floor: resolvedFloor, waveNum,
    isBoss: stageIdx === 9 || (resolvedFloor % 10 === 0),
  };
  const difficulty = pveDifficulty(user, ctx);
  const avgLevel = user.heroes?.length
    ? user.heroes.reduce((s, h) => s + (h.level || 1), 0) / user.heroes.length
    : 5;
  const enemies = buildPveEnemies(user, { ...ctx, difficulty }, avgLevel);
  const isNewFloorPreview = resolvedFloor === (user.pveTier || 0) + 1;
  const chestPreviewId = isNewFloorPreview ? chestDropForFloor(resolvedFloor, ctx.isBoss, true) : null;

  const session = ac.createPveBattleSession(user, {
    type: worldIdx != null ? 'map' : 'pve',
    floor: resolvedFloor,
    worldIdx,
    stageIdx,
    waveNum,
    isBoss: ctx.isBoss,
    difficulty,
  });
  saveDataToDisk();

  res.json({
    battleId: session.battleId,
    battleExpiresAt: session.expiresAt,
    difficulty,
    floor: resolvedFloor,
    pveTier: user.pveTier || 0,
    maxUnlocked: (user.pveTier || 0) + 1,
    isBoss: ctx.isBoss,
    enemies: enemyPreviewFromTeam(enemies),
    backgroundTheme: battleBackgroundTheme({ ...ctx, difficulty }),
    floorReward: chestPreviewId ? { id: chestPreviewId, name: CHEST_TYPES[chestPreviewId].name } : null,
  });
});

// ============================================================
//  СУНДУКИ — дроп из боёв, открытие через вкладку «Сундук»
// ============================================================
const CHEST_TYPES = {
  wood: { id: 'wood', name: 'Деревянный сундук' },
  iron: { id: 'iron', name: 'Железный сундук' },
  gold: { id: 'gold', name: 'Золотой сундук' },
};

// Какой сундук падает за победу на этаже
function chestDropForFloor(floor, isBoss, isNewFloor) {
  if (isNewFloor) {
    if (isBoss) return 'gold';
    if (floor % 5 === 0) return 'iron';
    return 'wood';
  }
  // повторное прохождение — шанс на деревянный
  return Math.random() < 0.3 ? 'wood' : null;
}

// Содержимое масштабируется от прогресса игрока, чтобы сундуки не устаревали
function rollChestRewards(user, chestId) {
  const tier = Math.max(1, user.pveTier || 1);
  const rand = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
  const rewards = { gold: 0, wood: 0, stone: 0, crystals: 0, heroDust: 0, summonCards: 0 };

  if (chestId === 'wood') {
    rewards.gold = rand(300, 600) + tier * 60;
    rewards.wood = rand(100, 200) + tier * 25;
    rewards.stone = rand(80, 160) + tier * 20;
    rewards.heroDust = rand(4, 10);
    if (Math.random() < 0.25) rewards.crystals = rand(8, 20);
  } else if (chestId === 'iron') {
    rewards.gold = rand(900, 1600) + tier * 150;
    rewards.wood = rand(300, 500) + tier * 60;
    rewards.stone = rand(250, 400) + tier * 50;
    rewards.crystals = rand(25, 60);
    rewards.heroDust = rand(12, 25);
    if (Math.random() < 0.3) rewards.summonCards = 1;
  } else if (chestId === 'gold') {
    rewards.gold = rand(2500, 4500) + tier * 350;
    rewards.wood = rand(700, 1200) + tier * 120;
    rewards.stone = rand(600, 1000) + tier * 100;
    rewards.crystals = rand(80, 160);
    rewards.heroDust = rand(30, 55);
    rewards.summonCards = rand(1, 2);
  }
  return rewards;
}

function applyChestRewards(user, rewards) {
  normalizeUserResources(user);
  user.resources.gold += rewards.gold;
  user.resources.wood += rewards.wood;
  user.resources.stone += rewards.stone;
  user.resources.crystals += rewards.crystals;
  user.resources.summonCards = (user.resources.summonCards || 0) + rewards.summonCards;
  user.heroDust = (user.heroDust || 0) + rewards.heroDust;
}

app.post('/api/chest/open', (req, res) => {
  const { userId, chestId, count } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  if (!CHEST_TYPES[chestId]) return res.status(400).json({ error: 'Неизвестный тип сундука' });

  const lock = ac.assertActionAllowed(user, 'rewards');
  if (!lock.ok) return res.status(403).json(lock);

  applyPassiveIncome(user);

  const have = backpackCount(user, 'chest', chestId);
  const toOpen = Math.max(1, Math.min(count || 1, have, 10));
  if (have < 1) return res.status(400).json({ error: 'Нет такого сундука в рюкзаке' });

  const requestId = req.securityContext?.requestId;
  const openClaimId = `chest_open_${requestId}`;
  const dup = ac.assertNotClaimed(user, 'chest_open', openClaimId);
  if (!dup.ok) return res.status(400).json(dup);

  const total = { gold: 0, wood: 0, stone: 0, crystals: 0, heroDust: 0, summonCards: 0 };
  const opened = [];
  for (let i = 0; i < toOpen; i++) {
    const r = rollChestRewards(user, chestId);
    opened.push(r);
    for (const k of Object.keys(total)) total[k] += r[k];
  }
  backpackRemoveItem(user, 'chest', chestId, toOpen);
  ac.applyResourceChange(user, {
    gold: total.gold,
    wood: total.wood,
    stone: total.stone,
    crystals: total.crystals,
    summonCards: total.summonCards,
    heroDust: total.heroDust,
  }, {
    actionType: 'chest_open',
    requestId,
    meta: { chestId, count: toOpen, openClaimId },
  });
  ac.recordClaim(user, 'chest_open', openClaimId, { requestId, chestId, count: toOpen });
  questProgress(user, 'chestsOpened', toOpen);
  ac.runAntiAbuseChecks(user, 'reward', req, { chestId, count: toOpen });
  saveDataToDisk();

  res.json({ chestId, chestName: CHEST_TYPES[chestId].name, opened: toOpen, rewards: total, perChest: opened, user: publicState(user) });
});

app.post('/api/battle/pve', (req, res) => {
  const { userId, heroUids, focusTargetName, worldIdx, stageIdx, floor, battleId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const lock = ac.assertActionAllowed(user, 'battles');
  if (!lock.ok) return res.status(403).json(lock);
  if (!battleId) return res.status(400).json({ error: 'battleId required — обновите превью этажа', code: 'BATTLE_ID_REQUIRED' });
  if (!Array.isArray(heroUids) || heroUids.length === 0) {
    return res.status(400).json({ error: 'no heroes selected' });
  }

  const sessionResult = ac.consumePveBattleSession(user, battleId);
  if (!sessionResult.ok) return res.status(400).json(sessionResult);

  applyPassiveIncome(user);
  ac.runAntiAbuseChecks(user, 'battle', req, { route: 'pve', battleId });

  let team = user.heroes
    .filter(h => heroUids.includes(h.uid))
    .map(h => ({ ...h, stats:statsAtLevel(h), maxHp:heroMaxHp(h, user.buildings.kazarma.level) }));
  if (!team.length) return res.status(400).json({ error: 'no heroes selected' });
  team = applyBuildingCombatBonus(team, user.buildings, false, getResearchEffect(user, 'combat_power'), getVipTier(user).bonusCombat, { defense: getResearchEffect(user,'defense'), precision: getResearchEffect(user,'precision') + getAmuletEffect(user,'seal_piercing'), evasion: getResearchEffect(user,'evasion') });
  team = applyEquipmentToTeam(team, user);
  team = applySquadSynergy(team);

  const isMap = worldIdx != null && stageIdx != null;
  const currentTier = user.pveTier || 0;
  const resolvedFloor = isMap ? null : (floor ?? currentTier + 1);
  if (!isMap) {
    if (resolvedFloor < 1) return res.status(400).json({ error: 'invalid floor' });
    if (resolvedFloor > currentTier + 1) return res.status(400).json({ error: 'floor locked' });
    if (sessionResult.session.floor != null && sessionResult.session.floor !== resolvedFloor) {
      return res.status(400).json({ error: 'Этаж не совпадает с сессией боя', code: 'BATTLE_FLOOR_MISMATCH' });
    }
  }

  const ctx = isMap
    ? { worldIdx, stageIdx, isBoss: stageIdx === 9 }
    : { floor: resolvedFloor, isBoss: resolvedFloor % 10 === 0 };
  const difficulty = pveDifficulty(user, ctx);
  const avg = team.reduce((s,h) => s+h.level, 0) / team.length;
  const enemies = buildPveEnemies(user, { ...ctx, difficulty }, avg);

  const result  = simulateBattle(team, enemies, focusTargetName || null);
  applyBattleDmg(user, heroUids);
  questProgress(user, 'battles');
  let isNewFloor = false;
  const requestId = req.securityContext?.requestId;
  if (result.winner === 'A') {
    user.wins = (user.wins||0) + 1;
    user.heroDust = (user.heroDust||0) + 2;
    addLordXpServer(user, LORD_XP_PER_BATTLE);
    if (isMap && worldIdx != null && stageIdx != null) {
      updateMapProgressOnWin(user, worldIdx, stageIdx);
      if (stageIdx === 9) {
        recordTokenEvent(user, 'shard_boss', battleId, { worldIdx, stageIdx });
      }
    }
    if (!isMap) {
      isNewFloor = resolvedFloor === currentTier + 1;
      if (isNewFloor) user.pveTier = resolvedFloor;
      questProgress(user, 'pveWins');
      if (ctx.isBoss && isNewFloor) {
        recordTokenEvent(user, 'pve_boss_win', battleId, { floor: resolvedFloor });
      }
    }
  } else user.losses = (user.losses||0) + 1;

  const reward = isMap
    ? { gold: 80 + worldIdx * 80 + stageIdx * 40, wood: 20 + stageIdx * 5, crystals: result.winner === 'A' ? (stageIdx === 9 ? 30 : 5 + worldIdx * 3 + stageIdx * 2) : 2 }
    : {
      gold: 70 + resolvedFloor * 10 + Math.round(avg * 4),
      wood: 25 + Math.floor(resolvedFloor * 2.5),
      crystals: result.winner === 'A' ? (isNewFloor ? (ctx.isBoss ? 12 : 4) : 2) : 1,
    };
  let chestDrop = null;
  if (result.winner === 'A') {
    ac.applyResourceChange(user, reward, {
      actionType: 'battle_pve_win',
      requestId,
      meta: { battleId, floor: resolvedFloor, isMap },
    });
    ac.recordClaim(user, 'battle', battleId, { requestId, won: true });

    if (!isMap) {
      const chestId = chestDropForFloor(resolvedFloor, ctx.isBoss, isNewFloor);
      if (chestId) {
        const add = backpackAddItem(user, 'chest', chestId, 1);
        if (add.ok) chestDrop = { id: chestId, name: CHEST_TYPES[chestId].name };
      }
    }
  } else {
    ac.recordClaim(user, 'battle', battleId, { requestId, won: false });
  }

  appendBattleLog(user, {
    battleId,
    type: isMap ? 'map' : 'pve',
    floor: resolvedFloor,
    won: result.winner === 'A',
    reward: result.winner === 'A' ? reward : null,
    requestId,
  });

  const battleMeta = {
    backgroundTheme: battleBackgroundTheme({ ...ctx, difficulty }),
    difficulty,
    floor: resolvedFloor,
    isBoss: ctx.isBoss,
    enemies: enemyPreviewFromTeam(enemies),
  };

  saveDataToDisk();
  res.json({ result, reward, battleMeta, isNewFloor, chestDrop, battleId, user: publicState(user) });
});

const PVE_AUTO_MAX_BATTLES = 25;

function prepareUserPveTeam(user, heroUids) {
  let team = user.heroes
    .filter((h) => heroUids.includes(h.uid))
    .map((h) => ({ ...h, stats: statsAtLevel(h), maxHp: heroMaxHp(h, user.buildings.kazarma.level) }));
  if (!team.length) return null;
  team = applyBuildingCombatBonus(team, user.buildings, false, getResearchEffect(user, 'combat_power'), getVipTier(user).bonusCombat,
    { defense: getResearchEffect(user, 'defense'), precision: getResearchEffect(user, 'precision') + getAmuletEffect(user, 'seal_piercing'), evasion: getResearchEffect(user, 'evasion') });
  team = applyEquipmentToTeam(team, user);
  return applySquadSynergy(team);
}

app.post('/api/battle/pve-auto', (req, res) => {
  const { userId, heroUids, focusTargetName, floor, battleId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const lock = ac.assertActionAllowed(user, 'battles');
  if (!lock.ok) return res.status(403).json(lock);
  if (!battleId) return res.status(400).json({ error: 'battleId required — обновите превью этажа', code: 'BATTLE_ID_REQUIRED' });
  if (!Array.isArray(heroUids) || heroUids.length === 0) {
    return res.status(400).json({ error: 'no heroes selected' });
  }

  const sessionResult = ac.consumePveBattleSession(user, battleId);
  if (!sessionResult.ok) return res.status(400).json(sessionResult);

  applyPassiveIncome(user);
  ac.runAntiAbuseChecks(user, 'battle', req, { route: 'pve-auto', battleId });

  const currentTier = user.pveTier || 0;
  const resolvedFloor = floor ?? currentTier + 1;
  if (resolvedFloor < 1) return res.status(400).json({ error: 'invalid floor' });
  if (resolvedFloor > currentTier + 1) return res.status(400).json({ error: 'floor locked' });
  if (sessionResult.session.floor != null && sessionResult.session.floor !== resolvedFloor) {
    return res.status(400).json({ error: 'Этаж не совпадает с сессией боя', code: 'BATTLE_FLOOR_MISMATCH' });
  }

  const baseTeam = prepareUserPveTeam(user, heroUids);
  if (!baseTeam) return res.status(400).json({ error: 'no heroes selected' });

  const ctx = { floor: resolvedFloor, isBoss: resolvedFloor % 10 === 0 };
  const difficulty = pveDifficulty(user, ctx);
  const avg = baseTeam.reduce((s, h) => s + h.level, 0) / baseTeam.length;
  const requestId = req.securityContext?.requestId;

  const battles = [];
  let battlesWon = 0;
  const totalReward = { gold: 0, wood: 0, crystals: 0 };
  const chestDrops = [];
  let lastResult = null;
  let lastBattleMeta = null;

  for (let battleNum = 1; battleNum <= PVE_AUTO_MAX_BATTLES; battleNum += 1) {
    const team = prepareUserPveTeam(user, heroUids);
    if (!team?.length) break;

    const enemies = buildPveEnemies(user, { ...ctx, difficulty }, avg);
    const result = simulateBattle(team, enemies, focusTargetName || null);
    applyBattleDmg(user, heroUids);

    battles.push({ battleNum, winner: result.winner, floor: resolvedFloor });
    lastResult = result;
    lastBattleMeta = {
      backgroundTheme: battleBackgroundTheme({ ...ctx, difficulty }),
      difficulty,
      floor: resolvedFloor,
      isBoss: ctx.isBoss,
      enemies: enemyPreviewFromTeam(enemies),
    };

    if (result.winner !== 'A') break;

    battlesWon = battleNum;
    user.wins = (user.wins || 0) + 1;
    user.heroDust = (user.heroDust || 0) + 2;

    const isNewFloor = resolvedFloor === (user.pveTier || 0) + 1;
    if (isNewFloor) {
      user.pveTier = resolvedFloor;
      questProgress(user, 'pveWins');
    }

    const reward = {
      gold: 70 + resolvedFloor * 10 + Math.round(avg * 4),
      wood: 25 + Math.floor(resolvedFloor * 2.5),
      crystals: isNewFloor ? (ctx.isBoss ? 12 : 4) : 2,
    };
    totalReward.gold += reward.gold;
    totalReward.wood += reward.wood;
    totalReward.crystals += reward.crystals;
    ac.applyResourceChange(user, reward, {
      actionType: 'battle_pve_auto_win',
      requestId,
      meta: { battleId, floor: resolvedFloor, battleNum },
    });

    const chestId = chestDropForFloor(resolvedFloor, ctx.isBoss, isNewFloor);
    if (chestId) {
      const add = backpackAddItem(user, 'chest', chestId, 1);
      if (add.ok) {
        const existing = chestDrops.find((c) => c.id === chestId);
        if (existing) existing.count += 1;
        else chestDrops.push({ id: chestId, name: CHEST_TYPES[chestId].name, count: 1 });
      }
    }
  }

  questProgress(user, 'battles');
  if (battlesWon === 0 && battles.length > 0) user.losses = (user.losses || 0) + 1;

  ac.recordClaim(user, 'battle', battleId, { requestId, auto: true, battlesWon });
  appendBattleLog(user, {
    battleId,
    type: 'pve-auto',
    floor: resolvedFloor,
    won: battlesWon > 0,
    battlesWon,
    reward: totalReward,
    requestId,
  });

  saveDataToDisk();
  res.json({
    battlesWon,
    floor: resolvedFloor,
    maxBattles: PVE_AUTO_MAX_BATTLES,
    battles,
    reward: totalReward,
    chestDrops,
    lastResult,
    lastBattleMeta,
    battleId,
    user: publicState(user),
  });
});

app.post('/api/battle/pvp', (req, res) => {
  const { userId, heroUids, focusTargetName, pvpSessionId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const lock = ac.assertActionAllowed(user, 'pvp');
  if (!lock.ok) return res.status(403).json(lock);
  if (!pvpSessionId) {
    return res.status(400).json({ error: 'pvpSessionId required — обновите превью арены', code: 'PVP_SESSION_REQUIRED' });
  }
  if (!Array.isArray(heroUids) || heroUids.length === 0) {
    return res.status(400).json({ error: 'no heroes selected' });
  }

  const sessionResult = ac.consumePvpSession(user, pvpSessionId);
  if (!sessionResult.ok) return res.status(400).json(sessionResult);

  applyPassiveIncome(user);

  if (getArenaEnergy(user) <= 0) {
    return res.status(400).json({ error: 'Закончилась энергия арены', msUntilNext: msUntilNextArenaEnergy(user) });
  }

  const opponentId = sessionResult.session.opponentId;
  const pvpCheck = ac.canStartPvp(user, opponentId);
  if (!pvpCheck.ok) return res.status(400).json(pvpCheck);

  user.arenaEnergy -= 1;
  ac.runAntiAbuseChecks(user, 'battle', req, { route: 'pvp', pvpSessionId, opponentId });

  let team = user.heroes
    .filter(h => heroUids.includes(h.uid))
    .map(h => ({ ...h, stats:statsAtLevel(h), maxHp:heroMaxHp(h, user.buildings.kazarma.level) }));
  if (!team.length) return res.status(400).json({ error: 'no heroes selected' });
  team = applyBuildingCombatBonus(team, user.buildings, true, getResearchEffect(user, 'combat_power'), getVipTier(user).bonusCombat, { defense: getResearchEffect(user,'defense'), precision: getResearchEffect(user,'precision') + getAmuletEffect(user,'seal_piercing'), evasion: getResearchEffect(user,'evasion') });
  team = applyEquipmentToTeam(team, user);
  team = applySquadSynergy(team);

  let enemyTeam;
  const opponentName = sessionResult.session.opponentName;
  const oppUser = opponentId ? users[opponentId] : null;
  if (oppUser) {
    enemyTeam = oppUser.heroes.slice(0, 3).map(h => ({
      ...h, stats: statsAtLevel(h), maxHp: heroMaxHp(h, oppUser.buildings.kazarma.level),
    }));
    enemyTeam = applyBuildingCombatBonus(enemyTeam, oppUser.buildings, true, getResearchEffect(oppUser, 'combat_power'), getVipTier(oppUser).bonusCombat, { defense: getResearchEffect(oppUser,'defense'), precision: getResearchEffect(oppUser,'precision'), evasion: getResearchEffect(oppUser,'evasion') });
    enemyTeam = applyEquipmentToTeam(enemyTeam, oppUser);
  } else {
    enemyTeam = team.map((h, i) => ({
      name: sessionResult.session.opponentName || `Соперник ${i + 1}`,
      stats: { str: h.stats.str * 0.9, int: h.stats.int * 0.9, sta: h.stats.sta, agi: h.stats.agi * 0.9, acc: h.stats.acc * 0.9 },
      maxHp: h.maxHp, role: 'melee',
    }));
  }

  const result = simulateBattle(team, enemyTeam, focusTargetName || null);
  applyBattleDmg(user, heroUids);
  questProgress(user, 'battles');
  const requestId = req.securityContext?.requestId;
  const won = result.winner === 'A';
  if (won) {
    user.wins = (user.wins||0) + 1;
    user.heroDust = (user.heroDust||0) + 2;
    addLordXpServer(user, LORD_XP_PER_BATTLE);
    recordTokenEvent(user, 'pvp_win', pvpBattleId);
  } else user.losses = (user.losses||0) + 1;

  const reward = won ? {gold:150,crystals:20} : {gold:40,crystals:5};
  ac.applyResourceChange(user, reward, {
    actionType: won ? 'battle_pvp_win' : 'battle_pvp_loss',
    requestId,
    meta: { pvpSessionId, opponentId, opponentName },
  });

  const pvpBattleId = `pvp_${pvpSessionId}`;
  ac.recordPvpBattle(user, {
    battleId: pvpBattleId,
    opponentId,
    opponentName,
    won,
    reward,
    requestId,
  });

  const userRatingAtStart = sessionResult.session.userRating ?? user.arenaRating ?? 1000;
  const oppRatingAtStart = sessionResult.session.opponentRating ?? userRatingAtStart;
  const pvpOutcome = applyPvpSeasonOutcome(user, {
    won,
    opponentId,
    opponentRating: oppRatingAtStart,
    userRating: userRatingAtStart,
  });

  if (oppUser) {
    applyPvpSeasonOutcome(oppUser, {
      won: !won,
      opponentId: userId,
      opponentRating: userRatingAtStart,
      userRating: oppRatingAtStart,
    });
  }

  const battleMeta = {
    backgroundTheme: battleBackgroundTheme({ isPvp: true, difficulty: user.wins || 0 }),
    enemies: enemyPreviewFromTeam(enemyTeam),
    isPvp: true,
  };

  saveDataToDisk();
  res.json({ result, reward, opponentName, battleMeta, pvpSessionId, pvpOutcome, user: publicState(user) });
});

// ============================================================
//  ГИЛЬДИИ  +  ПОДЗЕМЕЛЬЕ (совместный рейд-босс)
// ============================================================
const guilds = {};        // guildId -> guild object
guildsRef = guilds;        // связываем с автосохранением, объявленным выше
const GUILD_MAX_MEMBERS = 20;
const GUILD_EMBLEMS = ['🛡️','⚔️','🐉','🦅','🔥','⚡','💀','👑','🌙','🗡️'];

const RAID_BOSSES = [
  { name: 'Страж Подземелья',  icon: '👹' },
  { name: 'Пожиратель Душ',    icon: '💀' },
  { name: 'Древний Голем',     icon: '🗿' },
  { name: 'Владыка Тьмы',      icon: '😈' },
  { name: 'Костяной Дракон',   icon: '🐲' },
];

function newRaidBoss(level) {
  const tpl = RAID_BOSSES[(level - 1) % RAID_BOSSES.length];
  const maxHp = Math.round(80000 * Math.pow(1.35, level - 1));
  return {
    level,
    name: tpl.name,
    icon: tpl.icon,
    maxHp,
    hp: maxHp,
    damageLog: {},   // userId -> total damage dealt this cycle
    defeatedCount: 0,
  };
}

function createGuild(name, icon, ownerId) {
  const id = 'g_' + Math.random().toString(36).slice(2, 9);
  guilds[id] = {
    id,
    name: (name || 'Безымянная Гильдия').slice(0, 24),
    icon: icon || GUILD_EMBLEMS[Math.floor(Math.random() * GUILD_EMBLEMS.length)],
    ownerId,
    members: [ownerId],
    createdAt: Date.now(),
    boss: newRaidBoss(1),
  };
  return guilds[id];
}

function publicGuild(guild) {
  const memberInfos = guild.members
    .map(uid => users[uid])
    .filter(Boolean)
    .map(u => ({
      id: u.id,
      firstName: u.firstName,
      power: heroPower(u),
      isOwner: u.id === guild.ownerId,
      damageDealt: guild.boss.damageLog[u.id] || 0,
    }))
    .sort((a, b) => b.power - a.power);

  const totalPower = memberInfos.reduce((s, m) => s + m.power, 0);
  const leaderboard = [...memberInfos].sort((a, b) => b.damageDealt - a.damageDealt);

  return {
    id: guild.id,
    name: guild.name,
    icon: guild.icon,
    ownerId: guild.ownerId,
    memberCount: guild.members.length,
    maxMembers: GUILD_MAX_MEMBERS,
    totalPower,
    members: memberInfos,
    leaderboard,
    boss: {
      level: guild.boss.level,
      name: guild.boss.name,
      icon: guild.boss.icon,
      hp: Math.max(0, Math.round(guild.boss.hp)),
      maxHp: guild.boss.maxHp,
      defeatedCount: guild.boss.defeatedCount,
    },
  };
}

// Список гильдий для просмотра/вступления
app.get('/api/guild/list', (req, res) => {
  const list = Object.values(guilds).map(g => ({
    id: g.id,
    name: g.name,
    icon: g.icon,
    memberCount: g.members.length,
    maxMembers: GUILD_MAX_MEMBERS,
    bossLevel: g.boss.level,
  })).sort((a, b) => b.memberCount - a.memberCount);
  res.json({ guilds: list });
});

// Инфо о своей гильдии
app.get('/api/guild/mine/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  if (!user.guildId || !guilds[user.guildId]) return res.json({ guild: null });
  res.json({ guild: publicGuild(guilds[user.guildId]) });
});

// Создать гильдию
app.post('/api/guild/create', (req, res) => {
  const { userId, name, icon } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  if (user.guildId) return res.status(400).json({ error: 'already in guild' });
  if (!name || !name.trim()) return res.status(400).json({ error: 'name required' });

  const guild = createGuild(name.trim(), icon, userId);
  user.guildId = guild.id;
  res.json({ guild: publicGuild(guild) });
});

// Вступить в гильдию
app.post('/api/guild/join', (req, res) => {
  const { userId, guildId } = req.body;
  const user = users[userId];
  const guild = guilds[guildId];
  if (!user)  return res.status(404).json({ error: 'user not found' });
  if (!guild) return res.status(404).json({ error: 'guild not found' });
  if (user.guildId) return res.status(400).json({ error: 'already in guild' });
  if (guild.members.length >= GUILD_MAX_MEMBERS) return res.status(400).json({ error: 'guild full' });

  guild.members.push(userId);
  user.guildId = guild.id;
  res.json({ guild: publicGuild(guild) });
});

// Покинуть гильдию
app.post('/api/guild/leave', (req, res) => {
  const { userId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const guild = guilds[user.guildId];
  if (!guild) return res.status(400).json({ error: 'not in a guild' });

  guild.members = guild.members.filter(id => id !== userId);
  user.guildId = null;

  // передаём владение следующему участнику, если владелец ушёл
  if (guild.ownerId === userId && guild.members.length > 0) {
    guild.ownerId = guild.members[0];
  }
  // если гильдия опустела — удаляем
  if (guild.members.length === 0) {
    delete guilds[guild.id];
  }

  res.json({ ok: true });
});

// Атаковать гильд-босса подземелья
const GUILD_BOSS_COOLDOWN_MS = 5 * 60 * 1000;
const GUILD_BOSS_DAILY_MAX = 10;

app.post('/api/guild/boss/attack', (req, res) => {
  const { userId, heroUids } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const guild = guilds[user.guildId];
  if (!guild) return res.status(400).json({ error: 'not in a guild' });

  const now = Date.now();
  user.guildBossStats = user.guildBossStats || { lastAt: 0, dailyCount: 0, dailyDate: '' };
  const today = new Date().toISOString().slice(0, 10);
  if (user.guildBossStats.dailyDate !== today) {
    user.guildBossStats.dailyCount = 0;
    user.guildBossStats.dailyDate = today;
  }
  if (user.guildBossStats.dailyCount >= GUILD_BOSS_DAILY_MAX) {
    return res.status(429).json({ error: 'Дневной лимит ударов по боссу исчерпан', code: 'GUILD_BOSS_DAILY_LIMIT' });
  }
  if (now - (user.guildBossStats.lastAt || 0) < GUILD_BOSS_COOLDOWN_MS) {
    const waitSec = Math.ceil((GUILD_BOSS_COOLDOWN_MS - (now - user.guildBossStats.lastAt)) / 1000);
    return res.status(429).json({ error: `Подождите ${waitSec} сек перед следующим ударом`, code: 'GUILD_BOSS_COOLDOWN' });
  }

  applyPassiveIncome(user);

  const team = user.heroes
    .filter(h => heroUids.includes(h.uid))
    .map(h => ({ ...h, stats: statsAtLevel(h), maxHp: heroMaxHp(h, user.buildings.kazarma.level) }));
  if (!team.length) return res.status(400).json({ error: 'no heroes selected' });
  const buffedTeam = applyBuildingCombatBonus(team, user.buildings, false, getResearchEffect(user, 'combat_power'), getVipTier(user).bonusCombat, { defense: getResearchEffect(user,'defense'), precision: getResearchEffect(user,'precision') + getAmuletEffect(user,'seal_piercing'), evasion: getResearchEffect(user,'evasion') });
  const buffedTeamSyn = applySquadSynergy(applyEquipmentToTeam(buffedTeam, user));

  const boss = guild.boss;
  const bossTeam = [{
    name: boss.name,
    stats: { str: 40 + boss.level * 22, int: 20 + boss.level * 14, sta: 60 + boss.level * 30, agi: 15 + boss.level * 8, acc: 15 + boss.level * 8 },
    maxHp: boss.hp, // текущее HP босса — общий пул на всю гильдию
    role: 'boss',
    level: 99,
    skills: [
      { slot:1, name:'Сокрушающий Удар', icon:'💥', unlockLevel:1 },
      { slot:2, name:'Волна Тьмы',       icon:'🌑', unlockLevel:1 },
    ],
  }];

  const result = simulateBattle(buffedTeamSyn, bossTeam);
  applyBattleDmg(user, heroUids);

  // Считаем реальный урон, нанесённый боссу в этом бою (по логу — все удары от игрока по цели-боссу)
  const dmgDealt = result.log
    .filter(e => e.target === boss.name)
    .reduce((s, e) => s + e.damage, 0);

  const actualDmg = Math.min(dmgDealt, boss.hp);
  boss.hp = Math.max(0, boss.hp - dmgDealt);
  boss.damageLog[userId] = (boss.damageLog[userId] || 0) + actualDmg;

  let defeated = false;
  let rewardAll = null;

  if (boss.hp <= 0) {
    defeated = true;
    boss.defeatedCount += 1;
    // награда всем участникам гильдии пропорционально факту участия (плюс базовая доля)
    rewardAll = { gold: 300 + boss.level * 100, crystals: 15 + boss.level * 5 };
    guild.members.forEach(uid => {
      const m = users[uid];
      if (!m) return;
      m.resources.gold     += rewardAll.gold;
      m.resources.crystals += rewardAll.crystals;
    });
    // новый босс уровнем выше
    guild.boss = newRaidBoss(boss.level + 1);
  }

  const reward = { gold: Math.round(actualDmg / 8), crystals: Math.round(actualDmg / 200) };
  user.resources.gold     += reward.gold;
  user.resources.crystals += reward.crystals;

  const bossAttackId = `guild_boss_${userId}_${now}`;
  user.guildBossStats.lastAt = now;
  user.guildBossStats.dailyCount += 1;
  recordTokenEvent(user, 'guild_boss', bossAttackId, { damage: actualDmg });

  res.json({
    result,
    reward,
    damageDealt: actualDmg,
    bossAttackId,
    defeated,
    rewardAll,
    guild: publicGuild(guild),
    user: publicState(user),
  });
});

// ============================================================
//  ЕЖЕДНЕВНЫЙ ВХОД
// ============================================================
app.post('/api/daily/claim', (req, res) => {
  const { userId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const lock = ac.assertActionAllowed(user, 'rewards');
  if (!lock.ok) return res.status(403).json(lock);
  if (user.dailyClaimedToday) return res.status(400).json({ error: 'already claimed today' });
  if ((user.loginStreak || 0) < 2) {
    return res.status(400).json({ error: 'daily_claim_from_day_2', message: 'Награда за вход доступна со 2-го дня' });
  }

  const dayKey = new Date().toISOString().slice(0, 10);
  const claimId = `daily_${dayKey}`;
  const dup = ac.assertNotClaimed(user, 'daily', claimId);
  if (!dup.ok) return res.status(400).json(dup);

  const dayIdx = ((user.loginStreak || 1) - 1) % 7;
  const reward = DAILY_REWARDS[dayIdx];
  const fortuneBonus = getResearchEffect(user, 'fortune');
  const bonusCrystals = Math.round(reward.crystals * (1 + fortuneBonus));
  const requestId = req.securityContext?.requestId;

  ac.applyResourceChange(user, {
    gold: reward.gold,
    wood: reward.wood,
    stone: reward.stone,
    crystals: bonusCrystals,
  }, {
    actionType: 'daily_claim',
    requestId,
    meta: { dayKey, dayIdx, claimId },
  });

  user.dailyClaimedToday = true;
  ac.recordClaim(user, 'daily', claimId, { requestId });
  ac.runAntiAbuseChecks(user, 'reward', req, { claimId });

  saveDataToDisk();
  res.json({ reward: { ...reward, crystals: bonusCrystals }, claimId, user: publicState(user) });
});

// ============================================================
//  PvP СЕЗОН И РЕЙТИНГ АРЕНЫ
// ============================================================
app.get('/api/pvp/season/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  ensurePvpSeasonUser(user);
  res.json({
    season: publicSeasonState(user),
    countdownLabel: formatSeasonCountdown(publicSeasonState(user).msRemaining),
  });
});

app.get('/api/pvp/leaderboard', (req, res) => {
  const limit = Math.min(100, Math.max(10, parseInt(req.query.limit, 10) || 50));
  const leaderboard = buildPvpLeaderboard(users, heroPower, limit);
  res.json({ leaderboard, season: currentSeasonInfo() });
});

app.post('/api/pvp/season/claim', (req, res) => {
  const { userId, tierId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const lock = ac.assertActionAllowed(user, 'rewards');
  if (!lock.ok) return res.status(403).json(lock);
  ensurePvpSeasonUser(user);

  const tier = getSeasonTier(tierId);
  if (!tier) return res.status(400).json({ error: 'Неизвестный тир сезона' });

  const points = user.seasonPoints || 0;
  if (points < tier.minPoints) {
    return res.status(400).json({ error: 'Тир ещё не достигнут' });
  }
  if ((user.seasonRewardsClaimed || []).includes(tierId)) {
    return res.status(400).json({ error: 'Награда уже получена' });
  }

  const claimId = `season_${user.seasonId}_${tierId}`;
  const dup = ac.assertNotClaimed(user, 'season_tier', claimId);
  if (!dup.ok) return res.status(400).json(dup);

  user.seasonRewardsClaimed.push(tierId);
  const requestId = req.securityContext?.requestId;
  ac.applyResourceChange(user, tier.reward, {
    actionType: 'season_tier_claim',
    requestId,
    meta: { tierId, seasonId: user.seasonId, claimId },
  });
  ac.recordClaim(user, 'season_tier', claimId, { requestId, tierId });
  ac.runAntiAbuseChecks(user, 'reward', req, { tierId });
  saveDataToDisk();

  res.json({ tierId, reward: tier.reward, season: publicSeasonState(user), user: publicState(user) });
});

// ============================================================
//  ГЛОБАЛЬНЫЕ РЕЙТИНГИ
// ============================================================
app.get('/api/leaderboard', (req, res) => {
  const limit = Math.min(100, Math.max(10, parseInt(req.query.limit, 10) || 50));
  const leaderboard = buildPowerLeaderboard(users, heroPower, limit);
  res.json({ leaderboard, mode: 'power' });
});

app.get('/api/leaderboard/floors', (req, res) => {
  const limit = Math.min(100, Math.max(10, parseInt(req.query.limit, 10) || 50));
  const leaderboard = buildFloorLeaderboard(users, limit);
  res.json({ leaderboard, mode: 'floors' });
});

app.get('/api/leaderboard/guilds', (req, res) => {
  const limit = Math.min(50, Math.max(10, parseInt(req.query.limit, 10) || 30));
  const leaderboard = buildGuildLeaderboard(guilds, users, heroPower, limit);
  res.json({ leaderboard, mode: 'guilds' });
});

// ============================================================
//  СУНДУКИ ЗА РАНГ МОЩИ
// ============================================================
app.get('/api/rank/tiers/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const power = heroPower(user);
  const tiers = RANK_TIERS.map(t => ({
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

  const tier = RANK_TIERS.find(t => t.id === tierId);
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

// ============================================================
//  КОЛЕСО ФОРТУНЫ
// ============================================================
const WHEEL_SEGMENTS = [
  { id:'gold_s',  label:'100 🪙',   weight:24, reward:{ gold:100 } },
  { id:'gold_m',  label:'400 🪙',   weight:14, reward:{ gold:400 } },
  { id:'wood',    label:'250 🪵',   weight:16, reward:{ wood:250 } },
  { id:'stone',   label:'200 🪨',   weight:16, reward:{ stone:200 } },
  { id:'cryst_s', label:'10 💎',    weight:16, reward:{ crystals:10 } },
  { id:'cryst_m', label:'30 💎',    weight:8,  reward:{ crystals:30 } },
  { id:'cryst_l', label:'80 💎',    weight:3,  reward:{ crystals:80 } },
  { id:'jackpot', label:'💥 ДЖЕКПОТ 300💎', weight:1, reward:{ crystals:300, gold:1000 } },
];
const WHEEL_COOLDOWN_MS = 20 * 60 * 60 * 1000; // 20 часов на бесплатный спин (чуть меньше суток — прощает опоздание)
const WHEEL_SPIN_COST_CRYSTALS = 30; // платный спин, если бесплатный ещё не готов

function rollWheelSegment() {
  const total = WHEEL_SEGMENTS.reduce((s, seg) => s + seg.weight, 0);
  let roll = Math.random() * total;
  for (const seg of WHEEL_SEGMENTS) {
    roll -= seg.weight;
    if (roll <= 0) return seg;
  }
  return WHEEL_SEGMENTS[0];
}

app.get('/api/wheel/status/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const msLeft = Math.max(0, (user.lastSpinAt || 0) + WHEEL_COOLDOWN_MS - Date.now());
  res.json({
    segments: WHEEL_SEGMENTS.map(s => ({ id:s.id, label:s.label })),
    freeReady: msLeft <= 0,
    msLeft,
    spinCostCrystals: WHEEL_SPIN_COST_CRYSTALS,
  });
});

app.post('/api/wheel/spin', (req, res) => {
  const { userId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const msLeft = (user.lastSpinAt || 0) + WHEEL_COOLDOWN_MS - Date.now();
  const isFree = msLeft <= 0;

  if (!isFree) {
    if (user.resources.crystals < WHEEL_SPIN_COST_CRYSTALS) {
      return res.status(400).json({ error: notEnoughRes('crystals', WHEEL_SPIN_COST_CRYSTALS, getResourceAmount(user, 'crystals')), msLeft });
    }
    user.resources.crystals -= WHEEL_SPIN_COST_CRYSTALS;
  }
  user.lastSpinAt = Date.now();

  const segment = rollWheelSegment();
  const r = { ...segment.reward };
  if (r.crystals) r.crystals = Math.round(r.crystals * (1 + getResearchEffect(user, 'fortune')));
  if (r.gold)     user.resources.gold     += r.gold;
  if (r.wood)      user.resources.wood     += r.wood;
  if (r.stone)      user.resources.stone    += r.stone;
  if (r.crystals) user.resources.crystals += r.crystals;

  res.json({
    segmentId: segment.id,
    reward: r,
    wasFree: isFree,
    user: publicState(user),
  });
});

// ============================================================
//  DEBUG — только для тестирования, потом можно убрать
// ============================================================
app.post('/api/debug/give-resources', (req, res) => {
  const { userId, gold=0, wood=0, stone=0, crystals=0 } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  user.resources.gold     += gold;
  user.resources.wood     += wood;
  user.resources.stone    += stone;
  user.resources.crystals += crystals;
  res.json({ user: publicState(user) });
});

// ============================================================
//  УРОВЕНЬ ЗАМКА (шлюз для остального)
// ============================================================
const MAX_CASTLE_LEVEL = 5;

app.post('/api/castle/upgrade', (req, res) => {
  const { userId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  applyPassiveIncome(user);
  autoClaimConstruction(user);
  if (user.constructionQueue) return res.status(400).json({ error: 'Стройка уже идёт', queue: user.constructionQueue });

  const lvl = user.castleLevel || 1;
  if (lvl >= MAX_CASTLE_LEVEL) return res.status(400).json({ error: 'max level' });

  const cost = castleUpgradeCost(lvl);
  if (getResourceAmount(user, 'gold') < cost) return res.status(400).json({ error: notEnoughRes('gold', cost, getResourceAmount(user, 'gold')) });

  user.resources.gold -= cost;
  const duration = castleUpgradeDuration(lvl);
  user.constructionQueue = { type:'castle', key:'castle', targetLevel: lvl+1, finishAt: Date.now() + duration*1000 };
  res.json({ user: publicState(user) });
});

// ============================================================
//  ИССЛЕДОВАТЕЛЬСКИЙ ИНСТИТУТ
// ============================================================
app.get('/api/research/list/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const unlocked = (user.castleLevel || 1) >= RESEARCH_UNLOCK_CASTLE_LVL;
  const nodes = RESEARCH_NODES.map(n => {
    const tier = (user.research && user.research[n.id]) || 0;
    return {
      ...n,
      tier,
      maxed: tier >= n.maxTier,
      nextCost: tier < n.maxTier ? researchCost(n, tier) : null,
      currentEffect: tier * n.effectPerTier,
    };
  });
  res.json({ nodes, unlocked, unlockCastleLevel: RESEARCH_UNLOCK_CASTLE_LVL, categories: RESEARCH_CATEGORIES });
});

app.post('/api/research/upgrade', (req, res) => {
  const { userId, nodeId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  if ((user.castleLevel || 1) < RESEARCH_UNLOCK_CASTLE_LVL) {
    return res.status(400).json(castleGateError(RESEARCH_UNLOCK_CASTLE_LVL));
  }
  applyPassiveIncome(user);
  autoClaimResearch(user);
  if (user.researchQueue) return res.status(400).json({ error: 'Исследование уже идёт', queue: user.researchQueue });

  const node = RESEARCH_NODES.find(n => n.id === nodeId);
  if (!node) return res.status(400).json({ error: 'unknown node' });

  const tier = (user.research && user.research[nodeId]) || 0;
  if (tier >= node.maxTier) return res.status(400).json({ error: 'max tier' });

  const cost = researchCost(node, tier);
  const resKey = node.costRes;
  const have = getResourceAmount(user, resKey);
  if (have < cost) return res.status(400).json({ error: notEnoughRes(resKey, cost, have), missingResource: resKey });

  user.resources[node.costRes] -= cost;
  const duration = researchUpgradeDuration(tier);
  user.researchQueue = { nodeId, targetTier: tier+1, finishAt: Date.now() + duration*1000 };

  res.json({ user: publicState(user) });
});

app.post('/api/research/claim', (req, res) => {
  const { userId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const claimed = autoClaimResearch(user);
  if (!claimed) return res.status(400).json({ error: 'not ready' });
  res.json({ claimed, user: publicState(user) });
});

app.post('/api/research/speedup', (req, res) => {
  const { userId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  autoClaimResearch(user);
  const q = user.researchQueue;
  if (!q) return res.status(400).json({ error: 'nothing to speed up' });

  const secondsLeft = Math.max(0, Math.round((q.finishAt - Date.now())/1000));
  const cost = speedupCost(secondsLeft);
  if (getResourceAmount(user, 'crystals') < cost) return res.status(400).json({ error: notEnoughRes('crystals', cost, getResourceAmount(user, 'crystals')) });

  user.resources.crystals -= cost;
  q.finishAt = Date.now();
  const claimed = autoClaimResearch(user);
  res.json({ cost, claimed, user: publicState(user) });
});

// ============================================================
//  ТЕРРИТОРИЯ (шахты без алмазов + расширение)
// ============================================================
const TERRITORY_TYPES = {
  gold:  { rate: 90,  guardBaseHp: 1600, resIcon: '🪙' },
  wood:  { rate: 70,  guardBaseHp: 1400, resIcon: '🪵' },
  stone: { rate: 55,  guardBaseHp: 1300, resIcon: '🪨' },
  iron:  { rate: 62,  guardBaseHp: 1420, resIcon: '⚙️' },
};
const TERRITORY_MAX_SLOTS = 6;         // максимум участков на ресурс
const TERRITORY_CAP_HOURS = 8;         // сколько часов можно копить без сбора

app.get('/api/territory/status/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  res.json({
    territory: user.territory || {},
    territorySlots: user.territorySlots || { gold:2, wood:2, stone:2 },
    maxSlots: TERRITORY_MAX_SLOTS,
  });
});

app.post('/api/territory/expand', (req, res) => {
  const { userId, resType: rawResType, resource } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const resType = normalizeResourceKey(rawResType || resource);
  if (!resType || !TERRITORY_TYPES[resType]) {
    return res.status(400).json({ error: unknownResourceTypeError(rawResType || resource) });
  }

  const slots = user.territorySlots[resType] || 2;
  if (slots >= TERRITORY_MAX_SLOTS) return res.status(400).json({ error: 'max slots' });

  const cost = territoryExpandCost(slots);
  if (getResourceAmount(user, 'gold') < cost) return res.status(400).json({ error: notEnoughRes('gold', cost, getResourceAmount(user, 'gold')) });

  user.resources.gold -= cost;
  user.territorySlots[resType] = slots + 1;
  res.json({ user: publicState(user) });
});

// Атака на участок (побеждаем "стража", захватываем)
app.post('/api/territory/attack', (req, res) => {
  const { userId, slotKey, resType: rawResType, resource, slotIndex, heroUids } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const resType = normalizeResourceKey(rawResType || resource);
  if (!resType || !TERRITORY_TYPES[resType]) {
    return res.status(400).json({ error: unknownResourceTypeError(rawResType || resource) });
  }

  const maxSlots = user.territorySlots?.[resType] || 2;
  const parsedSlot = parseTerritorySlotKey(slotKey, resType, maxSlots);
  if (!parsedSlot.ok) return res.status(400).json({ error: parsedSlot.error });
  if (parsedSlot.value.index !== slotIndex) {
    return res.status(400).json({ error: 'slotIndex does not match slotKey' });
  }

  const ownedCount = Object.values(user.territory || {}).filter(
    (s) => s?.claimed && s.resType === resType,
  ).length;
  const slotAlreadyOwned = user.territory?.[slotKey]?.claimed;
  if (!slotAlreadyOwned && ownedCount >= maxSlots) {
    return res.status(400).json({ error: 'Достигнут лимит участков для этого ресурса' });
  }

  applyPassiveIncome(user);
  const team = user.heroes
    .filter(h => heroUids.includes(h.uid))
    .map(h => ({ ...h, stats: statsAtLevel(h), maxHp: heroMaxHp(h, user.buildings.kazarma.level) }));
  if (!team.length) return res.status(400).json({ error: 'no heroes selected' });
  const buffed = applyBuildingCombatBonus(team, user.buildings, false, getResearchEffect(user, 'combat_power'), getVipTier(user).bonusCombat, { defense: getResearchEffect(user,'defense'), precision: getResearchEffect(user,'precision') + getAmuletEffect(user,'seal_piercing'), evasion: getResearchEffect(user,'evasion') });
  const buffedSyn = applySquadSynergy(applyEquipmentToTeam(buffed, user));

  const guardTier = slotIndex + 1;
  const type = TERRITORY_TYPES[resType];
  const guard = [{
    name: `Страж (${resType})`, role: 'tank',
    stats: { str: 30 + guardTier*18, int: 15 + guardTier*10, sta: 40 + guardTier*22, agi: 15 + guardTier*8, acc: 15 + guardTier*8 },
    maxHp: type.guardBaseHp + guardTier * 500,
  }];

  const result = simulateBattle(buffedSyn, guard);
  applyBattleDmg(user, heroUids);
  if (result.winner === 'A') { user.wins = (user.wins||0)+1; user.heroDust = (user.heroDust||0) + 2; } else user.losses = (user.losses||0)+1;

  let captured = false;
  if (result.winner === 'A') {
    captured = true;
    user.territory = user.territory || {};
    user.territory[slotKey] = { claimed: true, claimedAt: Date.now(), resType };
    addLordXpServer(user, 20);
  }

  res.json({ result, captured, user: publicState(user) });
});

app.post('/api/territory/collect', (req, res) => {
  const { userId, slotKey } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const slot = user.territory && user.territory[slotKey];
  if (!slot || !slot.claimed) return res.status(400).json({ error: 'not captured' });

  const resType = normalizeResourceKey(slot.resType);
  if (!resType || !TERRITORY_TYPES[resType]) {
    return res.status(400).json({ error: unknownResourceTypeError(slot.resType) });
  }
  const type = TERRITORY_TYPES[resType];
  const hoursElapsed = Math.min(TERRITORY_CAP_HOURS, (Date.now() - slot.claimedAt) / 3600000);
  const excavationBonus = getResearchEffect(user, 'excavation');
  const amount = Math.floor(hoursElapsed * type.rate * (1 + excavationBonus));
  if (amount <= 0) return res.json({ amount: 0, user: publicState(user) });

  normalizeUserResources(user);
  user.resources[resType] += amount;
  slot.claimedAt = Date.now();
  slot.resType = resType;
  questProgress(user, 'territoryCollects');
  saveDataToDisk();

  res.json({ amount, user: publicState(user) });
});

app.post('/api/territory/release', (req, res) => {
  const { userId, slotKey } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  if (user.territory) delete user.territory[slotKey];
  res.json({ user: publicState(user) });
});

// ============================================================
//  ОСКОЛКИ ГЕРОЕВ — бесплатный путь получения героя (без доната)
// ============================================================
const SHARD_HEROES = {
  0: { templateId: 'mlada',       need: 100 }, // мир 1 (лес) — Млада Пламень, 3★
  1: { templateId: 'ogneslav',    need: 100 }, // мир 2 (пустыня) — Огнеслав Всадник, 3★
  2: { templateId: 'bog_yarosti', need: 150 }, // мир 3 (лёд) — легендарный герой, финал
};

app.post('/api/shards/claim-boss', (req, res) => {
  const { userId, worldIdx, battleId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  if (!battleId) return res.status(400).json({ error: 'battleId required — победите босса на карте', code: 'BATTLE_ID_REQUIRED' });

  const cfg = SHARD_HEROES[worldIdx];
  if (!cfg) return res.status(400).json({ error: 'unknown world' });

  const { consumeTokenEvent } = require('./token-events');
  const ev = consumeTokenEvent(user, 'shard_boss', battleId);
  if (!ev.ok) return res.status(400).json({ error: ev.error });
  if (ev.event?.worldIdx != null && ev.event.worldIdx !== worldIdx) {
    return res.status(400).json({ error: 'worldIdx не совпадает с боем' });
  }

  const gained = 4 + Math.floor(Math.random() * 5);
  user.heroShards = user.heroShards || {};
  user.heroShards[cfg.templateId] = (user.heroShards[cfg.templateId] || 0) + gained;

  let unlockedHero = null;
  if (user.heroShards[cfg.templateId] >= cfg.need && !user.heroes.find(h => h.templateId === cfg.templateId)) {
    const template = HERO_TEMPLATES.find(t => t.id === cfg.templateId);
    if (template) {
      unlockedHero = addHeroToUser(user, template);
      user.heroShards[cfg.templateId] = 0;
    }
  }

  res.json({ gained, totalShards: user.heroShards[cfg.templateId] || 0, need: cfg.need, unlockedHero, user: publicState(user) });
});

// ============================================================
//  ПОКУПКА АЛМАЗОВ (только этот путь копит VIP-прогресс)
// ============================================================
const SHOP_CATALOG = {
  crystals_s: { price: { gold: 500 }, give: { crystals: 100 }, isCrystalPurchase: true },
  crystals_m: { price: { gold: 1200 }, give: { crystals: 300 }, isCrystalPurchase: true },
  crystals_l: { price: { gold: 2500 }, give: { crystals: 700, gold: 100 }, isCrystalPurchase: true },
  wood_pack: { price: { gold: 300 }, give: { wood: 500 } },
  stone_pack: { price: { gold: 300 }, give: { stone: 400 } },
  resource_box: { price: { crystals: 20 }, give: { gold: 300, wood: 200, stone: 150 } },
  hero_shards: { price: { gold: 800 }, give: { summonCards: 1 } },
  xp_boost: { price: { gold: 400 }, give: { lordXp: 50 } },
};

app.post('/api/shop/buy-crystals', (req, res) => {
  const { userId, packId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const pkg = SHOP_CATALOG[packId];
  if (!pkg?.isCrystalPurchase) return res.status(400).json({ error: 'unknown crystal pack' });
  applyPassiveIncome(user);

  const vipDiscount = getVipTier(user).shopDiscount;
  const finalCost = Math.round(pkg.price.gold * (1 - vipDiscount));
  if (getResourceAmount(user, 'gold') < finalCost) {
    return res.status(400).json({ error: notEnoughRes('gold', finalCost, getResourceAmount(user, 'gold')) });
  }

  const crystalsAmount = pkg.give.crystals;
  const requestId = req.securityContext?.requestId;
  ac.chargeResources(user, { gold: finalCost }, { actionType: 'shop_buy_crystals', requestId, meta: { packId } });
  ac.applyResourceChange(user, { ...pkg.give }, {
    actionType: 'shop_buy_crystals_grant',
    requestId,
    meta: { packId },
  });
  user.lifetimeCrystalsPurchased = (user.lifetimeCrystalsPurchased || 0) + crystalsAmount;

  saveDataToDisk();
  res.json({ finalCost, packId, user: publicState(user) });
});

app.post('/api/shop/buy-pack', (req, res) => {
  const { userId, packId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const pkg = SHOP_CATALOG[packId];
  if (!pkg || pkg.isCrystalPurchase) return res.status(400).json({ error: 'unknown pack' });
  applyPassiveIncome(user);

  const cost = pkg.price;
  for (const [k, v] of Object.entries(cost)) {
    if (getResourceAmount(user, k) < v) {
      return res.status(400).json({ error: notEnoughRes(k, v, getResourceAmount(user, k)) });
    }
  }

  const requestId = req.securityContext?.requestId;
  ac.chargeResources(user, cost, { actionType: 'shop_buy_pack', requestId, meta: { packId } });
  const { lordXp, ...resourceGive } = pkg.give;
  ac.applyResourceChange(user, resourceGive, {
    actionType: 'shop_buy_pack_grant',
    requestId,
    meta: { packId },
  });
  if (lordXp) addLordXpServer(user, lordXp);

  saveDataToDisk();
  res.json({ packId, user: publicState(user) });
});

app.get('/api/vip/status/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  res.json({ vip: getVipProgress(user), levels: VIP_LEVELS });
});

// ============================================================
//  БАШНЯ — много этажей ПвЕ, отдельно от карты мира.
//  Новый этаж даёт алмазы (мало, но честно), старые можно фармить на золото/дерево/камень.
// ============================================================
const TOWER_BOSS_EVERY = 10;

function towerEnemyStats(floor, teamAvgLevel) {
  const isBoss = floor % TOWER_BOSS_EVERY === 0;
  const scale = Math.pow(1.09, floor); // экспонента круче обычной карты — башня должна ощутимо усложняться
  const mult  = isBoss ? 2.6 : 1;
  return {
    isBoss,
    str: Math.round((12 + teamAvgLevel * 1.4) * scale * mult),
    int: Math.round((8  + teamAvgLevel) * scale * mult),
    sta: Math.round((14 + teamAvgLevel * 1.6) * scale * mult),
    agi: Math.round((10 + teamAvgLevel) * scale * mult),
    acc: Math.round((10 + teamAvgLevel) * scale * mult),
    maxHp: Math.round((600 + teamAvgLevel * 70) * scale * mult),
  };
}

app.get('/api/tower/status/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  res.json({ towerFloor: user.towerFloor || 0, bossEvery: TOWER_BOSS_EVERY });
});

app.post('/api/tower/fight', (req, res) => {
  const { userId, floor, heroUids, focusTargetName, battleId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const lock = ac.assertActionAllowed(user, 'battles');
  if (!lock.ok) return res.status(403).json(lock);
  if (!battleId) return res.status(400).json({ error: 'battleId required', code: 'BATTLE_ID_REQUIRED' });
  if (!Array.isArray(heroUids) || heroUids.length === 0) {
    return res.status(400).json({ error: 'no heroes selected' });
  }

  const sessionResult = ac.consumePveBattleSession(user, battleId);
  if (!sessionResult.ok) return res.status(400).json(sessionResult);

  applyPassiveIncome(user);
  ac.runAntiAbuseChecks(user, 'battle', req, { route: 'tower', battleId, floor });

  const currentFloor = user.towerFloor || 0;
  if (floor > currentFloor + 1) return res.status(400).json({ error: 'floor locked' });
  if (floor < 1) return res.status(400).json({ error: 'invalid floor' });
  if (sessionResult.session.floor != null && sessionResult.session.floor !== floor) {
    return res.status(400).json({ error: 'Этаж не совпадает с сессией боя', code: 'BATTLE_FLOOR_MISMATCH' });
  }

  let team = user.heroes
    .filter(h => heroUids.includes(h.uid))
    .map(h => ({ ...h, stats: statsAtLevel(h), maxHp: heroMaxHp(h, user.buildings.kazarma.level) }));
  if (!team.length) return res.status(400).json({ error: 'no heroes selected' });
  team = applyBuildingCombatBonus(team, user.buildings, false, getResearchEffect(user, 'combat_power'), getVipTier(user).bonusCombat,
    { defense: getResearchEffect(user,'defense'), precision: getResearchEffect(user,'precision') + getAmuletEffect(user,'seal_piercing'), evasion: getResearchEffect(user,'evasion') });
  team = applyEquipmentToTeam(team, user);
  team = applySquadSynergy(team);

  const ctx = { floor, isBoss: floor % 10 === 0 };
  const difficulty = pveDifficulty(user, ctx);
  const avg = team.reduce((s, h) => s + h.level, 0) / team.length;
  const enemies = buildPveEnemies(user, { ...ctx, difficulty }, avg);

  const result = simulateBattle(team, enemies, focusTargetName || null);
  applyBattleDmg(user, heroUids);
  const requestId = req.securityContext?.requestId;
  if (result.winner === 'A') {
    user.wins = (user.wins||0)+1;
    user.heroDust = (user.heroDust||0) + 2;
    addLordXpServer(user, LORD_XP_PER_BATTLE);
  } else user.losses = (user.losses||0)+1;

  const isNewFloor = result.winner === 'A' && floor === currentFloor + 1;
  const reward = {
    gold: 60 + floor * 12,
    wood: 20 + Math.floor(floor * 3),
    stone: 15 + Math.floor(floor * 2),
    crystals: 0,
  };
  if (isNewFloor) {
    reward.crystals = ctx.isBoss ? 8 : 2;
    user.towerFloor = floor;
    if (floor >= 10 && floor % 10 === 0) {
      recordTokenEvent(user, 'tower_milestone', `tower_${floor}`, { floor });
    }
  }

  if (result.winner === 'A') {
    ac.applyResourceChange(user, reward, {
      actionType: 'battle_tower_win',
      requestId,
      meta: { battleId, floor, isNewFloor },
    });
    ac.recordClaim(user, 'battle', battleId, { requestId, tower: true, won: true });
  } else {
    ac.recordClaim(user, 'battle', battleId, { requestId, tower: true, won: false });
  }

  appendBattleLog(user, {
    battleId,
    type: 'tower',
    floor,
    won: result.winner === 'A',
    reward: result.winner === 'A' ? reward : null,
    requestId,
  });

  const battleMeta = {
    backgroundTheme: battleBackgroundTheme({ difficulty, floor }),
    difficulty,
    enemies: enemyPreviewFromTeam(enemies),
  };

  res.json({ result, reward, isNewFloor, isBoss: ctx.isBoss, battleMeta, user: publicState(user) });
});

// ============================================================
//  ЭКСПЕРТИЗА ГЕРОЯ — дерево талантов поверх уровня
// ============================================================
app.post('/api/hero/expertise/allocate', (req, res) => {
  const { userId, heroUid, stat } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  if (!['str','int','sta','agi','acc'].includes(stat)) return res.status(400).json({ error: 'unknown stat' });

  const hero = user.heroes.find(h => h.uid === heroUid);
  if (!hero) return res.status(404).json({ error: 'hero not found' });

  hero.expertise = hero.expertise || { str:0, int:0, sta:0, agi:0, acc:0 };
  const earned = expertisePointsEarned(hero.level);
  const spent  = expertisePointsSpent(hero.expertise);
  if (spent >= earned) return res.status(400).json({ error: 'no points available' });

  hero.expertise[stat] += 1;
  res.json({ user: publicState(user) });
});

app.post('/api/hero/expertise/reset', (req, res) => {
  const { userId, heroUid } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const hero = user.heroes.find(h => h.uid === heroUid);
  if (!hero) return res.status(404).json({ error: 'hero not found' });

  const spent = expertisePointsSpent(hero.expertise);
  if (spent === 0) return res.status(400).json({ error: 'nothing to reset' });

  const cost = spent * 40; // алмазы за сброс — пропорционально вложенным очкам
  if (getResourceAmount(user, 'crystals') < cost) return res.status(400).json({ error: notEnoughRes('crystals', cost, getResourceAmount(user, 'crystals')) });

  user.resources.crystals -= cost;
  hero.expertise = { str:0, int:0, sta:0, agi:0, acc:0 };
  res.json({ cost, user: publicState(user) });
});

// ============================================================
//  ЗВЁЗДЫ ГЕРОЯ ЗА ПЫЛЬ — вручную, вместо автослияния дублей
// ============================================================
app.post('/api/hero/star-up', (req, res) => {
  const { userId, heroUid } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const hero = user.heroes.find(h => h.uid === heroUid);
  if (!hero) return res.status(404).json({ error: 'hero not found' });
  if (hero.stars >= hero.maxStars) return res.status(400).json({ error: 'max stars' });
  // Пыль работает только для обычных/редких (maxStars=5). Эпические и легендарные качаются только слиянием реальных дублей.
  if (hero.maxStars > 5) return res.status(400).json({ error: 'Эпических и легендарных героев можно улучшать только слиянием карт из рюкзака' });

  const cost = starUpCost(hero);
  if ((user.heroDust || 0) < cost) return res.status(400).json({ error: 'Недостаточно пыли героев' });

  user.heroDust -= cost;
  hero.stars += 1;
  res.json({ user: publicState(user) });
});

// ============================================================
//  РЮКЗАК — дубликаты героев, слияние в звёзды, разрушение на пыль
// ============================================================

app.get('/api/backpack/status/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const grid = getBackpackGrid(user);
  res.json({
    backpack: legacyCardBackpack(user),
    backpackItems: user.backpackItems || {},
    backpackGrid: grid.slots,
    slotsUsed: grid.used,
    slotsMax: grid.max,
    expandCost: backpackExpandCost(user.backpackSlots || 40),
  });
});

app.post('/api/backpack/expand', (req, res) => {
  const { userId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  const cost = backpackExpandCost(user.backpackSlots || 40);
  if (getResourceAmount(user, 'crystals') < cost) return res.status(400).json({ error: notEnoughRes('crystals', cost, getResourceAmount(user, 'crystals')) });
  user.resources.crystals -= cost;
  user.backpackSlots = (user.backpackSlots || 40) + 10;
  res.json({ cost, user: publicState(user) });
});

// Слияние: тратим (currentStars+1) карт этого героя из рюкзака, звезда +1.
// До 5 звёзд (золото) можно всем, дальше (синие, до 10) — только maxStars>5 (эпик/легендарный).
app.post('/api/hero/fuse', (req, res) => {
  const { userId, heroUid } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const hero = user.heroes.find(h => h.uid === heroUid);
  if (!hero) return res.status(404).json({ error: 'hero not found' });
  if (hero.stars >= hero.maxStars) return res.status(400).json({ error: 'max stars' });

  const need = fusionCardsNeeded(hero.stars);
  const have = backpackCount(user, 'card', hero.templateId);
  if (have < need) return res.status(400).json({ error: `Нужно ${need} карт в рюкзаке, есть ${have}` });

  backpackRemoveItem(user, 'card', hero.templateId, need);
  hero.stars += 1;
  res.json({ user: publicState(user), cardsUsed: need });
});

// Разрушение дублей на пыль — только для обычных/редких (у эпиков/легендарок ценность выше, только слияние)
app.post('/api/backpack/destroy', (req, res) => {
  const { userId, templateId, amount } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const template = HERO_TEMPLATES.find(t => t.id === templateId);
  if (!template) return res.status(400).json({ error: 'unknown hero' });
  if (template.maxStars > 5) return res.status(400).json({ error: 'Эпических и легендарных нельзя разрушать — только сливать' });

  const have = backpackCount(user, 'card', templateId);
  const n = Math.max(1, Math.min(amount || 1, have));
  if (have < n) return res.status(400).json({ error: 'Недостаточно карт в рюкзаке' });

  backpackRemoveItem(user, 'card', templateId, n);
  const dustPerCard = 15;
  const dustGained = n * dustPerCard;
  user.heroDust = (user.heroDust || 0) + dustGained;
  res.json({ dustGained, user: publicState(user) });
});

// ============================================================
//  АМУЛЕТЫ (раздел экипировки — Кузница)
// ============================================================
app.get('/api/amulets/list/:userId', (req, res) => {
  const user = users[req.params.userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const amulets = AMULETS.map(a => {
    const level = (user.amulets && user.amulets[a.id]) || 0;
    return {
      ...a,
      desc: a.desc(level),
      level,
      maxed: level >= a.maxLevel,
      nextCost: level < a.maxLevel ? amuletUpgradeCost(a, level) : null,
    };
  });
  res.json({ amulets, slotsUsed: usedAmuletSlots(user), maxSlots: AMULET_MAX_SLOTS });
});

app.post('/api/amulets/upgrade', (req, res) => {
  const { userId, amuletId, lordLevel } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const amulet = AMULETS.find(a => a.id === amuletId);
  if (!amulet) return res.status(400).json({ error: 'unknown amulet' });

  const level = (user.amulets && user.amulets[amuletId]) || 0;
  if (level === 0 && (lordLevel || 1) < amulet.unlockLordLevel) {
    return res.status(400).json({ error: `Нужен Лорд ${amulet.unlockLordLevel} уровня` });
  }
  // При первой покупке (level 0 → 1) проверяем, хватает ли свободных слотов
  if (level === 0) {
    const used = usedAmuletSlots(user);
    if (used + amulet.slots > AMULET_MAX_SLOTS) {
      return res.status(400).json({ error: `Не хватает мест (нужно ${amulet.slots}, свободно ${AMULET_MAX_SLOTS - used})` });
    }
  }
  if (level >= amulet.maxLevel) return res.status(400).json({ error: 'max level' });

  const cost = amuletUpgradeCost(amulet, level);
  const resKey = amulet.costRes;
  const have = getResourceAmount(user, resKey);
  if (have < cost) return res.status(400).json({ error: notEnoughRes(resKey, cost, have), missingResource: resKey });

  user.resources[amulet.costRes] -= cost;
  user.amulets = user.amulets || {};
  user.amulets[amuletId] = level + 1;

  res.json({ user: publicState(user) });
});

// ============================================================
//  ВОЛНЫ БОЯ — сражаешься с усложняющимися волнами подряд, пока не проиграешь.
//  Между волнами отряд восстанавливается (каждая волна — отдельный честный бой),
//  но противники с каждой волной сильнее. Награда растёт с числом пройденных волн.
// ============================================================
const WAVES_MAX = 10;
const WAVES_SCALE_PER_WAVE = 0.15; // +15% силы врага за каждую волну

app.post('/api/battle/waves', (req, res) => {
  const { userId, heroUids } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  applyPassiveIncome(user);

  let team = user.heroes
    .filter(h => heroUids.includes(h.uid))
    .map(h => ({ ...h, stats: statsAtLevel(h), maxHp: heroMaxHp(h, user.buildings.kazarma.level) }));
  if (!team.length) return res.status(400).json({ error: 'no heroes selected' });
  team = applyBuildingCombatBonus(team, user.buildings, false, getResearchEffect(user, 'combat_power'), getVipTier(user).bonusCombat,
    { defense: getResearchEffect(user,'defense'), precision: getResearchEffect(user,'precision') + getAmuletEffect(user,'seal_piercing'), evasion: getResearchEffect(user,'evasion') });
  team = applyEquipmentToTeam(team, user);
  team = applySquadSynergy(team);

  const avg = team.reduce((s,h) => s+h.level, 0) / team.length;
  const waves = [];
  let wavesWon = 0;

  for (let waveNum = 1; waveNum <= WAVES_MAX; waveNum++) {
    const waveScale = 1 + (waveNum - 1) * WAVES_SCALE_PER_WAVE;
    const enemies = buildEnemyHeroTeam(user, { waveNum, waveScale, difficulty: pveDifficulty(user, { waveNum }) });

    const result = simulateBattle(team, enemies);
    waves.push({ waveNum, winner: result.winner, log: waveNum === 1 ? result.log : undefined }); // полный лог только первой волны, чтобы не раздувать ответ
    if (result.winner !== 'A') break;
    wavesWon = waveNum;
  }

  applyBattleDmg(user, heroUids);
  questProgress(user, 'battles');
  if (wavesWon > 0) user.wins = (user.wins||0) + 1; else user.losses = (user.losses||0) + 1;

  const reward = {
    gold: 60 * wavesWon + Math.round(avg * 4 * wavesWon),
    wood: 20 * wavesWon,
    stone: 15 * wavesWon,
    crystals: wavesWon >= 5 ? Math.floor(wavesWon / 5) * 3 : 0, // мелкая капля алмазов за каждые 5 волн
  };
  user.resources.gold  += reward.gold;
  user.resources.wood  += reward.wood;
  user.resources.stone += reward.stone;
  user.resources.crystals += reward.crystals;

  // Каждые 3 пройденные волны — деревянный сундук
  let chestDrop = null;
  const wavesChests = Math.floor(wavesWon / 3);
  if (wavesChests > 0) {
    const add = backpackAddItem(user, 'chest', 'wood', wavesChests);
    if (add.ok) chestDrop = { id: 'wood', name: CHEST_TYPES.wood.name, count: wavesChests };
  }

  saveDataToDisk();
  res.json({ wavesWon, maxWaves: WAVES_MAX, waves, reward, chestDrop, user: publicState(user) });
});

// ============================================================
//  КОРОЛЕВСТВО — временно отключено (в разработке)
// ============================================================
const KINGDOM_ENABLED = false;

const KINGDOM_SIZE = 22;
const KINGDOM_MAP_VERSION = 7;
const MARCH_MS_PER_CELL = 1500;
const KINGDOM_MINE_COUNT = 48;
const CASTLE_X = Math.floor(KINGDOM_SIZE / 2);
const CASTLE_Y = KINGDOM_SIZE - 3;

const KINGDOM_MINE_TYPES = ['gold', 'stone', 'wood', 'iron'];

let kingdomRngState = 4242;
function kingdomRnd() {
  kingdomRngState = (kingdomRngState * 1103515245 + 12345) & 0x7fffffff;
  return kingdomRngState / 0x7fffffff;
}

function kingdomTerrainKind(x, y) {
  return kingdomWorld.terrain?.[`${x},${y}`] || 'grass';
}

function kingdomTerrainBlocked(x, y) {
  const k = kingdomTerrainKind(x, y);
  return k === 'river' || k === 'mountain';
}

function kingdomTerrainWalkable(x, y) {
  const k = kingdomTerrainKind(x, y);
  return k === 'grass' || k === 'road' || k === 'bridge' || k === 'forest';
}

function setTerrain(grid, x, y, kind) {
  if (x < 0 || y < 0 || x >= KINGDOM_SIZE || y >= KINGDOM_SIZE) return;
  if (kind === 'grass') return;
  if (grid[y][x] === 'mountain' && kind !== 'mountain') return;
  grid[y][x] = kind;
}

function growTerrainCluster(grid, kind, cx, cy, radius, count) {
  if (cx < 0 || cy < 0 || cx >= KINGDOM_SIZE || cy >= KINGDOM_SIZE) return;
  if (grid[cy][cx] === 'river' && kind !== 'bridge') return;
  setTerrain(grid, cx, cy, kind);
  const cells = [[cx, cy]];
  let placed = 1;
  let guard = 0;
  while (placed < count && cells.length && guard < count * 14) {
    guard += 1;
    const [px, py] = cells[Math.floor(kingdomRnd() * cells.length)];
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const [dx, dy] = dirs[Math.floor(kingdomRnd() * dirs.length)];
    const nx = px + dx;
    const ny = py + dy;
    if (nx < 0 || nx >= KINGDOM_SIZE || ny < 0 || ny >= KINGDOM_SIZE) continue;
    if (grid[ny][nx] !== 'grass') continue;
    if (Math.abs(nx - cx) + Math.abs(ny - cy) > radius) continue;
    if (Math.abs(nx - CASTLE_X) + Math.abs(ny - CASTLE_Y) < 2) continue;
    setTerrain(grid, nx, ny, kind);
    cells.push([nx, ny]);
    placed += 1;
  }
}

function carveDiagonalRiver(grid) {
  let x = 2;
  let y = 2;
  for (let i = 0; i < KINGDOM_SIZE * 2; i += 1) {
    if (x < 1 || x >= KINGDOM_SIZE - 1 || y < 1 || y >= KINGDOM_SIZE - 1) break;
    setTerrain(grid, x, y, 'river');
    if (x + 1 < KINGDOM_SIZE - 1) setTerrain(grid, x + 1, y, 'river');
    if (y + 1 < KINGDOM_SIZE - 1) setTerrain(grid, x, y + 1, 'river');
    x += 1;
    y += kingdomRnd() < 0.35 ? 0 : 1;
    if (kingdomRnd() < 0.18) x += kingdomRnd() < 0.5 ? -1 : 1;
  }
}

function kingdomInBounds(x, y) {
  return x >= 0 && x < KINGDOM_SIZE && y >= 0 && y < KINGDOM_SIZE;
}

function carveRoad(grid, x0, y0, x1, y1) {
  let x = x0;
  let y = y0;
  x1 = Math.min(KINGDOM_SIZE - 1, Math.max(0, x1));
  y1 = Math.min(KINGDOM_SIZE - 1, Math.max(0, y1));
  let guard = 0;
  while ((x !== x1 || y !== y1) && guard < KINGDOM_SIZE * 4) {
    guard += 1;
    if (!kingdomInBounds(x, y)) break;
    if (grid[y][x] === 'river') grid[y][x] = 'bridge';
    else if (grid[y][x] === 'grass' || grid[y][x] === 'forest') grid[y][x] = 'road';
    if (x < x1) x += 1;
    else if (x > x1) x -= 1;
    else if (y < y1) y += 1;
    else if (y > y1) y -= 1;
  }
  if (kingdomInBounds(x, y)) {
    if (grid[y][x] === 'river') grid[y][x] = 'bridge';
    else if (grid[y][x] !== 'mountain') grid[y][x] = 'road';
  }
}

function generateKingdomTerrain() {
  kingdomWorld.terrain = {};
  kingdomWorld.garrisons = [];
  const grid = Array.from({ length: KINGDOM_SIZE }, () => Array(KINGDOM_SIZE).fill('grass'));

  for (let x = 2; x < KINGDOM_SIZE - 2; x += 4) {
    growTerrainCluster(grid, 'mountain', x, 1, 2, 4 + Math.floor(kingdomRnd() * 3));
    growTerrainCluster(grid, 'mountain', KINGDOM_SIZE - 2, x, 2, 4 + Math.floor(kingdomRnd() * 3));
  }

  let rx = 3;
  let ry = 4;
  for (let i = 0; i < KINGDOM_SIZE * 2; i += 1) {
    if (rx < 2 || rx >= KINGDOM_SIZE - 2 || ry < 2 || ry >= KINGDOM_SIZE - 2) break;
    setTerrain(grid, rx, ry, 'river');
    rx += 1;
    if (kingdomRnd() < 0.4) ry += 1;
  }

  const forestSpots = [
    [5, 8], [10, 6], [16, 7], [18, 11], [7, 14], [13, 16], [19, 17],
    [8, 11], [14, 10], [17, 14], [11, 18], [19, 8],
  ];
  forestSpots.forEach(([fx, fy]) => {
    if (grid[fy]?.[fx] === 'grass') growTerrainCluster(grid, 'forest', fx, fy, 3, 3 + Math.floor(kingdomRnd() * 3));
  });

  const roadTargets = [[8, 17], [14, 13], [18, 10], [19, 15], [10, 7], [17, 18], [20, 12]];
  roadTargets.forEach(([tx, ty]) => carveRoad(grid, CASTLE_X, CASTLE_Y, tx, ty));

  for (let y = 0; y < KINGDOM_SIZE; y += 1) {
    for (let x = 0; x < KINGDOM_SIZE; x += 1) {
      if (grid[y][x] !== 'grass') kingdomWorld.terrain[`${x},${y}`] = grid[y][x];
    }
  }

  kingdomWorld.garrisons = [
    { x: 10, y: 15 }, { x: 16, y: 12 }, { x: 19, y: 16 }, { x: 12, y: 18 },
  ];
}

function scatterKingdomMines() {
  const candidates = [];
  for (let y = 0; y < KINGDOM_SIZE; y += 1) {
    for (let x = 0; x < KINGDOM_SIZE; x += 1) {
      if (Math.abs(x - CASTLE_X) + Math.abs(y - CASTLE_Y) < 2) continue;
      if (!kingdomTerrainWalkable(x, y)) continue;
      candidates.push({ x, y });
    }
  }
  candidates.sort(() => kingdomRnd() - 0.5);

  const levels = [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 7];
  const placed = [];
  let mi = 0;

  function placeAt(c) {
    const resType = KINGDOM_MINE_TYPES[mi % KINGDOM_MINE_TYPES.length];
    const level = levels[mi % levels.length];
    kingdomWorld.nodes[`mine_${mi}`] = {
      id: `mine_${mi}`,
      type: 'mine',
      x: c.x,
      y: c.y,
      resType,
      level,
      ownerId: null,
      ownerName: null,
      guildTag: null,
    };
    placed.push(c);
    mi += 1;
  }

  for (let minDist = 3; minDist >= 2 && mi < KINGDOM_MINE_COUNT; minDist -= 1) {
    for (const c of candidates) {
      if (mi >= KINGDOM_MINE_COUNT) break;
      if (placed.some(p => p.x === c.x && p.y === c.y)) continue;
      if (placed.some(p => Math.abs(p.x - c.x) + Math.abs(p.y - c.y) < minDist)) continue;
      placeAt(c);
    }
  }
  for (const c of candidates) {
    if (mi >= KINGDOM_MINE_COUNT) break;
    if (placed.some(p => p.x === c.x && p.y === c.y)) continue;
    placeAt(c);
  }
  console.log(`  ⛏️  Размещено шахт: ${mi} / ${KINGDOM_MINE_COUNT}`);
}

function rebuildKingdomMapIfNeeded() {
  if (kingdomWorld.version === KINGDOM_MAP_VERSION) return;
  Object.keys(kingdomWorld.nodes).forEach(k => delete kingdomWorld.nodes[k]);
  kingdomWorld.marches = {};
  kingdomWorld.nextMarchId = 1;
  kingdomWorld.version = KINGDOM_MAP_VERSION;
  kingdomRngState = 4242;
  generateKingdomTerrain();
  scatterKingdomMines();
  console.log(`🗺️  Карта v${KINGDOM_MAP_VERSION}: ${KINGDOM_SIZE}×${KINGDOM_SIZE}, ${KINGDOM_MINE_COUNT} шахт`);
}

function ensureKingdomCamp(user) {
  if (!user.kingdomCity || user.kingdomCity.x >= KINGDOM_SIZE || user.kingdomCity.y >= KINGDOM_SIZE) {
    user.kingdomCity = { x: CASTLE_X, y: CASTLE_Y };
  }
  return user.kingdomCity;
}

function kingdomGuildTag(userId) {
  const u = users[userId];
  if (!u?.guildId || !guilds[u.guildId]) return null;
  return guilds[u.guildId].name.slice(0, 10);
}

function findKingdomNodeAt(x, y) {
  return Object.values(kingdomWorld.nodes).find(n => n.type === 'mine' && n.x === x && n.y === y);
}

function kingdomMarchDist(x1, y1, x2, y2) {
  return Math.abs(x2 - x1) + Math.abs(y2 - y1);
}

function kingdomTravelMs(fromX, fromY, toX, toY) {
  const cells = kingdomMarchDist(fromX, fromY, toX, toY);
  return Math.max(5000, cells * MARCH_MS_PER_CELL);
}

function getUserActiveMarch(userId) {
  const now = Date.now();
  return Object.values(kingdomWorld.marches).find(m => m.userId === userId && now < m.arriveAt) || null;
}

function publicKingdomMarch(march, now = Date.now()) {
  const span = march.arriveAt - march.departAt;
  const t = span <= 0 ? 1 : Math.min(1, Math.max(0, (now - march.departAt) / span));
  return {
    id: march.id,
    userId: march.userId,
    userName: march.userName,
    guildTag: march.guildTag,
    fromX: march.fromX,
    fromY: march.fromY,
    toX: march.toX,
    toY: march.toY,
    x: march.fromX + (march.toX - march.fromX) * t,
    y: march.fromY + (march.toY - march.fromY) * t,
    progress: t,
    departAt: march.departAt,
    arriveAt: march.arriveAt,
    msLeft: Math.max(0, march.arriveAt - now),
    purpose: march.purpose,
  };
}

function runKingdomGuardBattle(user, heroUids, node) {
  applyPassiveIncome(user);
  let team = user.heroes
    .filter(h => heroUids.includes(h.uid))
    .map(h => ({ ...h, stats: statsAtLevel(h), maxHp: heroMaxHp(h, user.buildings.kazarma.level) }));
  if (!team.length) return { winner: 'B', captured: false };
  team = applyBuildingCombatBonus(team, user.buildings, false, getResearchEffect(user, 'combat_power'), getVipTier(user).bonusCombat,
    { defense: getResearchEffect(user, 'defense'), precision: getResearchEffect(user, 'precision') + getAmuletEffect(user, 'seal_piercing'), evasion: getResearchEffect(user, 'evasion') });
  team = applyEquipmentToTeam(team, user);
  team = applySquadSynergy(team);

  const guardTier = node.level || 1;
  const type = TERRITORY_TYPES[node.resType] || TERRITORY_TYPES.gold;
  const guard = [{
    name: `Страж шахты (${node.resType})`,
    stats: { str: 30 + guardTier * 18, int: 15 + guardTier * 10, sta: 40 + guardTier * 22, agi: 15 + guardTier * 8, acc: 15 + guardTier * 8 },
    maxHp: type.guardBaseHp + guardTier * 500,
  }];
  const result = simulateBattle(team, guard);
  applyBattleDmg(user, heroUids);
  if (result.winner === 'A') {
    user.wins = (user.wins || 0) + 1;
    user.heroDust = (user.heroDust || 0) + 2;
  } else {
    user.losses = (user.losses || 0) + 1;
  }
  return { winner: result.winner, captured: result.winner === 'A', result };
}

function resolveKingdomMarch(march) {
  const user = users[march.userId];
  if (!user) return { ok: false };
  const node = findKingdomNodeAt(march.toX, march.toY);
  if (!node || node.type !== 'mine') {
    return { ok: true, message: 'arrived' };
  }
  if (node.ownerId === march.userId) {
    return { ok: true, message: 'already_owned' };
  }
  if (!march.heroUids?.length) {
    return { ok: true, message: 'no_heroes' };
  }

  if (!node.ownerId) {
    const battle = runKingdomGuardBattle(user, march.heroUids, node);
    if (battle.captured) {
      node.ownerId = march.userId;
      node.ownerName = user.firstName;
      node.guildTag = kingdomGuildTag(march.userId);
      node.claimedAt = Date.now();
    }
    return { ok: true, captured: battle.captured, battle: battle.result };
  }

  const defender = users[node.ownerId];
  if (!defender) {
    node.ownerId = march.userId;
    node.ownerName = user.firstName;
    node.guildTag = kingdomGuildTag(march.userId);
    node.claimedAt = Date.now();
    return { ok: true, captured: true };
  }

  let atkTeam = user.heroes
    .filter(h => march.heroUids.includes(h.uid))
    .map(h => ({ ...h, stats: statsAtLevel(h), maxHp: heroMaxHp(h, user.buildings.kazarma.level) }));
  if (!atkTeam.length) return { ok: true, message: 'no_heroes' };
  atkTeam = applyBuildingCombatBonus(atkTeam, user.buildings, true, getResearchEffect(user, 'combat_power'), getVipTier(user).bonusCombat,
    { defense: getResearchEffect(user, 'defense'), precision: getResearchEffect(user, 'precision') + getAmuletEffect(user, 'seal_piercing'), evasion: getResearchEffect(user, 'evasion') });
  atkTeam = applySquadSynergy(applyEquipmentToTeam(atkTeam, user));

  const defHeroes = defender.heroes.slice(0, 3);
  let defTeam = defHeroes.map(h => ({ ...h, stats: statsAtLevel(h), maxHp: heroMaxHp(h, defender.buildings.kazarma.level) }));
  defTeam = applyBuildingCombatBonus(defTeam, defender.buildings, true, getResearchEffect(defender, 'combat_power'), getVipTier(defender).bonusCombat,
    { defense: getResearchEffect(defender, 'defense'), precision: getResearchEffect(defender, 'precision') + getAmuletEffect(defender, 'seal_piercing'), evasion: getResearchEffect(defender, 'evasion') });
  defTeam = applySquadSynergy(applyEquipmentToTeam(defTeam, defender));

  const result = simulateBattle(atkTeam, defTeam);
  applyBattleDmg(user, march.heroUids);
  if (result.winner === 'A') {
    user.wins = (user.wins || 0) + 1;
    node.ownerId = march.userId;
    node.ownerName = user.firstName;
    node.guildTag = kingdomGuildTag(march.userId);
    node.claimedAt = Date.now();
    defender.losses = (defender.losses || 0) + 1;
  } else {
    user.losses = (user.losses || 0) + 1;
    defender.wins = (defender.wins || 0) + 1;
  }
  return { ok: true, captured: result.winner === 'A', battle: result };
}

function processKingdomMarches() {
  const now = Date.now();
  const done = [];
  Object.entries(kingdomWorld.marches).forEach(([id, march]) => {
    if (now >= march.arriveAt) {
      resolveKingdomMarch(march);
      done.push(id);
    }
  });
  done.forEach(id => delete kingdomWorld.marches[id]);
}

function publicKingdomNode(n, viewerId) {
  const rate = n.type === 'mine' && n.resType ? kingdomMineRate(n) : 0;
  const accumulated = n.type === 'mine' ? kingdomMineAccumulated(n) : 0;
  return {
    id: n.id,
    type: n.type,
    x: n.x,
    y: n.y,
    resType: n.resType || null,
    level: n.level || 1,
    ownerId: n.ownerId || null,
    ownerName: n.ownerName || null,
    guildTag: n.guildTag || null,
    isMine: n.ownerId === viewerId,
    rate,
    accumulated: n.ownerId === viewerId ? accumulated : 0,
    claimedAt: n.claimedAt || null,
  };
}

function kingdomMineRate(node) {
  const type = TERRITORY_TYPES[node.resType];
  if (!type) return 40;
  return Math.round(type.rate * (1 + ((node.level || 1) - 1) * 0.12));
}

function kingdomMineAccumulated(node) {
  if (!node.ownerId || !node.claimedAt) return 0;
  const hours = Math.min(TERRITORY_CAP_HOURS, (Date.now() - node.claimedAt) / 3600000);
  return Math.floor(hours * kingdomMineRate(node));
}

function buildKingdomViewPayload(userId) {
  const user = users[userId];
  if (!user) return null;
  const camp = ensureKingdomCamp(user);
  const now = Date.now();

  const nodes = Object.values(kingdomWorld.nodes)
    .filter(n => n.type === 'mine')
    .map(n => publicKingdomNode(n, userId));

  const marches = Object.values(kingdomWorld.marches)
    .map(m => publicKingdomMarch(m, now));

  const myMarch = getUserActiveMarch(userId);
  const mineTotal = nodes.length;

  const terrain = Object.entries(kingdomWorld.terrain || {}).map(([key, kind]) => {
    const [x, y] = key.split(',').map(Number);
    return { x, y, kind };
  });

  const ownedMines = Object.values(kingdomWorld.nodes).filter(n => n.type === 'mine' && n.ownerId === userId);
  const passiveRates = { gold: 0, wood: 0, stone: 0, iron: 0 };
  let totalAccumulated = 0;
  ownedMines.forEach(n => {
    passiveRates[n.resType] = (passiveRates[n.resType] || 0) + kingdomMineRate(n);
    totalAccumulated += kingdomMineAccumulated(n);
  });

  return {
    size: KINGDOM_SIZE,
    mineTotal,
    msPerCell: MARCH_MS_PER_CELL,
    castle: camp,
    camp,
    garrisons: kingdomWorld.garrisons || [],
    terrain,
    passiveRates,
    totalAccumulated,
    nodes,
    marches,
    myMarch: myMarch ? publicKingdomMarch(myMarch, now) : null,
    ts: now,
  };
}

app.get('/api/kingdom/view', (req, res) => {
  if (!KINGDOM_ENABLED) return res.status(503).json({ error: 'В разработке' });
  processKingdomMarches();
  const { userId } = req.query;
  if (!users[userId]) return res.status(404).json({ error: 'not found' });
  const payload = buildKingdomViewPayload(userId);
  res.json(payload);
});

app.get('/api/kingdom/stream', (req, res) => {
  if (!KINGDOM_ENABLED) return res.status(503).end();
  const { userId } = req.query;
  if (!users[userId]) return res.status(404).end();

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const push = () => {
    processKingdomMarches();
    const payload = buildKingdomViewPayload(userId);
    if (payload) res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  push();
  const timer = setInterval(push, 1500);
  req.on('close', () => clearInterval(timer));
});

app.post('/api/kingdom/collect', (req, res) => {
  if (!KINGDOM_ENABLED) return res.status(503).json({ error: 'В разработке' });
  processKingdomMarches();
  const { userId, nodeId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const node = kingdomWorld.nodes[nodeId];
  if (!node || node.type !== 'mine') return res.status(400).json({ error: 'not a mine' });
  if (node.ownerId !== userId) return res.status(400).json({ error: 'not your mine' });

  const amount = kingdomMineAccumulated(node);
  if (amount <= 0) return res.json({ amount: 0, user: publicState(user) });

  user.resources[node.resType] = (user.resources[node.resType] || 0) + amount;
  node.claimedAt = Date.now();
  saveDataToDisk();

  res.json({ amount, resType: node.resType, user: publicState(user) });
});

app.post('/api/kingdom/collect-all', (req, res) => {
  if (!KINGDOM_ENABLED) return res.status(503).json({ error: 'В разработке' });
  processKingdomMarches();
  const { userId } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });

  const collected = { gold: 0, wood: 0, stone: 0, iron: 0 };
  Object.values(kingdomWorld.nodes).forEach(node => {
    if (node.type !== 'mine' || node.ownerId !== userId) return;
    const amount = kingdomMineAccumulated(node);
    if (amount <= 0) return;
    user.resources[node.resType] = (user.resources[node.resType] || 0) + amount;
    collected[node.resType] = (collected[node.resType] || 0) + amount;
    node.claimedAt = Date.now();
  });

  const total = collected.gold + collected.wood + collected.stone + (collected.iron || 0);
  if (total > 0) saveDataToDisk();
  res.json({ collected, total, user: publicState(user) });
});

app.post('/api/kingdom/march', (req, res) => {
  if (!KINGDOM_ENABLED) return res.status(503).json({ error: 'В разработке' });
  processKingdomMarches();
  const { userId, toX, toY, heroUids = [] } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  ensureKingdomCamp(user);

  if (getUserActiveMarch(userId)) {
    return res.status(400).json({ error: 'Отряд уже в походе' });
  }

  const tx = Math.round(Number(toX));
  const ty = Math.round(Number(toY));
  if (!Number.isFinite(tx) || !Number.isFinite(ty) || tx < 0 || ty < 0 || tx >= KINGDOM_SIZE || ty >= KINGDOM_SIZE) {
    return res.status(400).json({ error: 'Клетка вне карты' });
  }

  if (kingdomTerrainBlocked(tx, ty)) {
    return res.status(400).json({ error: 'Нельзя идти на гору или реку' });
  }

  const fromX = user.kingdomCity.x;
  const fromY = user.kingdomCity.y;
  if (fromX === tx && fromY === ty) {
    return res.status(400).json({ error: 'Это ваш лагерь' });
  }

  const targetNode = findKingdomNodeAt(tx, ty);
  const uids = Array.isArray(heroUids) ? heroUids.slice(0, 3) : [];

  if (!targetNode) {
    return res.status(400).json({ error: 'Здесь нет шахты — выбери рудник' });
  }

  let purpose = 'move';
  if (targetNode.ownerId !== userId) {
    purpose = 'attack';
    if (!uids.length) return res.status(400).json({ error: 'Выбери героев для похода' });
    const team = user.heroes.filter(h => uids.includes(h.uid));
    if (!team.length) return res.status(400).json({ error: 'no heroes selected' });
  } else {
    return res.status(400).json({ error: 'Эта шахта уже ваша' });
  }

  const now = Date.now();
  const id = `m_${kingdomWorld.nextMarchId++}`;
  const travelMs = kingdomTravelMs(fromX, fromY, tx, ty);

  kingdomWorld.marches[id] = {
    id,
    userId,
    userName: user.firstName,
    guildTag: kingdomGuildTag(userId),
    fromX, fromY,
    toX: tx, toY: ty,
    heroUids: uids,
    purpose,
    departAt: now,
    arriveAt: now + travelMs,
  };

  res.json({
    march: publicKingdomMarch(kingdomWorld.marches[id], now),
    travelSec: Math.ceil(travelMs / 1000),
    user: publicState(user),
  });
});

app.post('/api/kingdom/goto', (req, res) => {
  if (!KINGDOM_ENABLED) return res.status(503).json({ error: 'В разработке' });
  const { userId, x, y } = req.body;
  const user = users[userId];
  if (!user) return res.status(404).json({ error: 'not found' });
  ensureKingdomCamp(user);
  const tx = Math.round(Number(x));
  const ty = Math.round(Number(y));
  if (!Number.isFinite(tx) || !Number.isFinite(ty) || tx < 0 || ty < 0 || tx >= KINGDOM_SIZE || ty >= KINGDOM_SIZE) {
    return res.status(400).json({ error: 'Клетка вне карты' });
  }
  res.json({ x: tx, y: ty, camp: user.kingdomCity });
});

app.use(monitoringMiddleware());

// JSON fallback для неизвестных /api/* — не отдаём HTML Express 404 на Vercel
app.use('/api', (req, res) => {
  res.status(404).json({
    ok: false,
    error: 'API route not found',
    path: req.originalUrl || req.url,
  });
});

const PORT = process.env.PORT || 3001;

// ── Загружаем сохранённый прогресс перед стартом сервера ──
const storageLabel = {
  kv: 'Upstash Redis / Vercel KV',
  file: 'game-data.json',
  'memory-only': 'только память (KV не настроен!)',
}[storage.getStorageMode()] || storage.getStorageMode();

function afterStorageReady() {
  Object.values(users).forEach((u) => ensureSolanaUser(u));
  if (KINGDOM_ENABLED) {
    rebuildKingdomMapIfNeeded();
    Object.values(users).forEach(u => ensureKingdomCamp(u));
  }
}

if (IS_VERCEL) {
  // Vercel serverless: без listen и без фоновых интервалов —
  // приложение экспортируется и вызывается функцией api/[...path].js.
  ensureDataLoaded().then(afterStorageReady);
  module.exports = app;
} else {
  // ── Автосохранение каждые 15 секунд, пока сервер работает ──
  setInterval(() => { saveDataToDisk(); }, 15000);
  if (KINGDOM_ENABLED) setInterval(processKingdomMarches, 2000);

  // ── Сохраняем прогресс перед остановкой сервера (Ctrl+C, перезапуск и т.д.) ──
  function gracefulShutdown() {
    console.log('\n💾  Сохраняем прогресс перед выходом…');
    saveDataToDisk()
      .finally(() => process.exit(0));
  }
  process.on('SIGINT',  gracefulShutdown);
  process.on('SIGTERM', gracefulShutdown);

  ensureDataLoaded().then(() => {
    afterStorageReady();
    app.listen(PORT, () => {
      console.log(`⚔️  Age of Blood — сервер запущен на порту ${PORT}`);
      console.log(`📦  Хранилище: in-memory + автосохранение в ${storageLabel}`);
    }).on('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        console.error(`\n❌  Порт ${PORT} уже занят — старый сервер всё ещё работает.`);
        console.error('   Останови его: Ctrl+C в том терминале, или выполни:');
        console.error(`   lsof -ti :${PORT} | xargs kill -9`);
        console.error('   Затем снова: node server.js\n');
      } else {
        console.error('❌  Ошибка запуска сервера:', err.message);
      }
      process.exit(1);
    });
  });
}
