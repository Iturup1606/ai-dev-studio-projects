/** Unified 30-day game season and authoritative seasonal reset. */

const { defaultMaterialsMap } = require('./craft-config');
const { defaultAccountExpertise } = require('./account-talents');
const { defaultStatLevels } = require('./hero-stats');

const GAME_SEASON_LENGTH_DAYS = 30;
const GAME_SEASON_LENGTH_MS = GAME_SEASON_LENGTH_DAYS * 24 * 60 * 60 * 1000;
// Старт отсчёта сезонов. Настраивается через env GAME_SEASON_EPOCH (ISO-дата),
// чтобы выравнивать запуск беты без правок кода. Дефолт — старт бета-теста
// (сезон gs0 идёт с этой даты +30 дней; Season Pass покажет «День 1/30»).
const GAME_SEASON_EPOCH = (() => {
  const raw = (process.env.GAME_SEASON_EPOCH || '').trim();
  const parsed = raw ? Date.parse(raw) : NaN;
  if (Number.isFinite(parsed)) return parsed;
  return Date.parse('2026-07-24T00:00:00Z');
})();
const BUILDING_IDS = [
  'kazarma', 'kuznitsa', 'akademiya', 'sokrovischnitsa', 'laboratoriya', 'arena',
  'gold_mine', 'sawmill', 'quarry', 'iron_mine',
  'shop', 'market',   // 1.4.1: здания карты города
];
// Смена сезона стирает только сезонную гонку: здания, мягкие ресурсы,
// пропуска (пассы) и соревновательный зачёт арены. Герои, исследования,
// материалы, экипировка, уровень лорда и ВСЕ алмазы (заработанные и
// купленные) переходят в новый сезон.
// Полный вайп остался отдельной админской операцией (hardResetUserForGameSeason).
const SEASON_RESET_POLICY = Object.freeze({
  preserved: [
    'heroes.roster', 'heroes.stars', 'heroLevels', 'heroSkills', 'heroStats',
    'research', 'territory', 'map', 'tower',
    'materials', 'equipment', 'backpack', 'lordLevel', 'accountTalents',
    'crystals', 'summonCards', 'cosmetics', 'vip', 'founder', 'wallet', 'purchaseHistory', 'guildMembership',
  ],
  reset: ['seasonPass', 'seasonPassClaims', 'seasonPoints', 'seasonWinsLosses',
    'arenaRatingSoftReset', 'buildings', 'castleLevel', 'softResources', 'prosperity'],
});

// Насколько рейтинг арены подтягивается к старту нового сезона: половина
// отрыва от базы. Полный сброс убил бы смысл ладдера, отсутствие сброса —
// заморозило бы топ.
const ARENA_RATING_SOFT_RESET = 0.5;
const SEASONAL_BACKUP_FIELDS = [
  'gameSeasonId', 'gameSeasonStartedAt', 'gameSeasonResetAt', 'resources', 'buildings', 'castleLevel',
  'research', 'territory', 'territorySlots', 'heroShards', 'towerFloor', 'pveTier', 'mapProgress',
  'constructionQueue', 'constructionQueue2', 'researchQueue', 'heroDust', 'bloodRubies', 'expertise',
  'amulets', 'materials', 'backpackItems', 'backpackSlots', 'equipmentInventory', 'equipmentRolls', 'forgeLevels',
  'equipmentInstances', 'equipped', 'craftBuffs', 'castleTreasury', 'castleInvestment', 'dustExchangeWeek',
  'materialShopLastAt', 'summonPity', 'lordLevel', 'lordXp', 'wins', 'losses',
  'claimedRankTiers', 'loginStreak', 'lastLoginDay', 'dailyClaimedToday', 'lastSpinAt', 'arenaEnergy',
  'dungeonEnergy', 'dungeonEnergyUpdatedAt', 'towerEnergy', 'towerEnergyUpdatedAt',
  'arenaRating', 'seasonId', 'seasonPoints', 'seasonRewardsClaimed',
  'seasonPremiumRewardsClaimed', 'seasonEliteRewardsClaimed', 'seasonPvpWins', 'seasonPvpLosses',
  'dailyQuests', 'econCrystalDay', 'economyTelemetry',
  'expedition', 'lastUpdate', 'updatedAt', 'heroes', 'seasonPass', 'mailbox',
  // 1.4.9: финал сезона обнуляется ролловером, кампания возвращения — только
  // полным вайпом (hardReset). Без них в бэкапе откат архива восстанавливал
  // протухшие состояния.
  'returningCampaign', 'seasonFinale',
];

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function buildSeasonResetPreview(user, now = Date.now()) {
  const nextSeason = currentGameSeason(now);
  return {
    fromSeasonId: user?.gameSeasonId || null,
    toSeasonId: nextSeason.seasonId,
    willReset: !!user?.gameSeasonId && user.gameSeasonId !== nextSeason.seasonId,
    policy: SEASON_RESET_POLICY,
    preserved: {
      heroes: (user?.heroes || []).map((hero) => ({ uid: hero.uid, templateId: hero.templateId, stars: hero.stars || 1 })),
      purchasedCrystals: Math.max(0, Math.floor(user?.purchasedCrystalsBalance || 0)),
      cosmetics: [...(user?.ownedCosmetics || [])],
      founderBadge: !!user?.founderBadge,
      vipProgress: Math.max(0, Math.floor(user?.lifetimeCrystalsPurchased || 0)),
      guildId: user?.guildId || null,
    },
    removedSummary: {
      gold: Math.max(0, Math.floor(user?.resources?.gold || 0)),
      wood: Math.max(0, Math.floor(user?.resources?.wood || 0)),
      stone: Math.max(0, Math.floor(user?.resources?.stone || 0)),
      iron: Math.max(0, Math.floor(user?.resources?.iron || 0)),
      buildingLevels: Object.values(user?.buildings || {}).reduce((sum, b) => sum + Math.max(0, (b?.level || 1) - 1), 0),
      castleLevel: Math.max(0, (user?.castleLevel || 1) - 1),
      pvpPoints: Math.max(0, Math.floor(user?.seasonPoints || 0)),
      arenaRatingLoss: Math.max(0, (Number(user?.arenaRating) || 1000)
        - Math.max(800, Math.round(1000 + ((Number(user?.arenaRating) || 1000) - 1000) * (1 - ARENA_RATING_SOFT_RESET)))),
      seasonPass: !!user?.seasonPass,
    },
    // Незавершённая стройка сгорает без возврата ресурсов — предупреждаем заранее.
    activeConstruction: !!(user?.constructionQueue || user?.constructionQueue2),
    // Активное исследование тоже сгорает (институт откатывается к 1 уровню).
    activeResearch: !!user?.researchQueue,
    generatedAt: now,
  };
}

function createSeasonArchive(user, now = Date.now()) {
  const progress = Object.fromEntries(SEASONAL_BACKUP_FIELDS.map((field) => [field, clone(user[field])]));
  const archive = {
    archiveId: `season_${user.gameSeasonId || 'legacy'}_${now}`,
    seasonId: user.gameSeasonId || null,
    createdAt: now,
    preview: buildSeasonResetPreview(user, now),
    progress,
  };
  if (!Array.isArray(user.seasonArchives)) user.seasonArchives = [];
  user.seasonArchives.unshift(archive);
  user.seasonArchives = user.seasonArchives.slice(0, 2);
  return archive;
}

function restoreSeasonArchive(user, archiveId, now = Date.now()) {
  const archive = (user?.seasonArchives || []).find((item) => item.archiveId === archiveId);
  if (!archive?.progress) return false;
  Object.assign(user, clone(archive.progress));
  // Восстанавливаем КОНТЕНТ архива, но в ТЕКУЩЕМ сезоне: если оставить
  // gameSeasonId/seasonId из бэкапа, следующий ensureUserGameSeason увидит
  // «устаревший» сезон и сделает повторный ролловер, затирая откат (а дедуп
  // архива не даст создать новый снапшот — восстановленное пропадёт бесследно).
  const season = currentGameSeason(now);
  user.gameSeasonId = season.seasonId;
  user.gameSeasonStartedAt = season.startAt;
  user.seasonId = season.seasonId;
  return true;
}

// Рантайм-override эпохи (кнопка «Start Beta Test» в админке). Персистится в
// maintenance-блоб и подгружается на старте сервера. null → берётся дефолт/env.
let epochOverride = null;
// Эпоха считается РАЗРЕШЕННОЙ только после чтения maintenance-блоба на старте
// (успешного — даже если betaStartAt там нет). До этого seasonId может
// считаться по неверной эпохе, и сезонный сброс прогресса (альянсы, профили)
// обязан ждать: холодный старт с недочитанным блобом уже вайпил казну и XP
// альянсов по кругу (прод 23–30.08, донаты 4.2кк и XP 250→0).
let epochResolved = false;
function markGameSeasonEpochResolved() { epochResolved = true; }
function isGameSeasonEpochResolved() { return epochResolved; }
function setGameSeasonEpoch(ts) {
  const n = Number(ts);
  epochOverride = Number.isFinite(n) && n > 0 ? n : null;
  return epochOverride;
}
function getGameSeasonEpoch() {
  return epochOverride != null ? epochOverride : GAME_SEASON_EPOCH;
}

function currentGameSeason(now = Date.now()) {
  const epoch = getGameSeasonEpoch();
  const index = Math.max(0, Math.floor((now - epoch) / GAME_SEASON_LENGTH_MS));
  const startAt = epoch + index * GAME_SEASON_LENGTH_MS;
  const endAt = startAt + GAME_SEASON_LENGTH_MS;
  return {
    seasonId: `gs${index}`,
    seasonIndex: index,
    startAt,
    endAt,
    totalDays: GAME_SEASON_LENGTH_DAYS,
    currentDay: Math.min(GAME_SEASON_LENGTH_DAYS, Math.floor((now - startAt) / 86400000) + 1),
    msRemaining: Math.max(0, endAt - now),
    resetPolicy: SEASON_RESET_POLICY,
  };
}

function resetHeroToSeasonStart(hero) {
  hero.level = 1;
  // Звёзды тоже уходят: сезон начинается с героев без вложений (постановка
  // владельца 2.0.22). Базовое значение — 1, от него считается звёздный
  // множитель (starStatMultiplier), а не 0: герой без единой звезды в игре
  // не существует. Потраченные на слияние дубликаты не возвращаются — они
  // сгорели в прошлом сезоне вместе с остальной прокачкой.
  hero.stars = 1;
  hero.hp = 1000;
  hero.healAt = 0;
  hero.expertise = { str: 0, int: 0, sta: 0, agi: 0, acc: 0 };
  hero.statLevels = defaultStatLevels();
  if (Array.isArray(hero.skills)) {
    hero.skills = hero.skills.map((skill) => ({ ...skill, level: 0 }));
  }
  // Снаряжение уходит вместе с инвентарём: ensureHeroGear и так вычистил бы
  // висячие ссылки (предметов в equipmentInventory больше нет), но снимать их
  // здесь ЯВНО обязательно — иначе прокачанный герой из _heroesSnapshot
  // вернулся бы одетым в предметы, которых у игрока уже не существует.
  hero.gear = {};
  return hero;
}

/**
 * ПОЛНЫЙ вайп профиля до состояния старта сезона. Больше НЕ вызывается
 * автоматически при смене сезона — только вручную из админки, с подтверждением.
 */
function hardResetUserForGameSeason(user, now = Date.now()) {
  const season = currentGameSeason(now);
  const previousSeasonId = user.gameSeasonId || null;
  const archive = createSeasonArchive(user, now);
  const paidCrystals = Math.max(0, Math.floor(user.purchasedCrystalsBalance || 0));

  user.resources = {
    gold: 12000,
    wood: 6000,
    stone: 4500,
    iron: 0,
    crystals: paidCrystals,
    summonCards: 0,
  };
  user.buildings = Object.fromEntries(BUILDING_IDS.map((id) => [id, { level: 1 }]));
  user.castleLevel = 1;
  // Витрина замка привязана к его уровню: слоты 3–6 открываются с 4/7/10/13.
  // Откатывая замок к первому, обязаны снять и выставленных героев — иначе в
  // профиле остаются записи для ЗАКРЫТЫХ слотов, лимит считает их все, и игрок
  // упирается в «можно выставить только N, сначала снимите одного», не видя на
  // экране, кого снимать (2.0.27, жалоба игрока AuroKai).
  user.displaySlots = {};
  user.research = {};
  user.territory = {};
  user.territorySlots = { gold: 2, wood: 2, stone: 2, iron: 2 };
  user.heroShards = {};
  user.towerFloor = 0;
  user.pveTier = 0;
  user.mapProgress = { forest: 0, desert: -1, winter: -1 };
  user.constructionQueue = null;
  user.constructionQueue2 = null;
  user.researchQueue = null;
  user.heroDust = 0;
  user.bloodRubies = 0;
  user.expertise = defaultAccountExpertise();
  user.amulets = {};
  user.materials = defaultMaterialsMap();
  user.backpackItems = {};
  user.backpackSlots = 40;
  user.equipmentInventory = [];
  user.equipmentRolls = {};
  user.equipmentInstances = {};
  user.equipped = {};
  // Уровни кузницы переживали даже полный вайп: поле было в архиве, но не в
  // сбросе. «Ковка сбрасывается тоже» — постановка владельца 2.0.22.
  user.forgeLevels = {};
  user.craftBuffs = [];
  user.castleTreasury = null;
  user.castleInvestment = null;
  user.dustExchangeWeek = '';
  user.materialShopLastAt = 0;
  user.summonPity = 0;
  user.lordLevel = 1;
  user.lordXp = 0;
  user.wins = 0;
  user.losses = 0;
  user.claimedRankTiers = [];
  user.loginStreak = 0;
  user.lastLoginDay = null;
  user.dailyClaimedToday = false;
  user.lastSpinAt = 0;
  user.arenaEnergy = 10;
  // arenaEnergyUpdatedAt не выставляем: legacy-поле старого реген-пула,
  // дневной пул арены (makeDailyPool) его не читает.
  user.dungeonEnergy = 12;
  user.dungeonEnergyUpdatedAt = now;
  user.towerEnergy = 12;
  user.towerEnergyUpdatedAt = now;
  user.arenaRating = 1000;
  user.seasonId = season.seasonId;
  user.seasonPoints = 0;
  user.seasonRewardsClaimed = [];
  user.seasonPremiumRewardsClaimed = [];
  user.seasonEliteRewardsClaimed = [];
  user.seasonPvpWins = 0;
  user.seasonPvpLosses = 0;
  user.dailyQuests = null;
  user.returningCampaign = null;
  user.seasonFinale = null;
  user.econCrystalDay = null;
  user.economyTelemetry = null;
  user.mailbox = (user.mailbox || []).filter((mail) => !Object.values(mail?.rewards || {}).some((amount) => Number(amount) > 0));
  user.expedition = null;
  user.lastUpdate = now;
  user.updatedAt = now;
  user.gameSeasonId = season.seasonId;
  user.gameSeasonStartedAt = season.startAt;
  user.gameSeasonResetAt = now;
  /**
   * Мифические герои НЕ переживают сезон (2.0.21, решение владельца: «после
   * сезона остаются только герои до легендарных, мифические у всех исчезают»).
   *
   * Мифик — вершина сезонной гонки, и перенос его в новый сезон делал бы старт
   * неравным: у одних отряд с нуля, у других готовая вершина. Легендарные и
   * ниже остаются — их игрок собирает заново каждый сезон, но не с пустыми
   * руками.
   *
   * Карты мификов в рюкзаке чистятся тем же правилом (backpackItems обнуляется
   * выше), поэтому воскресить героя слиянием после сброса нельзя.
   */
  const keptHeroes = (user.heroes || []).filter((h) => String(h?.rarity || '').toLowerCase() !== 'mythic');
  user.heroes = keptHeroes.map(resetHeroToSeasonStart);
  /**
   * СНИМОК РОСТЕРА — вот из-за чего вайп отменялся сам собой (2.0.23).
   *
   * hero-migration.js держит в `_heroesSnapshot` полную копию отряда (уровни,
   * звёзды, навыки, улучшения) как страховку от потери героев при миграциях, а
   * в `_heroesPeakCount` — сколько их было на пике. Вайп сносит мификов, отряд
   * становится меньше, и при следующем заходе recoverHeroRosterIfNeeded видит
   * «героев меньше 75% от пика» и возвращает ВЕСЬ старый состав — прокачанный
   * и вместе с мификами, которые сезон обязан удалять.
   *
   * Поэтому снимок обнуляем, а пик приравниваем к новому размеру ростера:
   * восстанавливать становится не из чего, а следующий snapshotHeroRoster
   * снимет уже сброшенный состав. Порядок важен — только ПОСЛЕ присвоения
   * user.heroes, иначе пик запишется от старого отряда.
   */
  delete user._heroesSnapshot;
  delete user._heroesSnapshotAt;
  user._heroesPeakCount = user.heroes.length;
  /**
   * МЕТКИ ПОВТОРНОЙ ВЫДАЧИ (2.0.25). Вайп обнуляет всё, что можно забрать
   * заново — dailyClaimedToday, dailyQuests, claimedRankTiers, списки наград
   * сезонного пропуска, lastSpinAt. А анти-повторные метки в
   * `user.security.claims` живут 90 дней и вайп их не трогал.
   *
   * Получалась глухая стена: клиент видит «награда не забрана» и показывает
   * кнопку, а сервер отвечает «Награда уже получена» — 400. Ровно это владелец
   * и описал как «награды за вход в игру не берутся», и в проде так же сыпались
   * отказы по season-pass, rank и quests: у всех у них общий механизм меток.
   *
   * Чистим ВСЁ, кроме привязанного к настоящим деньгам: покупки в магазине и
   * выдачу токенов повторять нельзя ни при каком сбросе.
   */
  // Список общий с anti-cheat/idempotency — там по нему же отсекаются метки
  // старше вайпа. Две копии разъехались бы, и «защищённый» тип оказался бы
  // защищён только в одном месте из двух.
  const { KEEP_CLAIM_TYPES } = require('./anti-cheat/idempotency');
  if (user.security && user.security.claims && typeof user.security.claims === 'object') {
    for (const key of Object.keys(user.security.claims)) {
      const type = String(key).split(':')[0];
      if (!KEEP_CLAIM_TYPES.includes(type)) delete user.security.claims[key];
    }
  }

  // История арены — часть «прохождения арены», которое сезон обнуляет
  // (рейтинг, очки и счёт побед сбрасываются выше). Без этого в новом сезоне
  // в журнале висели бы бои прошлого.
  user.pvpLog = [];
  // Игрок, у которого весь отряд был мифическим, не должен остаться без единого
  // бойца: пустая коллекция ломает бой, отряды и сам вход в игру.
  user.battleTeam = (user.battleTeam || []).filter((uid) => user.heroes.some((h) => h.uid === uid));
  user.activeSquad = (user.activeSquad || []).filter((uid) => user.heroes.some((h) => h.uid === uid));
  user.activeHeroId = user.heroes.some((h) => h.uid === user.activeHeroId)
    ? user.activeHeroId
    : (user.heroes[0]?.uid || null);

  return { reset: true, previousSeasonId, archiveId: archive.archiveId, ...season };
}

/**
 * Переход в новый сезон без потери прогресса: обнуляем пропуска и
 * соревновательный зачёт арены, всё остальное игрок забирает с собой.
 */
/**
 * Что осталось незабранным в пропуске и переживёт сезонный сброс.
 *
 * Мягкие ресурсы сознательно пропускаем: они обнуляются вместе с сезоном, и
 * письмо с ними было бы обходом сброса. Возвращаем null, если слать нечего.
 */
const SEASON_PASS_MAIL_KEEP = ['crystals', 'bloodRubies', 'summonCards', 'heroDust'];
function collectSeasonPassLeftovers(user) {
  if (!user?.seasonPass) return null;
  let pending;
  try {
    pending = require('./season-pass').pendingSeasonPassClaims(user);
  } catch {
    return null;
  }
  const out = {};
  for (const row of pending || []) {
    for (const [key, value] of Object.entries(row.reward || {})) {
      if (!SEASON_PASS_MAIL_KEEP.includes(key)) continue;
      const n = Number(value) || 0;
      if (n > 0) out[key] = (out[key] || 0) + n;
    }
  }
  return Object.keys(out).length ? out : null;
}

function rolloverUserSeason(user, now = Date.now()) {
  const season = currentGameSeason(now);
  const previousSeasonId = user.gameSeasonId || null;

  // 1.4.9: лёгкий архив ДО обнуления — раньше архив создавался только при
  // полном вайпе (hardReset), и откатить ошибочный авторолловер было нечем.
  // Повторный ролловер того же сезона (например, несохранённый GET на границе
  // сезона) архив не дублирует.
  const latestArchiveSeason = (user.seasonArchives || [])[0]?.seasonId || null;
  let archive = null;
  if (latestArchiveSeason !== previousSeasonId) {
    archive = createSeasonArchive(user, now);
  }

  // Сезон — гонка застройки: уровни зданий и мягкие ресурсы обнуляются,
  // очки процветания вместе с ними (они считаются ИЗ уровней). Герои,
  // экипировка, материалы и алмазы остаются у игрока.
  // Незавершённая стройка сгорает без возврата: ресурсы всё равно
  // сбрасываются к стартовым, возвращать их бессмысленно.
  user.buildings = Object.fromEntries(BUILDING_IDS.map((id) => [id, { level: 1 }]));
  user.castleLevel = 1;
  // Витрина замка привязана к его уровню: слоты 3–6 открываются с 4/7/10/13.
  // Откатывая замок к первому, обязаны снять и выставленных героев — иначе в
  // профиле остаются записи для ЗАКРЫТЫХ слотов, лимит считает их все, и игрок
  // упирается в «можно выставить только N, сначала снимите одного», не видя на
  // экране, кого снимать (2.0.27, жалоба игрока AuroKai).
  user.displaySlots = {};
  user.constructionQueue = null;
  user.constructionQueue2 = null;
  // Активная очередь исследований тоже сгорает: институт (akademiya) откатывается
  // к 1 уровню вместе с городом, переносить незавершённое исследование в новый
  // сезон бессмысленно. Завершённые тиры (user.research) НЕ сбрасываются —
  // чистится только сама очередь.
  user.researchQueue = null;
  // Алмазы НЕ сгорают: заработанные и купленные переходят в новый сезон
  // целиком (решение владельца). Сбрасываем только мягкие ресурсы.
  user.resources = {
    ...(user.resources || {}),
    gold: 12000,
    wood: 6000,
    stone: 4500,
    iron: 0,
  };

  // Незабранные награды пропуска уходят письмом (1.9.28, требование пакета:
  // «незабранные награды после сезона автоматически отправлять в почту»).
  //
  // ВАЖНО: шлём только то, что сезонный сброс переживает — рубины, алмазы,
  // карты, пыль, героев и экипировку. Мягкие ресурсы (золото/дерево/камень/
  // железо) в письмо не кладём: они всё равно обнуляются ниже, и письмо с ними
  // стало бы обходом сброса — ровно поэтому наградные письма при смене сезона
  // и удаляются.
  const passMail = collectSeasonPassLeftovers(user);

  // Пропуска: покупка и выданные награды действуют один сезон.
  user.seasonPass = null;
  user.seasonRewardsClaimed = [];
  user.seasonPremiumRewardsClaimed = [];
  user.seasonEliteRewardsClaimed = [];

  // Наградные письма с положительными наградами не переживают смену сезона —
  // иначе неклеймленные награды старого сезона обходят сброс ресурсов.
  // Тот же фильтр, что и в hardResetUserForGameSeason; новости без наград остаются.
  user.mailbox = (user.mailbox || []).filter((mail) => !Object.values(mail?.rewards || {}).some((amount) => Number(amount) > 0));

  // Письмо с незабранным кладём ПОСЛЕ чистки ящика: иначе фильтр выше, который
  // выбрасывает наградные письма прошлого сезона, снёс бы и его.
  if (passMail) {
    try {
      require('./mail-system').deliverRewardMail(user, {
        title: 'Награды сезонного пропуска',
        body: 'Незабранные награды прошлого сезона. Мягкие ресурсы в них не входят — они обнуляются вместе с сезоном.',
        rewards: passMail,
        source: 'season_pass_leftovers',
        now,
        expiresDays: 14,
      });
    } catch (e) {
      console.warn('⚠️  season pass leftovers mail:', e.message);
    }
  }

  /**
   * Арена обнуляется ПОЛНОСТЬЮ (2.0.21, решение владельца: «с начала сезона
   * сбрасываются все рейтинги, вся арена»).
   *
   * Раньше был мягкий сброс — рейтинг подтягивался к базе наполовину, и игрок
   * с 3000 начинал новый сезон с 2000 против чужой тысячи. Гонка за место
   * заканчивалась, не начавшись: догнать такой отрыв с нуля было нечем.
   *
   * Проверка на seasonId остаётся: если pvp-season уже перевёл игрока на этот
   * сезон, второй раз трогать нечего — сброс должен быть одноразовым.
   */
  if (user.seasonId !== season.seasonId) {
    user.arenaRating = 1000;
  }
  user.seasonPoints = 0;
  user.seasonPvpWins = 0;
  user.seasonPvpLosses = 0;
  // claimedRankTiers НЕ обнуляем: награды за ранг мощи — ОДНОРАЗОВЫЕ (решение
  // владельца). Анти-чит ключ `rank:tN` несезонный (живёт 90 дней), поэтому
  // обнуление списка давало баг: UI показывал сундуки доступными, клейм падал
  // с ALREADY_CLAIMED, а через 90 дней 465💎 забирались повторно.
  user.seasonFinale = null;
  user.seasonId = season.seasonId;

  user.gameSeasonId = season.seasonId;
  user.gameSeasonStartedAt = season.startAt;
  user.lastUpdate = now;
  user.updatedAt = now;

  return { reset: true, rollover: true, previousSeasonId, archiveId: archive?.archiveId || null, ...season };
}

function ensureUserGameSeason(user, now = Date.now()) {
  if (!user) return { reset: false, ...currentGameSeason(now) };
  const season = currentGameSeason(now);
  if (!user.gameSeasonId) {
    user.gameSeasonId = season.seasonId;
    user.gameSeasonStartedAt = season.startAt;
    return { reset: false, migrated: true, ...season };
  }
  if (user.gameSeasonId !== season.seasonId) {
    // Не ролловерим, пока эпоха не разрешена чтением maintenance-блоба (см.
    // комментарий у epochResolved): инстанс с недочитанным блобом считал
    // ЧУЖОЙ seasonId и сбрасывал игроку застройку/рейтинг/дневные задания,
    // а корректный инстанс потом повторял сброс — двойной вайп после деплоев
    // (симптомы BUG-4: weekly-шкалы и счётчики арены «обнуляются сами»).
    if (!isGameSeasonEpochResolved()) {
      console.warn('[game-season][rollover-deferred]', JSON.stringify({
        userId: user.id, have: user.gameSeasonId, want: season.seasonId,
      }));
      return { reset: false, deferred: true, ...season };
    }
    console.warn('[game-season][rollover]', JSON.stringify({
      userId: user.id, from: user.gameSeasonId, to: season.seasonId,
    }));
    return rolloverUserSeason(user, now);
  }
  return { reset: false, ...season };
}

// Бета-сброс игрока: сохраняем ВСЁ (герои, здания, прокачка, кристаллы,
// покупки), сбрасываем только рейтинг и мягкие ресурсы (как в сезонной
// политике). Кристаллы/премиум не трогаем.
const BETA_DEFAULT_RATING = 1000;
const BETA_START_RESOURCES = { gold: 1200 * 10, wood: 600 * 10, stone: 450 * 10, iron: 0 };
/**
 * Старт бета-теста: профиль откатывается ПОЛНОСТЬЮ, до состояния первого дня.
 *
 * Раньше здесь сбрасывались только рейтинг арены и мягкие ресурсы, а здания,
 * уровни героев, навыки, экспертиза, снаряжение, ковка, башня и данж
 * оставались как были — «новый» тест начинался с прокачанными аккаунтами, и
 * сравнивать баланс было не с чем. Теперь бета зовёт тот же полный вайп, что и
 * ручной сброс сезона (постановка владельца 2.0.22).
 *
 * Что переживает сброс, и почему именно это:
 *   • герои до легендарной включительно (мифики исчезают) — иначе старт неравный;
 *   • альянс и его состав — членство не является прогрессом игрока;
 *   • кристаллы, купленные за реальные деньги (purchasedCrystalsBalance) —
 *     оплаченное сбрасывать нельзя ни при каком тесте.
 * Всё остальное — включая уровни героев, их навыки и экспертизу — обнуляется.
 */
function resetUserForBeta(user, now = Date.now()) {
  if (!user) return null;
  const result = hardResetUserForGameSeason(user, now);
  // Бета стартует со своим запасом ресурсов — он щедрее обычного сезонного,
  // чтобы тестировать стройку, не упираясь в добычу с первого часа.
  user.arenaRating = BETA_DEFAULT_RATING;
  user.resources.gold = BETA_START_RESOURCES.gold;
  user.resources.wood = BETA_START_RESOURCES.wood;
  user.resources.stone = BETA_START_RESOURCES.stone;
  user.resources.iron = BETA_START_RESOURCES.iron;
  return result;
}

module.exports = {
  setGameSeasonEpoch,
  getGameSeasonEpoch,
  markGameSeasonEpochResolved,
  isGameSeasonEpochResolved,
  // Тестовый хук: вернуть флаг в исходное между кейсами.
  __setEpochResolvedForTests: (v) => { epochResolved = !!v; },
  resetUserForBeta,
  GAME_SEASON_LENGTH_DAYS,
  GAME_SEASON_LENGTH_MS,
  GAME_SEASON_EPOCH,
  SEASON_RESET_POLICY,
  currentGameSeason,
  buildSeasonResetPreview,
  createSeasonArchive,
  restoreSeasonArchive,
  ARENA_RATING_SOFT_RESET,
  resetHeroToSeasonStart,
  hardResetUserForGameSeason,
  // Совместимость: старое имя указывает на полный вайп (используется админкой).
  resetUserForGameSeason: hardResetUserForGameSeason,
  rolloverUserSeason,
  ensureUserGameSeason,
};
