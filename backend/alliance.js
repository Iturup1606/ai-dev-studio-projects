const glory = require('./glory');
const { publicRivalry } = require('./alliance-rivalry');
const { ECON_SCALE } = require('./economy');
const { parseBoundedInt } = require('./validation');
const { cleanChatText } = require('./social');
/**
 * Alliance system — extends legacy guild objects in-place.
 */
const {
  ALLIANCE_ROLES,
  ROLE_LABELS,
  CREATE_COST_CRYSTALS,
  CREATE_FREE_LORD_LEVEL,
  MAX_OFFICERS,
  VETERAN_DAYS,
  MAX_ALLIANCE_LEVEL,
  JOIN_MODES,
  GUILD_LANGUAGES,
  BUILDINGS,
  TECH_TREE,
  FORTRESS_TEMPLATES,
  FORT_SHIELD_MS,
  THRONE_CAPITALS_REQUIRED,
  SIEGE_ATTEMPTS_MAX,
  SIEGE_ATTEMPT_REGEN_MS,
  DEFENDER_KO_MS,
  CASTLE_HP_PER_POWER,
  DEFENDER_HP_PER_POWER,
  DEFENDER_HP_FLOOR,
  DEFENSE_BONUS_PER_DEFENDER,
  DEFENSE_BONUS_CAP,
  MAX_CASTLES_PER_ALLIANCE,
  DEFENSE_CHANGE_CD_MS,
  HELP_CLICK_SEC,
  HELP_DAILY_MAX,
  ALLIANCE_CHEST_TTL_MS,
  HELP_REQUEST_TTL_MS,
  GUILD_BOSS_DAILY_MAX,
  ACTIVITY_STARS_DAILY_MAX,
  ACTIVITY_WEEK_TARGET,
  ACTIVITY_CHEST_REWARDS,
  ACTIVITY_CHEST_TIERS,
  ALLIANCE_LEVEL_BENEFITS,
  levelBenefitsFor,
  XP_PER_SOFT_RESOURCE,
  XP_PER_CRYSTAL,
  XP_FROM_UPGRADE_PCT,
  allianceXpForContribution,
  allianceXpForLevel,
  maxMembersForAlliance,
  buildingUpgradeCost,
  techUpgradeCost,
  techResourceCost,
  SHIELD_SHAPES,
  EMBLEM_SYMBOLS,
  EMBLEM_COLORS,
} = require('./alliance-config');
const { currentGameSeason, isGameSeasonEpochResolved } = require('./game-season');

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function defaultBuildings() {
  return { council_hall: 1, barracks: 1, treasury: 1, academy: 1 };
}

function defaultEmblem(icon = '🛡️') {
  return { shield: 'kite', symbol: icon, color: '#8b1a1a' };
}

/**
 * Гербы пакета alliance-complete-pack (1.9.31): пять готовых рисунков и три
 * цветовых акцента. Прежняя модель (щит + символ + цвет) остаётся для старых
 * альянсов — новые поля art/tint просто добавляются сверху.
 */
const EMBLEM_ARTS = ['vanguard-blade', 'blood-raven', 'iron-crown', 'dragon-fang', 'blood-eye'];
// 1.9.35: палитра акцентов — серый, синий, зелёный, красный. Старые значения
// (violet/gold) остаются валидными, чтобы у существующих альянсов не слетел герб.
const EMBLEM_TINTS = ['steel', 'azure', 'jade', 'crimson', 'violet', 'gold'];

/**
 * Чистит присланный клиентом герб. Раньше createGuild клал объект как есть — в
 * профиль альянса попадало что угодно, включая чужую разметку.
 */
function sanitizeEmblem(raw, icon = '🛡️') {
  const base = defaultEmblem(icon);
  if (!raw || typeof raw !== 'object') return base;
  const out = { ...base };
  if (typeof raw.shield === 'string' && SHIELD_SHAPES.includes(raw.shield)) out.shield = raw.shield;
  if (typeof raw.symbol === 'string' && EMBLEM_SYMBOLS.includes(raw.symbol)) out.symbol = raw.symbol;
  if (typeof raw.color === 'string' && EMBLEM_COLORS.includes(raw.color)) out.color = raw.color;
  if (typeof raw.art === 'string' && EMBLEM_ARTS.includes(raw.art)) out.art = raw.art;
  if (typeof raw.tint === 'string' && EMBLEM_TINTS.includes(raw.tint)) out.tint = raw.tint;
  return out;
}

function createFortState(template, previous = null) {
  const sameFort = previous?.id === template.id;
  const maxHp = sameFort ? Math.max(template.baseHp, previous.garrisonMaxHp || template.baseHp) : template.baseHp;
  return {
    ...template,
    ownerAllianceId: sameFort ? (previous.ownerAllianceId || null) : null,
    rosterMaxHp: sameFort ? (previous.rosterMaxHp || null) : null,
    garrisonHp: sameFort ? Math.min(maxHp, Math.max(0, previous.garrisonHp ?? maxHp)) : maxHp,
    garrisonMaxHp: maxHp,
    shieldEndsAt: sameFort ? (previous.shieldEndsAt || null) : null,
    siegeStartedAt: sameFort ? (previous.siegeStartedAt || null) : null,
    assaultCount: sameFort ? (previous.assaultCount || 0) : 0,
    contributions: sameFort ? (previous.contributions || {}) : {},
    lastSuccessfulAllianceId: sameFort ? (previous.lastSuccessfulAllianceId || null) : null,
    lastCapture: sameFort ? (previous.lastCapture || null) : null,
    defense: sameFort && Array.isArray(previous.defense) ? previous.defense : [],
    // КД смены гарнизона (1.8.0) — переживает перезагрузку мира из blob'а.
    defenseChangedAt: sameFort ? (previous.defenseChangedAt || null) : null,
    // Siege v2: пул попыток осады по игрокам { [userId]: { count, regenAt } }
    attackerAttempts: sameFort ? (previous.attackerAttempts || {}) : {},
    // Идемпотентность CAS-retry по requestId (см. startFortAttack/applyFortDamage)
    processedSiege: sameFort ? (previous.processedSiege || {}) : {},
    processedDamage: sameFort ? (previous.processedDamage || {}) : {},
  };
}

// HP замка = базаТира + Σ(мощь членов владельца) × K. Нейтральный — база тира.
function fortMaxHpFromPower(baseHp, ownerTotalPower = 0) {
  return Math.round(baseHp + Math.max(0, ownerTotalPower) * CASTLE_HP_PER_POWER);
}

// Персональный HP защитника — чтобы не снять с одного боя.
function defenderMaxHpFromPower(power = 0) {
  return Math.max(DEFENDER_HP_FLOOR, Math.round(power * DEFENDER_HP_PER_POWER));
}

// Пул попыток осады: восполнение +1 каждые SIEGE_ATTEMPT_REGEN_MS до максимума.
function siegeAttemptsFor(fort, userId, now = Date.now()) {
  const rec = fort.attackerAttempts?.[userId];
  if (!rec) return { remaining: SIEGE_ATTEMPTS_MAX, nextAt: null };
  let count = rec.count ?? SIEGE_ATTEMPTS_MAX;
  let regenAt = rec.regenAt || now;
  while (count < SIEGE_ATTEMPTS_MAX && now >= regenAt) {
    count += 1;
    regenAt += SIEGE_ATTEMPT_REGEN_MS;
  }
  count = Math.min(SIEGE_ATTEMPTS_MAX, count);
  const nextAt = count < SIEGE_ATTEMPTS_MAX ? regenAt : null;
  return { remaining: count, nextAt };
}

// Списать одну попытку осады. Возвращает { ok, remaining, nextAt }.
function spendSiegeAttempt(fort, userId, now = Date.now()) {
  if (!fort.attackerAttempts) fort.attackerAttempts = {};
  const { remaining, nextAt } = siegeAttemptsFor(fort, userId, now);
  if (remaining <= 0) return { ok: false, nextAt };
  const newCount = remaining - 1;
  // Полный пул → запускаем таймер от now; иначе продолжаем текущий отсчёт.
  const regenAt = nextAt || (now + SIEGE_ATTEMPT_REGEN_MS);
  fort.attackerAttempts[userId] = { count: newCount, regenAt };
  return { ok: true, remaining: newCount, nextAt: regenAt };
}

// Число активных защитников (в строю, не выбитых) и бонус защиты.
function activeDefenderCount(fort, now = Date.now()) {
  return (fort.defense || []).filter((s) => s.userId && (s.availableAt || 0) <= now && (s.hp == null || s.hp > 0)).length;
}
function defenseBonusFor(fort, now = Date.now()) {
  return Math.min(DEFENSE_BONUS_CAP, activeDefenderCount(fort, now) * DEFENSE_BONUS_PER_DEFENDER);
}

function initAllianceWorld() {
  return {
    seasonId: currentGameSeason().seasonId,
    forts: FORTRESS_TEMPLATES.map((f) => createFortState(f)),
    updatedAt: Date.now(),
  };
}

let allianceWorld = initAllianceWorld();

function getAllianceWorld() {
  return allianceWorld;
}

function loadAllianceWorld(blob) {
  if (blob?.forts?.length) {
    allianceWorld = {
      ...blob,
      forts: FORTRESS_TEMPLATES.map((template) => createFortState(
        template,
        blob.forts.find((fort) => fort.id === template.id),
      )),
      updatedAt: Date.now(),
    };
  } else allianceWorld = initAllianceWorld();
  ensureAllianceWorldSeason();
  // Лечим унаследованные нарушения лимита владения (копии из KV, собранные
  // merge до появления пост-обработки): 3 обычных замка у одного альянса.
  enforceWorldHoldingsCaps(allianceWorld);
  // Загруженное из blob'а — синхронно с ним по определению (гейт «грязного»
  // мира в syncAllianceWorldFromRemote опирается на эту отметку).
  markAllianceWorldSynced();
}

function exportAllianceWorld() {
  return allianceWorld;
}

/**
 * Синхронизация мира осад с blob'ом (аудит 30.08: «замороженная копия
 * клобберит живой мир»).
 *
 * Мир — module-level и раньше загружался из blob'а ТОЛЬКО на cold start, а
 * экспортировался в КАЖДЫЙ saveDataToDisk: тёплый инстанс нёс копию часовой
 * давности, и при CAS-конфликте merge откатывал чужие захваты фортов и
 * потраченные попытки осады. Теперь refreshGuildsBlob вливает свежий мир
 * через syncAllianceWorldFromRemote — но только если локальный НЕ «грязный»
 * (нет мутаций после последней синхронной записи): грязный мир сольётся на
 * сохранении (mergeAllianceWorld в storage.js), а refresh его не оборвёт.
 */
let allianceWorldSyncedJson = null;
function allianceWorldJson() {
  const { updatedAt, ...rest } = allianceWorld || {};
  return JSON.stringify(rest);
}
function markAllianceWorldSynced() { allianceWorldSyncedJson = allianceWorldJson(); }
function isAllianceWorldDirty() {
  return allianceWorldSyncedJson !== null && allianceWorldJson() !== allianceWorldSyncedJson;
}
function syncAllianceWorldFromRemote(blob) {
  if (!blob || typeof blob !== 'object') return false;
  if (isAllianceWorldDirty()) return false; // несохранённые мутации — не затираем
  loadAllianceWorld(blob);
  return true;
}

function ensureUserAllianceFields(user) {
  if (!user.allianceHelpStats) user.allianceHelpStats = { dailyDate: '', clicks: 0 };
  // 1.6.0: звёзды активности — dayKey/stars (0..3) по дню, weekStars по неделе.
  if (!user.allianceActivity) {
    user.allianceActivity = { dayKey: '', stars: 0, kinds: {}, weekKey: '', weekStars: 0, lastSeenAt: 0 };
  }
}

// ── Звёзды активности (1.6.0) ──
function activityDayKey(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

// ISO-неделя как ключ (YYYY-Www) — общий сундук клеймится раз за неделю.
function activityWeekKey(now = Date.now()) {
  const d = new Date(now);
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d - yearStart) / MS_PER_DAY + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

// Конец ISO-недели (следующий понедельник 00:00 UTC) — TTL недельного
// сундука активности: он живёт до конца недели, а не стандартные сутки.
function activityWeekEndAt(now = Date.now()) {
  const d = new Date(now);
  d.setUTCHours(0, 0, 0, 0);
  const dow = d.getUTCDay() || 7; // пн=1 … вс=7
  d.setUTCDate(d.getUTCDate() + (8 - dow));
  return d.getTime();
}

function ensureGuildActivity(guild, now = Date.now()) {
  const weekKey = activityWeekKey(now);
  if (!guild.activity || typeof guild.activity !== 'object') {
    guild.activity = { weekKey, stars: 0, target: ACTIVITY_WEEK_TARGET, chestClaimedWeek: '', chestsClaimed: [] };
  }
  if (guild.activity.weekKey !== weekKey) {
    // Новая неделя — счётчик и журнал сундуков обнуляются, факт клейма прошлой
    // недели сохраняется (chestClaimedWeek — обратная совместимость).
    guild.activity.weekKey = weekKey;
    guild.activity.stars = 0;
    guild.activity.chestsClaimed = [];
  }
  if (!guild.activity.target) guild.activity.target = ACTIVITY_WEEK_TARGET;
  // 1.9.22: три сундука вместо одного. У альянсов, живших со старой схемой,
  // журнала ещё нет — если финальный сундук этой недели уже был забран,
  // считаем закрытыми все пороги, иначе игрок забрал бы награду дважды.
  if (!Array.isArray(guild.activity.chestsClaimed)) {
    guild.activity.chestsClaimed = guild.activity.chestClaimedWeek === weekKey
      ? ACTIVITY_CHEST_TIERS.map((t) => t.id)
      : [];
  }
  return guild.activity;
}

/** Пороги недельной шкалы с абсолютными значениями звёзд. */
function activityChestTiers(activity) {
  const target = activity?.target || ACTIVITY_WEEK_TARGET;
  return ACTIVITY_CHEST_TIERS.map((tier) => ({
    id: tier.id,
    icon: tier.icon,
    need: Math.max(1, Math.round(target * tier.share)),
    rewards: { ...tier.rewards },
  }));
}

// «Был онлайн» — lastSeenAt для списка активности. Вызывается из applyPassiveIncome.
function touchAllianceActivity(user, now = Date.now()) {
  if (!user) return;
  ensureUserAllianceFields(user);
  user.allianceActivity.lastSeenAt = now;
}

// Начислить звезду активности за вид действия: 'battle' | 'boss' | 'social'.
// Одна звезда на вид в день, всего ≤ ACTIVITY_STARS_DAILY_MAX (3) в день.
// guild может быть null (игрок без альянса — просто отметка в профиле).
// sharedApplied (CAS-retry): общий счётчик guild.activity уже получил звезду
// первой попыткой — повторяем только user-side часть.
function awardActivityStar(user, guild, kind, { sharedApplied = false, now = Date.now() } = {}) {
  if (!user) return false;
  ensureUserAllianceFields(user);
  const act = user.allianceActivity;
  const dayKey = activityDayKey(now);
  const weekKey = activityWeekKey(now);
  if (act.dayKey !== dayKey) {
    act.dayKey = dayKey;
    act.stars = 0;
    act.kinds = {};
  }
  if (act.weekKey !== weekKey) {
    act.weekKey = weekKey;
    act.weekStars = 0;
  }
  act.lastSeenAt = now;
  if (act.kinds[kind]) return false; // вид уже засчитан сегодня
  if (act.stars >= ACTIVITY_STARS_DAILY_MAX) return false;
  act.kinds[kind] = true;
  act.stars = Math.min(ACTIVITY_STARS_DAILY_MAX, act.stars + 1);
  act.weekStars += 1;
  if (guild && !sharedApplied) {
    const ga = ensureGuildActivity(guild, now);
    ga.stars += 1;
  }
  return true;
}

/**
 * Блок «Сегодня» на обзоре альянса (1.9.22): три дневных счётчика.
 *
 * Ничего нового не считаем — берём то, что уже ограничивает игрока: дневной
 * пул арены, попытки по боссу альянса и клики помощи. Так цифра на экране не
 * может разойтись с реальным лимитом.
 *
 * @param {object} user профиль игрока
 * @param {object} opts.arenaLeft осталось боёв арены (дневной пул)
 * @param {object} opts.arenaMax размер дневного пула арены
 * @param {object} opts.bossAttacksLeft осталось атак по боссу альянса
 */
function todayActivityFor(user, { arenaLeft = 0, arenaMax = 0, bossAttacksLeft = 0, now = Date.now() } = {}) {
  ensureUserAllianceFields(user);
  const dayKey = activityDayKey(now);
  const help = user.allianceHelpStats || {};
  const helpUsed = help.dailyDate === dayKey ? (help.clicks || 0) : 0;
  const act = user.allianceActivity;
  return {
    arena: { used: Math.max(0, arenaMax - arenaLeft), max: arenaMax },
    boss: { used: Math.max(0, GUILD_BOSS_DAILY_MAX - bossAttacksLeft), max: GUILD_BOSS_DAILY_MAX },
    help: { used: helpUsed, max: HELP_DAILY_MAX },
    // Звёзды за сегодня — та же шкала, что кормит недельную активность.
    stars: { used: act && act.dayKey === dayKey ? (act.stars || 0) : 0, max: ACTIVITY_STARS_DAILY_MAX },
  };
}

// Клейм недельного сундука активности — офицеры и Магистр, один раз за неделю.
// Сундук падает в общие сундуки альянса (забирает каждый член сам) и живёт
// до конца недели (см. spawnAllianceChest), а не стандартные сутки.
function claimActivityChest(guild, userId, { sharedApplied = false, tierId = null } = {}) {
  ensureAllianceGuild(guild);
  const ga = ensureGuildActivity(guild);
  if (!canManageAlliance(guild, userId)) return { ok: false, error: 'Только офицеры и Магистр', code: 'ACTIVITY_NOT_MANAGER' };

  const tiers = activityChestTiers(ga);
  // Без явного порога забираем самый старший ДОСТУПНЫЙ и ещё не забранный —
  // так старый клиент (кнопка без параметра) продолжает работать.
  const tier = tierId
    ? tiers.find((x) => x.id === tierId)
    : [...tiers].reverse().find((x) => (ga.stars || 0) >= x.need && !ga.chestsClaimed.includes(x.id));
  if (!tier) return { ok: false, error: 'Нечего забирать', code: 'ACTIVITY_NOT_READY' };
  if ((ga.stars || 0) < tier.need) return { ok: false, error: 'Не хватает звёзд активности', code: 'ACTIVITY_NOT_READY' };
  if (ga.chestsClaimed.includes(tier.id)) return { ok: false, error: 'Этот сундук уже получен', code: 'ACTIVITY_CLAIMED' };

  if (!sharedApplied) {
    // Журнал помечаем ДО выдачи — повтор запроса второй сундук не выдаст.
    ga.chestsClaimed.push(tier.id);
    if (tier.id === ACTIVITY_CHEST_TIERS[ACTIVITY_CHEST_TIERS.length - 1].id) {
      ga.chestClaimedWeek = ga.weekKey; // старое поле: «финальный сундук недели взят»
    }
    const chest = spawnAllianceChest(guild, `activity_week_${tier.id}`, { ...tier.rewards });
    return { ok: true, chestId: chest.id, tierId: tier.id, weekKey: ga.weekKey };
  }
  return { ok: true, tierId: tier.id, weekKey: ga.weekKey };
}

function ensureAllianceWorldSeason() {
  const seasonId = currentGameSeason().seasonId;
  if (allianceWorld.seasonId !== seasonId) {
    // Пересоздание мира — тот же сезонный сброс: ждём разрешения эпохи
    // (см. ensureAllianceGuild), иначе холодный старт с недочитанным
    // maintenance-блобом пересоздавал мир по неверному сезону.
    if (!isGameSeasonEpochResolved()) {
      console.warn('[alliance][world-reset-deferred]', JSON.stringify({
        have: allianceWorld.seasonId || null, want: seasonId, reason: 'epoch-not-resolved',
      }));
      return allianceWorld;
    }
    allianceWorld = initAllianceWorld();
  }
  return allianceWorld;
}

function resetAllianceProgress(guild, seasonId) {
  // Вайп обязан быть ВИДЕН: до 30.08 он молчал, и сгоревшие донаты/XP
  // находили по жалобам игроков, а не по логам.
  console.warn('[alliance][season-reset]', JSON.stringify({
    guildId: guild.id, from: guild.allianceSeasonId || null, to: seasonId,
    level: guild.level, gloryXp: guild.gloryXp, treasury: { ...(guild.treasury || {}) },
  }));
  guild.level = 1;
  guild.gloryXp = 0;
  guild.buildings = defaultBuildings();
  guild.tech = {};
  guild.treasury = { gold: 0, wood: 0, stone: 0, iron: 0 };
  guild.helpRequests = [];
  guild.chests = [];
  guild.activeWar = null;
  guild.warHistory = [];
  guild.activity = { weekKey: activityWeekKey(), stars: 0, target: ACTIVITY_WEEK_TARGET, chestClaimedWeek: '' };
  // Рейд-босс сезоном НЕ трогается вообще: у него собственный 7-дневный цикл
  // (refreshRaidBoss в routes/guild.js сам спавнит/понижает/платит частичную
  // выплату при смене цикла). Раньше здесь стоял стаб { level: 1 } — при
  // слиянии blob'ов он затирал убитый прогресс (кейс Dominion, 13.3M сгорели
  // при ролловере 23.08), а удаление вместо стаба приводило к миганию босса:
  // любой инстанс с рассинхроном seasonId (эпоха беты из maintenance-блоба
  // грузится на старте и при сбое молча отсутствует) пересбрасывал сезон и
  // убивал живого босса снова и снова.
  guild._fortIncomeLastTick = Date.now();
  for (const stats of Object.values(guild.memberStats || {})) {
    stats.gloryDonated = 0;
    stats.gloryEarned = 0;
  }
  guild.allianceSeasonId = seasonId;
}

function ensureAllianceGuild(guild) {
  if (!guild) return guild;
  ensureAllianceWorldSeason();
  const seasonId = currentGameSeason().seasonId;
  if (guild._allianceV2) {
    if (guild.allianceSeasonId !== seasonId) {
      // Не вайпаем прогресс, пока эпоха сезона не разрешена: холодный старт,
      // применявший ensureAllianceGuild ДО чтения maintenance-блоба (или при
      // его недоступности), считал seasonId по дефолтной эпохе и обнулял
      // казну и XP альянса на каждом поднятии инстанса (прод: донаты 4.2кк,
      // XP 250/528 → 0/528). Отложенный сброс безопасен: гильдия просто
      // дождётся следующего обращения на разрешённой эпохе.
      if (isGameSeasonEpochResolved()) {
        resetAllianceProgress(guild, seasonId);
      } else {
        console.warn('[alliance][season-reset-deferred]', JSON.stringify({
          guildId: guild.id, have: guild.allianceSeasonId || null, want: seasonId,
          reason: 'epoch-not-resolved',
        }));
      }
    }
    // 1.6.0: ленивые поля для уже существующих v2-гильдий.
    guild.kicked = guild.kicked || {};
    ensureGuildActivity(guild);
    return guild;
  }

  guild.tag = guild.tag || guild.name?.slice(0, 3).toUpperCase().replace(/[^A-ZА-Я0-9]/gi, 'X') || 'AOB';
  guild.emblem = guild.emblem || defaultEmblem(guild.icon);
  guild.joinMode = guild.joinMode || JOIN_MODES.OPEN;
  guild.minLordLevel = guild.minLordLevel ?? 1;
  guild.level = guild.level || 1;
  guild.gloryXp = guild.gloryXp || 0;
  guild.buildings = guild.buildings || defaultBuildings();
  guild.tech = guild.tech || {};
  guild.memberRoles = guild.memberRoles || {};
  guild.memberStats = guild.memberStats || {};
  guild.applications = guild.applications || [];
  guild.treasury = guild.treasury || { gold: 0, wood: 0, stone: 0, iron: 0 };
  guild.helpRequests = guild.helpRequests || [];
  guild.chests = guild.chests || [];
  guild.chat = guild.chat || [];
  guild.activeWar = guild.activeWar || null;
  guild.warHistory = guild.warHistory || [];
  // 1.6.0: tombstone исключённых — self-heal ростера не воскрешает кикнутых.
  guild.kicked = guild.kicked || {};
  ensureGuildActivity(guild);

  guild.memberRoles[guild.ownerId] = ALLIANCE_ROLES.MAGISTER;
  for (const uid of guild.members || []) {
    guild.memberStats[uid] = guild.memberStats[uid] || {
      gloryDonated: 0,
      gloryEarned: 0,
      joinedAt: guild.createdAt || Date.now(),
    };
    if (!guild.memberRoles[uid]) {
      guild.memberRoles[uid] = ALLIANCE_ROLES.RECRUIT;
    }
  }

  guild._allianceV2 = true;
  guild.allianceSeasonId = guild.allianceSeasonId || seasonId;
  return guild;
}

function getMemberRole(guild, userId) {
  if (!guild) return null;
  if (guild.ownerId === userId) return ALLIANCE_ROLES.MAGISTER;
  return guild.memberRoles?.[userId] || ALLIANCE_ROLES.RECRUIT;
}

function canManageAlliance(guild, userId) {
  const r = getMemberRole(guild, userId);
  return r === ALLIANCE_ROLES.MAGISTER || r === ALLIANCE_ROLES.OFFICER;
}

/**
 * Объявление альянса (1.9.22, пакет alliance-ui-pack-v1).
 *
 * Показывается двумя экранами сразу — блоком на «Обзоре» и закреплённой
 * плашкой над чатом, поэтому текст один и живёт в гильдии, а не в сообщениях
 * чата: закреплённое сообщение не должно теряться при обрезке истории (чат
 * режется до последних 100 записей).
 *
 * Ставит офицер или Магистр. Пустая строка снимает объявление.
 */
const ANNOUNCEMENT_MAX_LEN = 240;

function setAllianceAnnouncement(guild, userId, text) {
  ensureAllianceGuild(guild);
  if (!canManageAlliance(guild, userId)) {
    return { ok: false, error: 'Только офицеры и Магистр', code: 'ANNOUNCE_NOT_MANAGER' };
  }
  const raw = typeof text === 'string' ? text.trim().slice(0, ANNOUNCEMENT_MAX_LEN) : '';
  if (!raw) {
    guild.announcement = null;
    return { ok: true, announcement: null };
  }
  guild.announcement = { text: raw, authorId: userId, updatedAt: Date.now() };
  return { ok: true, announcement: { ...guild.announcement } };
}

function isMagister(guild, userId) {
  return getMemberRole(guild, userId) === ALLIANCE_ROLES.MAGISTER;
}

function officerCount(guild) {
  return Object.values(guild.memberRoles || {}).filter((r) => r === ALLIANCE_ROLES.OFFICER).length;
}

function refreshVeterans(guild) {
  const now = Date.now();
  for (const uid of guild.members || []) {
    if (getMemberRole(guild, uid) === ALLIANCE_ROLES.MAGISTER) continue;
    if (getMemberRole(guild, uid) === ALLIANCE_ROLES.OFFICER) continue;
    const stats = guild.memberStats?.[uid];
    const joinedAt = stats?.joinedAt || guild.createdAt || now;
    if (now - joinedAt >= VETERAN_DAYS * MS_PER_DAY) {
      guild.memberRoles[uid] = ALLIANCE_ROLES.VETERAN;
    }
  }
}

/**
 * Потолок боевого буста альянса, % (2.0.15, решение владельца).
 *
 * Слагаемых четыре — казармы, военная технология, форты и уровень альянса — и
 * потолка у суммы не было: развитый альянс мог набрать столько, что состав
 * отряда переставал решать. Теперь сумма ограничена, и её видно в интерфейсе.
 */
const ALLIANCE_COMBAT_BONUS_CAP = 30;

function allianceCombatBonus(guild) {
  const barracks = guild.buildings?.barracks || 1;
  const warTech = (guild.tech?.war_drill || 0) * 2;
  const fortBonus = countFortCombatBonus(guild.id);
  // 1.6.0: бонус уровня альянса (ALLIANCE_LEVEL_BENEFITS).
  const levelBonus = levelBenefitsFor(guild.level).combatPct;
  const raw = (barracks - 1) * 1.5 + warTech + fortBonus + levelBonus;
  return Math.min(ALLIANCE_COMBAT_BONUS_CAP, raw);
}

function countFortCombatBonus(allianceId) {
  if (!allianceId) return 0;
  let bonus = 0;
  for (const f of allianceWorld.forts) {
    if (f.ownerAllianceId === allianceId && f.bonus?.combatPct) bonus += f.bonus.combatPct;
  }
  return bonus;
}

function allianceTechBonuses(guild) {
  const tech = guild.tech || {};
  const out = { combatPct: 0, incomePct: 0, buildDiscountPct: 0, gloryGainPct: 0, warPointsPct: 0 };
  for (const t of TECH_TREE) {
    const lvl = tech[t.id] || 0;
    if (!lvl) continue;
    out[t.effect] = (out[t.effect] || 0) + t.perLevel * lvl;
  }
  return out;
}

// Суммарный % бонуса к пассивному доходу членов: тех harvest_rite + уровень
// альянса (1.6.0 — раньше incomePct ни на что не влиял).
function allianceIncomeBonusPct(guild) {
  if (!guild) return 0;
  const tech = allianceTechBonuses(guild);
  return (tech.incomePct || 0) + levelBenefitsFor(guild.level).incomePct;
}

// Единый множитель дохода члена альянса: 1 + incomePct/100. Единственная
// точка, через которую альянс-бонус попадает в calcIncome (здания) и в
// добычу территорий — экран и начисление считают одинаково.
// Чистый читатель: ensureAllianceGuild здесь НЕ зовём — read-пути
// (publicState/incomePerSec) не должны мутировать guild blob и триггерить
// сезонный reset на каждом чтении профиля (AGENTS.md §19/§20).
// Гильдии нет в памяти инстанса / игрок без гильдии → 1.0, без исключений
// (AGENTS.md §18: деградация, а не падение).
function allianceIncomeMultFor(user, guilds) {
  const guild = user?.guildId ? guilds?.[user.guildId] : null;
  if (!guild) return 1;
  return 1 + allianceIncomeBonusPct(guild) / 100;
}

function addAllianceXp(guild, amount) {
  if (!amount || amount <= 0) return { leveled: false };
  guild.gloryXp = (guild.gloryXp || 0) + amount;
  let leveled = false;
  while (guild.level < MAX_ALLIANCE_LEVEL) {
    const need = allianceXpForLevel(guild.level + 1);
    if (guild.gloryXp < need) break;
    guild.gloryXp -= need;
    guild.level += 1;
    leveled = true;
  }
  return { leveled, level: guild.level };
}

// ── Идемпотентность shared-мутаций guild blob при CAS-retry ──
// withConflictRetry при STORAGE_CONFLICT перечитывает только профиль игрока:
// его мутации откатываются, а мутации общего guild blob (in-memory) — нет,
// и повтор op зачислял донат/war-очки/урон форта дважды. Помечаем общую
// часть операции requestId в самом blob (по образцу request-replay.js):
// при повторе op применяет только user-side мутации.
const GUILD_PROCESSED_TTL_MS = 24 * 60 * 60 * 1000;
const GUILD_PROCESSED_MAX = 200;

function pruneGuildProcessed(map, now = Date.now()) {
  if (!map || typeof map !== 'object') return;
  for (const [k, v] of Object.entries(map)) {
    if (!v || typeof v !== 'object' || !v.at || now - v.at > GUILD_PROCESSED_TTL_MS) delete map[k];
  }
  const keys = Object.keys(map);
  if (keys.length <= GUILD_PROCESSED_MAX) return;
  keys.sort((a, b) => (map[a].at || 0) - (map[b].at || 0));
  for (const k of keys.slice(0, keys.length - GUILD_PROCESSED_MAX)) delete map[k];
}

/** Запись об уже обработанном requestId или null. */
function readGuildProcessed(guild, requestId) {
  if (!guild || !requestId) return null;
  pruneGuildProcessed(guild.processedRequests);
  const rec = guild.processedRequests?.[requestId];
  return rec && typeof rec === 'object' ? rec : null;
}

/** Пометить requestId как применённый к blob (вызывать ДО saveDataToDisk). */
function markGuildProcessed(guild, requestId, data = {}) {
  if (!guild || !requestId) return;
  if (!guild.processedRequests || typeof guild.processedRequests !== 'object') guild.processedRequests = {};
  guild.processedRequests[requestId] = { at: Date.now(), ...data };
  pruneGuildProcessed(guild.processedRequests);
}

/**
 * Отметить активность игрока в альянсе (1.9.32).
 *
 * Раньше эта же функция начисляла «славу прокачки» — отдельную валюту, которую
 * игрок жертвовал альянсу на уровень. Владелец её убрал: улучшения теперь
 * оплачиваются казной, а уровень двигают вклады. Осталось то, ради чего функция
 * и звалась из боёв, — звезда недельной активности.
 */
/**
 * Очки вклада за действие. 1.9.40: вклад участника за неделю виден всему
 * альянсу — пока он не виден, тянут одни и те же люди, а остальные не знают,
 * что отстают.
 */
const CONTRIBUTION_POINTS = { boss_hit: 25, war_battle: 20, fort: 15, donate: 10, battle: 5 };

function awardAllianceActivity(user, source, guilds, userGuildId, { sharedApplied = false } = {}) {
  if (!user) return 0;
  ensureUserAllianceFields(user);
  const guild = userGuildId && guilds?.[userGuildId] ? ensureAllianceGuild(guilds[userGuildId]) : null;
  const starKind = source === 'boss_hit' ? 'boss' : (source === 'daily_quest' ? null : 'battle');
  if (starKind) awardActivityStar(user, guild, starKind, { sharedApplied });
  // Вклад пишем ОДИН раз на общее действие: при CAS-повторе sharedApplied
  // подсказывает, что общая часть уже учтена, и вклад не задвоится.
  if (guild && !sharedApplied) {
    const pts = CONTRIBUTION_POINTS[source] ?? CONTRIBUTION_POINTS.battle;
    try { require('./alliance-rivalry').addContribution(guild, user.id, pts); } catch { /* витрина не критична */ }
  }
  return 0;
}

/** Ресурсы казны (1.9.32): к четырём мягким добавились алмазы. */
const TREASURY_KEYS = ['gold', 'wood', 'stone', 'iron', 'crystals'];
const TREASURY_LABELS = {
  gold: 'золота', wood: 'дерева', stone: 'камня', iron: 'железа', crystals: 'алмазов',
};
/**
 * Потолок алмазов в казне снят (2.0.21, решение владельца).
 *
 * Прежние 20 000 копились альянсом за считаные дни, после чего пожертвования
 * молча отклонялись — игрок жал кнопку и получал «казна уже заполнена», не
 * понимая, что упёрся именно в премиум-лимит. Общая вместимость Сокровищницы
 * продолжает действовать на ресурсы замка; алмазы теперь ограничены только ею.
 */
const TREASURY_CRYSTAL_CAP = Infinity;

/**
 * Вместимость казны по уровню Сокровищницы.
 *
 * 1.9.35: потолок идёт за ценами прокачки — казна должна вмещать хотя бы одно
 * улучшение: 8 млн на первом уровне Сокровищницы, дальше +3 млн за уровень.
 * Сама Сокровищница качается только за алмазы — это единственный способ
 * поднять вместимость.
 */
function treasuryCapacity(guild) {
  return (500000 + (guild?.buildings?.treasury || 1) * 300000) * ECON_SCALE;
}

/** Чего не хватает в казне под стоимость. null — хватает всего. */
function treasuryShortage(guild, cost = {}) {
  for (const key of TREASURY_KEYS) {
    const need = Math.max(0, Math.floor(cost[key] || 0));
    if (!need) continue;
    if ((guild.treasury?.[key] || 0) < need) {
      return { key, error: `Недостаточно ${TREASURY_LABELS[key]} в казне` };
    }
  }
  return null;
}

/** Списать стоимость из казны (после treasuryShortage). */
function spendTreasury(guild, cost = {}) {
  guild.treasury = guild.treasury || {};
  for (const key of TREASURY_KEYS) {
    const need = Math.max(0, Math.floor(cost[key] || 0));
    if (need) guild.treasury[key] = Math.max(0, (guild.treasury[key] || 0) - need);
  }
}

/** Опыт альянса за улучшение — доля вложенного (см. XP_FROM_UPGRADE_PCT). */
function allianceXpForUpgrade(cost = {}) {
  return Math.max(1, Math.round(allianceXpForContribution(cost) * XP_FROM_UPGRADE_PCT * 10));
}

function donateTreasury(user, guild, resources, { applied = null } = {}) {
  // 1.8.1: лимит казны не был умножен на ECON_SCALE, хотя вся остальная
  // экономика файла в нём (награды босса, сундуки). Потолок 65 000 при ресурсах
  // игроков в сотни тысяч забивался мгновенно, и вклад молча отклонялся —
  // игроки жаловались «не получается вложить ресурсы».
  const cap = treasuryCapacity(guild);
  const donated = {};
  for (const [key, val] of Object.entries(resources || {})) {
    if (!TREASURY_KEYS.includes(key)) continue;
    // Суммы валидируем строго: Infinity и «2.7» раньше проходили и молча
    // списывали весь баланс игрока (клампом), что выглядело как потеря ресурсов.
    const n = parseBoundedInt(val, { min: 1, max: 1e12 });
    if (n == null) continue;
    const have = user.resources?.[key] || 0;
    // У алмазов свой потолок: он не зависит от Сокровищницы, иначе премиум
    // копился бы теми же десятками миллионов, что и дерево.
    const keyCap = key === 'crystals' ? TREASURY_CRYSTAL_CAP : cap;
    const put = applied
      ? Math.min(applied[key] || 0, have)
      : Math.min(n, have, Math.max(0, keyCap - (guild.treasury[key] || 0)));
    if (!put) continue;
    user.resources[key] = have - put;
    if (!applied) {
      const keyCapPut = key === 'crystals' ? TREASURY_CRYSTAL_CAP : cap;
      guild.treasury[key] = Math.min(keyCapPut, (guild.treasury[key] || 0) + put);
    }
    donated[key] = put;
  }
  // 1.6.0: звезда активности за донат в казну (если что-то реально зачислено).
  if (Object.keys(donated).length) awardActivityStar(user, guild, 'social', { sharedApplied: Boolean(applied) });
  // 1.9.32: уровень альянса двигают вклады, а не отдельная валюта славы.
  // При CAS-retry опыт уже начислен первой попыткой — второй раз не даём.
  if (!applied && Object.keys(donated).length) {
    addAllianceXp(guild, allianceXpForContribution(donated));
    const stats = guild.memberStats[user.id] || { joinedAt: Date.now() };
    stats.contributed = (stats.contributed || 0) + allianceXpForContribution(donated);
    guild.memberStats[user.id] = stats;
  }
  return donated;
}

function spawnAllianceChest(guild, reason, rewards) {
  const chest = {
    id: `c_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    reason,
    rewards: rewards || { gold: 500 * ECON_SCALE, wood: 200 * ECON_SCALE, stone: 200 * ECON_SCALE },
    createdAt: Date.now(),
    // Недельный сундук активности живёт до конца недели — иначе клейм
    // в конце недели сгорал за сутки, не дав членам его забрать. С 1.9.22
    // сундуков на неделе три (activity_week_bronze/silver/gold), поэтому
    // проверяем ПРЕФИКС: иначе особый TTL достался бы только старому reason.
    expiresAt: String(reason || '').startsWith('activity_week')
      ? activityWeekEndAt()
      : Date.now() + ALLIANCE_CHEST_TTL_MS,
    claimedBy: [],
  };
  guild.chests = (guild.chests || []).filter((c) => c.expiresAt > Date.now()).slice(-20);
  guild.chests.push(chest);
  return chest;
}

function claimAllianceChest(user, guild, chestId) {
  const chest = (guild.chests || []).find((c) => c.id === chestId);
  if (!chest) return { ok: false, error: 'Сундук не найден' };
  if (chest.expiresAt < Date.now()) return { ok: false, error: 'Сундук истёк' };
  if (chest.claimedBy.includes(user.id)) return { ok: false, error: 'Уже получено' };
  chest.claimedBy.push(user.id);
  // Rewards are applied by the route via resource ledger (anti double-grant).
  return { ok: true, rewards: { ...(chest.rewards || {}) }, chestId: chest.id };
}

function createHelpRequest(user, kind, targetId) {
  return {
    id: `h_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    userId: user.id,
    kind,
    targetId,
    clicks: 0,
    maxClicks: 10,
    secPerClick: HELP_CLICK_SEC,
    createdAt: Date.now(),
  };
}

// 1.6.0: чистка help-заявок — TTL 24ч и набравшие все клики. Без TTL список
// разрастался мёртвыми записями, а клики уходили в протухшие заявки.
function pruneHelpRequests(guild, now = Date.now()) {
  guild.helpRequests = (guild.helpRequests || []).filter(
    (r) => (r.clicks || 0) < (r.maxClicks || 0) && now - (r.createdAt || 0) < HELP_REQUEST_TTL_MS,
  );
  return guild.helpRequests;
}

function pushHelpRequest(user, guild, kind, targetId) {
  if (!user?.id || !guild) return null;
  ensureAllianceGuild(guild);
  pruneHelpRequests(guild);
  guild.helpRequests = (guild.helpRequests || []).filter(
    (r) => !(r.userId === user.id && r.kind === kind),
  );
  const req = createHelpRequest(user, kind, targetId);
  guild.helpRequests.push(req);
  return req;
}

function applyHelpToOwner(owner, req) {
  if (!owner || !req) return false;
  const sec = (req.secPerClick || HELP_CLICK_SEC) * 1000;
  if (req.kind === 'building' && req.targetId && owner[req.targetId]?.finishAt) {
    owner[req.targetId].finishAt = Math.max(Date.now(), owner[req.targetId].finishAt - sec);
    return true;
  }
  if (req.kind === 'research' && owner.researchQueue?.finishAt) {
    owner.researchQueue.finishAt = Math.max(Date.now(), owner.researchQueue.finishAt - sec);
    return true;
  }
  return false;
}

function clickHelp(user, guild, users = {}) {
  ensureUserAllianceFields(user);
  const today = new Date().toISOString().slice(0, 10);
  if (user.allianceHelpStats.dailyDate !== today) {
    user.allianceHelpStats = { dailyDate: today, clicks: 0 };
  }
  if (user.allianceHelpStats.clicks >= HELP_DAILY_MAX) {
    return { ok: false, error: 'Дневной лимит помощи исчерпан' };
  }
  let helped = 0;
  // 1.9.6: список помогнутых владельцев (с копией заявки) — роут сохраняет их
  // профили вторичным сейвом, повторно применяя сокращение таймера к свежей
  // копии при CAS-конфликте.
  const helpedOwners = [];
  for (const req of guild.helpRequests || []) {
    if (req.userId === user.id) continue;
    if (req.clicks >= req.maxClicks) continue;
    const owner = users[req.userId];
    if (applyHelpToOwner(owner, req)) {
      req.clicks += 1;
      helped += 1;
      user.allianceHelpStats.clicks += 1;
      helpedOwners.push({
        ownerId: req.userId,
        req: { kind: req.kind, targetId: req.targetId, secPerClick: req.secPerClick },
      });
    } else if (owner) {
      // Здание/исследование владельца уже завершено — заявку снимаем, чтобы
      // клики не уходили в мёртвую запись (часть TTL-фикса 1.6.0).
      req.clicks = req.maxClicks;
    }
    if (user.allianceHelpStats.clicks >= HELP_DAILY_MAX) break;
  }
  pruneHelpRequests(guild);
  // 1.6.0: звезда активности за помощь соратникам.
  if (helped > 0) awardActivityStar(user, guild, 'social');
  return { ok: true, helped, secReduced: helped * HELP_CLICK_SEC, helpedOwners };
}

function tickFortIncome(guild) {
  if (!guild?.id) return;
  ensureAllianceGuild(guild);
  const now = Date.now();
  const last = guild._fortIncomeLastTick || now;
  const msPerHour = 60 * 60 * 1000;
  const hours = Math.floor((now - last) / msPerHour);
  if (hours < 1) return;
  guild._fortIncomeLastTick = last + hours * msPerHour;
  const owned = allianceWorld.forts.filter((f) => f.ownerAllianceId === guild.id);
  const cap = treasuryCapacity(guild);
  for (const fort of owned) {
    for (const [key, val] of Object.entries(fort.bonus || {})) {
      if (key === 'combatPct' || key === 'incomePct') continue;
      if (guild.treasury[key] == null) guild.treasury[key] = 0;
      guild.treasury[key] = Math.min(cap, (guild.treasury[key] || 0) + Math.round(val * hours));
    }
  }
}

const MAX_CHAT_MESSAGES = 100;

function addChatMessage(guild, userId, text, users) {
  ensureAllianceGuild(guild);
  const msg = {
    id: `m_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    userId,
    userName: users[userId]?.firstName || 'Лорд',
    // Санитизация как в world-chat (social.js): контрольные символы,
    // схлопывание пробелов, лимит длины и цензура.
    text: cleanChatText(text),
    at: Date.now(),
  };
  if (!msg.text) return { ok: false, error: 'empty message' };
  guild.chat = [...(guild.chat || []), msg].slice(-MAX_CHAT_MESSAGES);
  return { ok: true, message: msg };
}

function publicChat(guild, users) {
  return (guild.chat || []).slice(-50).map((m) => ({
    ...m,
    userName: users[m.userId]?.firstName || m.userName || 'Лорд',
  }));
}

function refreshFortState(fort, now = Date.now()) {
  if (fort.shieldEndsAt && now >= fort.shieldEndsAt) {
    // Щит спал — замок снова осаждаем. HP берём из ростера владельца (или база тира).
    const maxHp = fort.rosterMaxHp || fort.baseHp;
    fort.shieldEndsAt = null;
    fort.garrisonMaxHp = maxHp;
    fort.garrisonHp = maxHp;
    fort.assaultCount = 0;
    fort.contributions = {};
    fort.lastSuccessfulAllianceId = null;
    fort.siegeStartedAt = null;
  }
  // Восстановление выбитых защитников: КД истёк → снова в строю с полным HP.
  for (const slot of fort.defense || []) {
    if (slot.availableAt && now >= slot.availableAt) {
      slot.availableAt = 0;
      if (slot.maxHp) slot.hp = slot.maxHp;
    }
  }
  return fort;
}

function controlledCapitalCount(allianceId) {
  if (!allianceId) return 0;
  return allianceWorld.forts.filter((f) => f.capital && f.ownerAllianceId === allianceId).length;
}

function startFortAttack(guild, fortId, userId, now = Date.now(), requestId = null) {
  const fort = allianceWorld.forts.find((f) => f.id === fortId);
  if (!fort) return { ok: false, error: 'Крепость не найдена' };
  // CAS-retry: попытка осады уже списана первой попыткой — возвращаем
  // сохранённый старт штурма без повторной мутации форта.
  if (requestId && fort.processedSiege?.[requestId]) {
    return { ok: true, fort, ...fort.processedSiege[requestId].start, replayed: true };
  }
  refreshFortState(fort, now);
  if (fort.ownerAllianceId === guild.id) return { ok: false, error: 'Крепость уже принадлежит вашему альянсу' };
  if (fort.shieldEndsAt) return { ok: false, error: 'Форт защищён щитом', retryAt: fort.shieldEndsAt };
  if (fort.throne && controlledCapitalCount(guild.id) < THRONE_CAPITALS_REQUIRED) {
    return { ok: false, error: `Для штурма Трона удерживайте ${THRONE_CAPITALS_REQUIRED} из 4 столиц` };
  }
  const spent = spendSiegeAttempt(fort, userId, now);
  if (!spent.ok) return { ok: false, error: 'Нет попыток осады — восполняются со временем', retryAt: spent.nextAt };

  fort.siegeStartedAt = fort.siegeStartedAt || now;
  fort.assaultCount = (fort.assaultCount || 0) + 1;

  // Живой защитник в строю (с HP), иначе NPC-гарнизон (первый захват — PvE).
  const defender = (fort.defense || []).find((slot) => slot.userId
    && (slot.availableAt || 0) <= now && (slot.hp == null || slot.hp > 0)) || null;
  const start = {
    defenderUserId: defender?.userId || null,
    npc: !defender,
    attemptsLeft: spent.remaining,
    attemptsRegenAt: spent.nextAt,
  };
  if (requestId) {
    if (!fort.processedSiege || typeof fort.processedSiege !== 'object') fort.processedSiege = {};
    fort.processedSiege[requestId] = { at: now, start };
    pruneGuildProcessed(fort.processedSiege, now);
  }
  return { ok: true, fort, ...start };
}

function contributionRows(fort) {
  return Object.entries(fort.contributions || {}).map(([allianceId, row]) => ({
    allianceId,
    hpDamage: Math.round(row.hpDamage || 0),
    successfulAssaults: row.successfulAssaults || 0,
    score: Math.round((row.hpDamage || 0) + (row.successfulAssaults || 0) * 100),
  })).sort((a, b) => b.score - a.score || (a.allianceId === fort.lastSuccessfulAllianceId ? -1 : 1));
}

// Освободить форт (снова нейтральный, база тира).
function releaseFort(fort) {
  fort.ownerAllianceId = null;
  fort.rosterMaxHp = null;
  fort.garrisonMaxHp = fort.baseHp;
  fort.garrisonHp = fort.baseHp;
  fort.shieldEndsAt = null;
  fort.siegeStartedAt = null;
  fort.assaultCount = 0;
  fort.contributions = {};
  fort.lastSuccessfulAllianceId = null;
  fort.defense = [];
  fort.defenseChangedAt = null;
  fort.attackerAttempts = {};
}

// Лимит владения: не больше MAX_CASTLES_PER_ALLIANCE обычных замков (+ трон отдельно).
// Освобождаем прежние замки, сохраняя только что захваченный keepFortId.
function enforceHoldingsCap(allianceId, keepFortId) {
  const others = allianceWorld.forts
    .filter((f) => f.ownerAllianceId === allianceId && !f.throne && f.id !== keepFortId)
    .sort((a, b) => (a.lastCapture?.at || 0) - (b.lastCapture?.at || 0));
  const keepOthers = Math.max(0, MAX_CASTLES_PER_ALLIANCE - 1);
  for (const f of others.slice(0, Math.max(0, others.length - keepOthers))) releaseFort(f);
}

/**
 * Лимит владения для ПРОИЗВОЛЬНОГО мира — самозалечивание инварианта.
 *
 * enforceHoldingsCap срабатывает при захвате на одном инстансе, но merge двух
 * миров (storage.mergeAllianceWorld) собирает владельцев по фортам независимо:
 * инстанс A захватил f2 (и по капу отпустил f3), инстанс B — f3 (отпустил f2),
 * и у альянса стало 3 обычных замка при лимите 2 («занял 3 территории без
 * центральной»). Здесь лишние — самые старые по lastCapture.at — отпускаются.
 * Вызывается из merge (storage) и при загрузке мира (лечение старых копий).
 *
 * @returns {boolean} true, если что-то отпустили
 */
function enforceWorldHoldingsCaps(world) {
  if (!world?.forts?.length) return false;
  const byAlliance = new Map();
  for (const f of world.forts) {
    if (!f.ownerAllianceId || f.throne) continue;
    if (!byAlliance.has(f.ownerAllianceId)) byAlliance.set(f.ownerAllianceId, []);
    byAlliance.get(f.ownerAllianceId).push(f);
  }
  let changed = false;
  for (const forts of byAlliance.values()) {
    if (forts.length <= MAX_CASTLES_PER_ALLIANCE) continue;
    forts.sort((a, b) => (b.lastCapture?.at || 0) - (a.lastCapture?.at || 0));
    for (const f of forts.slice(MAX_CASTLES_PER_ALLIANCE)) {
      releaseFort(f);
      changed = true;
    }
  }
  return changed;
}

function captureFortFor(fort, winnerAllianceId, ranking, powerLookup, now) {
  const ownerPower = typeof powerLookup === 'function' ? (powerLookup(winnerAllianceId) || 0) : 0;
  const maxHp = fortMaxHpFromPower(fort.baseHp, ownerPower);
  fort.ownerAllianceId = winnerAllianceId;
  fort.rosterMaxHp = maxHp;
  fort.lastCapture = { at: now, winnerAllianceId, ranking };
  fort.shieldEndsAt = now + FORT_SHIELD_MS;
  fort.garrisonMaxHp = maxHp;
  fort.garrisonHp = maxHp;
  fort.assaultCount = 0;
  fort.siegeStartedAt = null;
  fort.contributions = {};
  fort.lastSuccessfulAllianceId = null;
  fort.defense = [];
  fort.defenseChangedAt = null; // новый владелец выставляет гарнизон без КД
  fort.attackerAttempts = {};
  if (!fort.throne) enforceHoldingsCap(winnerAllianceId, fort.id);
}

function applyFortDamage(fortId, allianceId, userId, damage, options = {}) {
  const fort = allianceWorld.forts.find((f) => f.id === fortId);
  if (!fort) return { ok: false, error: 'Крепость не найдена' };
  // CAS-retry: урон этого requestId уже применён — возвращаем сохранённый
  // итог без повторной мутации форта (двойной урон/захват). Проверка до
  // refreshFortState/щита: после захвата форт уже под щитом и принадлежит
  // атакующему альянсу, но повтор op не должен падать с ошибкой.
  if (options.requestId && fort.processedDamage?.[options.requestId]) {
    return { ...fort.processedDamage[options.requestId].result, replayed: true };
  }
  const now = Date.now();
  refreshFortState(fort, now);
  if (fort.shieldEndsAt) return { ok: false, error: 'Форт уже под щитом' };

  const successful = options.successful !== false;
  if (!successful) return { ok: true, captured: false, damage: 0, hpLeft: fort.garrisonHp, defenderKo: false };

  // Бонус защиты снижает урон; затем кап за штурм.
  const bonus = defenseBonusFor(fort, now);
  const damageCap = Math.round(fort.garrisonMaxHp * fort.damageCapPct);
  const raw = Math.max(1, Math.round((Number(damage) || 0) * (1 - bonus)));
  const appliedDamage = Math.min(damageCap, raw);
  fort.garrisonHp = Math.max(0, fort.garrisonHp - appliedDamage);

  const row = fort.contributions[allianceId] || { hpDamage: 0, successfulAssaults: 0 };
  row.hpDamage += appliedDamage;
  row.successfulAssaults += 1;
  fort.contributions[allianceId] = row;
  fort.lastSuccessfulAllianceId = allianceId;

  // Урон по защитнику = урон по замку. HP защитника 0 → выбит на 5 мин.
  let defenderKo = false;
  if (options.defenderUserId) {
    const slot = (fort.defense || []).find((entry) => entry.userId === options.defenderUserId);
    if (slot) {
      if (slot.maxHp) {
        slot.hp = Math.max(0, (slot.hp ?? slot.maxHp) - appliedDamage);
        if (slot.hp <= 0) { slot.availableAt = now + DEFENDER_KO_MS; defenderKo = true; }
      } else {
        slot.availableAt = now + DEFENDER_KO_MS;
        defenderKo = true;
      }
    }
  }

  let captured = false;
  let winnerAllianceId = null;
  if (fort.garrisonHp <= 0) {
    const ranking = contributionRows(fort);
    winnerAllianceId = ranking[0]?.allianceId || allianceId;
    captureFortFor(fort, winnerAllianceId, ranking, options.allianceTotalPower, now);
    captured = true;
  }
  allianceWorld.updatedAt = now;
  const result = {
    ok: true, captured, winnerAllianceId,
    damage: appliedDamage, hpLeft: fort.garrisonHp, damageCap,
    defenderKo, defenseBonusPct: Math.round(bonus * 100),
  };
  if (options.requestId) {
    if (!fort.processedDamage || typeof fort.processedDamage !== 'object') fort.processedDamage = {};
    fort.processedDamage[options.requestId] = { at: now, result };
    pruneGuildProcessed(fort.processedDamage, now);
  }
  return result;
}

// entries: [{ userId, power }] — каждый защитник получает HP из своей мощи.
// 1.8.0: гарнизон можно менять всегда (не только под щитом после захвата) —
// иначе после спада щита выбитый гарнизон нельзя было заменить. Ограничение —
// КД 1ч (defenseChangedAt), чтобы защита не перетасовывалась под каждый штурм.
function setFortDefense(guild, fortId, entries) {
  const fort = allianceWorld.forts.find((f) => f.id === fortId);
  if (!fort) return { ok: false, error: 'Крепость не найдена' };
  refreshFortState(fort);
  if (fort.ownerAllianceId !== guild.id) return { ok: false, error: 'Форт не принадлежит вашему альянсу' };
  const now = Date.now();
  if (fort.defenseChangedAt && now - fort.defenseChangedAt < DEFENSE_CHANGE_CD_MS) {
    return {
      ok: false,
      error: 'Гарнизон можно менять не чаще раза в час',
      retryAt: fort.defenseChangedAt + DEFENSE_CHANGE_CD_MS,
    };
  }
  const memberIds = new Set(guild.members || []);
  const prev = new Map((fort.defense || []).map((s) => [s.userId, s]));
  const seen = new Set();
  fort.defense = (entries || [])
    .map((e) => (typeof e === 'string' ? { userId: e, power: 0 } : e)) // совместимость: строковые id
    .filter((e) => e && memberIds.has(e.userId) && !seen.has(e.userId) && seen.add(e.userId))
    .slice(0, fort.defenseSlots)
    .map((e) => {
      const maxHp = defenderMaxHpFromPower(e.power || 0);
      const existing = prev.get(e.userId);
      return {
        userId: e.userId,
        maxHp,
        hp: existing ? Math.min(maxHp, existing.hp ?? maxHp) : maxHp,
        availableAt: existing?.availableAt || 0,
      };
    });
  fort.defenseChangedAt = now;
  allianceWorld.updatedAt = now;
  return { ok: true, fort };
}

// ── Войны v2 (1.8.0): state-machine вынесена в alliance-war.js ──
// Здесь — тонкая делегация для обратной совместимости импортов.
// Циклической зависимости нет: alliance-war подключает alliance лениво.
const allianceWar = require('./alliance-war');
const declareWar = (guild, targetGuildId, guilds) => allianceWar.declareWar(guild, targetGuildId, guilds);
const resolveWarIfEnded = (guild, guilds, now, users) => allianceWar.resolveWarIfEnded(guild, guilds, now, users);

function publicAllianceMember(u, guild, heroPowerFn) {
  const { displayLordName } = require('./lord-name');
  const role = getMemberRole(guild, u.id);
  const stats = guild.memberStats?.[u.id] || {};
  return {
    id: u.id,
    firstName: displayLordName(u),
    lordLevel: u.lordLevel || 1,
    power: heroPowerFn(u),
    role,
    roleLabel: ROLE_LABELS[role] || role,
    // roleKey — ключ i18n (alliance.roles.*); roleLabel — русский фолбэк с эмодзи.
    roleKey: `alliance.roles.${role}`,
    isOwner: u.id === guild.ownerId,
    // 1.9.32: вместо «славы прокачки» — вклад участника в казну (в опыте
    // альянса, который этот вклад принёс).
    contributed: stats.contributed || 0,
    // Личная слава участника (1.9.32) — из неё складывается рейтинг альянса.
    glory: glory.playerGlory(u),
    damageDealt: guild.boss?.damageLog?.[u.id] || 0,
  };
}

function publicAlliance(guild, users, heroPowerFn, { guilds = null, forUserId = null, guildLeaderboard = null } = {}) {
  ensureAllianceGuild(guild);
  refreshVeterans(guild);
  // 1.6.0: резолв войны обеих сторон — карта всех гильдий, если роут её дал.
  // users нужен резолву для передачи славы победителю (1.9.32).
  resolveWarIfEnded(guild, guilds || { [guild.id]: guild }, Date.now(), users);

  const members = (guild.members || [])
    .map((uid) => users[uid])
    .filter(Boolean)
    .map((u) => publicAllianceMember(u, guild, heroPowerFn))
    .sort((a, b) => b.power - a.power);

  const techBonuses = allianceTechBonuses(guild);
  const xpNext = allianceXpForLevel(guild.level + 1);
  const activity = ensureGuildActivity(guild);
  const dayKey = activityDayKey();
  const activityMembers = (guild.members || [])
    .map((uid) => {
      const act = users[uid]?.allianceActivity;
      const weekStars = act?.weekStars || 0;
      return {
        userId: uid,
        // stars — недельные (back-compat); 1.8.0: отдельные поля starsToday /
        // weekStars, чтобы фронт не путал «сегодня» с «за неделю».
        stars: weekStars,
        weekStars,
        starsToday: act && act.dayKey === dayKey ? (act.stars || 0) : 0,
        lastSeenAt: act?.lastSeenAt || 0,
      };
    })
    .sort((a, b) => b.weekStars - a.weekStars);
  const myAct = forUserId ? users[forUserId]?.allianceActivity : null;

  return {
    // 1.9.40: витрина соперничества — место, разрыв до следующей строчки,
    // вклад участников за неделю и общая цель. Раньше, чтобы узнать своё
    // место, надо было идти в рейтинг, а узнав — не понять, сколько до
    // следующего. Лидерборд приходит снаружи (его строит роут).
    rivalry: publicRivalry(guild, guildLeaderboard, Date.now(), users),
    id: guild.id,
    name: guild.name,
    tag: guild.tag,
    icon: guild.emblem?.symbol || guild.icon,
    emblem: guild.emblem,
    ownerId: guild.ownerId,
    joinMode: guild.joinMode,
    minLordLevel: guild.minLordLevel,
    // Язык альянса (settings), дефолт 'en' для старых гильдий без поля.
    language: guild.language || 'en',
    level: guild.level,
    // Слава альянса (1.9.32) — СУММА славы участников: это рейтинговая
    // величина, по ней строится таблица альянсов. gloryXp рядом — опыт уровня,
    // другая сущность, и путать их нельзя.
    glory: glory.allianceGlory((guild.members || []).map((uid) => users[uid]).filter(Boolean)),
    gloryXp: guild.gloryXp,
    gloryXpNext: xpNext,
    memberCount: guild.members.length,
    maxMembers: maxMembersForAlliance(guild),
    totalPower: members.reduce((s, m) => s + m.power, 0),
    // Военные очки текущей войны (как в /api/guild/list) — строка «Рейтинг»
    // на главной раньше показывала «неизвестно», т.к. поля не было.
    ratingPoints: guild.activeWar?.points?.[guild.id] || 0,
    members,
    leaderboard: [...members].sort((a, b) => b.damageDealt - a.damageDealt),
    buildings: guild.buildings,
    tech: guild.tech,
    techBonuses,
    combatBonusPct: allianceCombatBonus(guild),
    // 1.6.0: таблица бонусов уровней для экрана альянса (RAID-style perks).
    benefits: ALLIANCE_LEVEL_BENEFITS.map((b) => ({ ...b, current: b.level === guild.level })),
    // 1.6.0: звёзды активности — недельная цель и вклад членов.
    // 1.9.22: три сундука вместо одного — chests описывает пороги шкалы.
    activity: {
      myStars: myAct?.weekStars || 0,
      myToday: myAct && myAct.dayKey === dayKey ? (myAct.stars || 0) : 0,
      totalStars: activity.stars || 0,
      target: activity.target,
      weekKey: activity.weekKey,
      chestClaimed: activity.chestClaimedWeek === activity.weekKey,
      chests: activityChestTiers(activity).map((tier) => ({
        ...tier,
        reached: (activity.stars || 0) >= tier.need,
        claimed: (activity.chestsClaimed || []).includes(tier.id),
      })),
      members: activityMembers,
    },
    // Объявление альянса: блок на «Обзоре» и закреплённая плашка над чатом.
    announcement: guild.announcement
      ? {
        text: guild.announcement.text,
        authorId: guild.announcement.authorId || null,
        authorName: users[guild.announcement.authorId]?.firstName || null,
        updatedAt: guild.announcement.updatedAt || 0,
      }
      : null,
    treasury: guild.treasury,
    // Вместимость казны на ресурс — фронту для состояния «казна полна»
    // (донат в полную казну молча отклоняется, игрок должен видеть почему).
    treasuryCap: treasuryCapacity(guild),
    applications: (guild.applications || []).map((a) => ({
      ...a,
      userName: users[a.userId]?.firstName || 'Лорд',
      lordLevel: users[a.userId]?.lordLevel || 1,
    })),
    helpRequests: pruneHelpRequests(guild).length,
    chests: (guild.chests || []).filter((c) => c.expiresAt > Date.now()),
    activeWar: guild.activeWar,
    // История войн (последние 10, режется в resolveWarIfEnded) — фронт
    // AllianceWarRoom ждёт warHistory в публичном ответе.
    warHistory: guild.warHistory || [],
    boss: guild.boss ? {
      level: guild.boss.level,
      name: guild.boss.name,
      // nameKey — ключ i18n (фолбэк для боссов, заспавненных до появления поля).
      nameKey: guild.boss.nameKey || 'alliance.bossNames.varkhan',
      icon: guild.boss.icon,
      // hp клампится в [0, maxHp] — на случай уже испорченных данных прошлого бага
      // (hp раздувался выше maxHp из-за отрицательного урона от самолечения).
      hp: Math.max(0, Math.min(guild.boss.maxHp || 0, Math.round(guild.boss.hp || 0))),
      maxHp: guild.boss.maxHp,
      defeatedCount: guild.boss.defeatedCount,
      active: Boolean(guild.boss.active),
      startsAt: guild.boss.startsAt || null,
      endsAt: guild.boss.endsAt || null,
      nextStartsAt: guild.boss.nextStartsAt || null,
      dailyLimit: GUILD_BOSS_DAILY_MAX,
      // 1.8.0: описания приведены к реальным эффектам боевых скилов
      // (damagePct/healPct/cooldown из boss/attack в routes/guild.js).
      skills: [
        { id: 'cleave', name: 'Кровокованный раскол', nameKey: 'alliance.bossSkills.cleave', icon: '/images/alliance/boss/skill-cleave.webp', desc: 'Мощный удар: 175% урона. Перезарядка 2 хода.', descKey: 'alliance.bossSkillDesc.cleave' },
        { id: 'chains', name: 'Цепи погибели', nameKey: 'alliance.bossSkills.chains', icon: '/images/alliance/boss/skill-chains.webp', desc: 'Удар цепями: 120% урона. Перезарядка 3 хода.', descKey: 'alliance.bossSkillDesc.chains' },
        { id: 'rage', name: 'Багровая ярость', nameKey: 'alliance.bossSkills.rage', icon: '/images/alliance/boss/skill-rage.webp', desc: 'Яростный удар: 150% урона. Перезарядка 4 хода.', descKey: 'alliance.bossSkillDesc.rage' },
        { id: 'heart', name: 'Сердце колосса', nameKey: 'alliance.bossSkills.heart', icon: '/images/alliance/boss/skill-heart.webp', desc: 'Каждые 5 ходов восстанавливает себе 12% здоровья.', descKey: 'alliance.bossSkillDesc.heart' },
      ],
      // Награда за убийство (1.8.0): формула совпадает с routes/guild.js —
      // топ-1 по урону получает +50%, топ-2-3 — +25%, сундук — топ-3.
      // chestKey — ключ i18n названия сундука; chest — русский фолбэк.
      rewards: { gold: (2000 + guild.boss.level * 800) * ECON_SCALE, crystals: 15 + guild.boss.level * 3, bloodRubies: 20 + guild.boss.level * 5, chest: 'Усиленный сундук босса', chestKey: 'alliance.bossRewardChest' },
      damageLog: Object.entries(guild.boss.damageLog || {}).map(([userId, damage]) => ({ userId, name: users[userId]?.firstName || 'Лорд', damage: Math.max(0, Number(damage) || 0) })).sort((a, b) => b.damage - a.damage).slice(0, 10),
    } : null,
    ownedForts: allianceWorld.forts.filter((f) => f.ownerAllianceId === guild.id).map((f) => f.id),
  };
}

// Троттлинг догрузки состава из KV на одну гильдию: догруженные профили
// кэшируются в in-memory users инстанса, поэтому повторные запросы KV не жгут;
// окно — на случай новых участников между запросами.
const GUILD_MEMBERS_LOAD_THROTTLE_MS = 45 * 1000;

// Троттлинг догрузки — СТРОГО per-instance (module-level Map по id гильдии).
// Раньше timestamp жил на объекте гильдии (_membersLoadedAt): он сериализовался
// в guild blob и раздавался ВСЕМ инстансам — холодный инстанс с пустой памятью
// видел свежий timestamp, пропускал догрузку и publicAlliance показывал
// неполный состав («4 члена, видно 1»). Per-instance состояние в KV-объектах
// не живёт — см. AGENTS.md §19.
const membersLoadedAtByGuild = new Map();

// Сброс троттлинга — для тестов (module state общий на процесс; тесты в одном
// процессе иначе задымляют друг друга чужими timestamp'ами).
function _resetMembersLoadedThrottle(guildId = null) {
  if (guildId == null) membersLoadedAtByGuild.clear();
  else membersLoadedAtByGuild.delete(guildId);
}

// 1.9.10: игрок не может состоять в двух кланах. При вступлении/восстановлении
// вычищаем его из members ОСТАЛЬНЫХ гильдий — иначе остаются «призраки»
// (профиль потерял guildId в эпоху clobber, а чужие members его помнят, и его
// мощь считается в чужих рейтингах/HP боссов). Tombstone kicked НЕ трогаем:
// осознанные исключения не отменяем. Возвращает id затронутых гильдий.
function removeFromOtherGuilds(guildsMap, userId, exceptGuildId) {
  const touched = [];
  for (const g of Object.values(guildsMap || {})) {
    if (!g || !g.id || g.id === exceptGuildId) continue;
    if (!(g.members || []).includes(userId)) continue;
    g.members = g.members.filter((id) => id !== userId);
    if (g.memberRoles) delete g.memberRoles[userId];
    if (g.memberStats) delete g.memberStats[userId];
    touched.push(g.id);
  }
  return touched;
}

// Догрузка профилей членов альянса в in-memory users ДО publicAlliance.
// Serverless-инстанс видит в памяти только профили, проходившие через него,
// поэтому без догрузки publicAlliance «терял» часть состава через
// .filter(Boolean) — «должно быть 4, показывает 3». Вызывать из async-роутов,
// отдающих состав (mine, alliance/*, war/*). Недоступный профиль (ошибка KV)
// пропускаем — показываем состав без него, запрос не роняем.
async function ensureGuildMembersLoaded(guild, users, findUser, { throttleMs = GUILD_MEMBERS_LOAD_THROTTLE_MS, extraIds = [] } = {}) {
  if (!guild || !findUser) return;
  // Легаси-поле из старых blob'ов: чужой timestamp больше не влияет на
  // троттлинг (см. выше), удаляем при первом касании — из blob вымоется при
  // ближайшем сохранении гильдии.
  if (guild._membersLoadedAt != null) delete guild._membersLoadedAt;
  const missing = [...new Set([...(guild.members || []), ...extraIds])].filter((uid) => !users[uid]);
  if (!missing.length) return;
  const nowTs = Date.now();
  if (nowTs - (membersLoadedAtByGuild.get(guild.id) || 0) < throttleMs) return;
  membersLoadedAtByGuild.set(guild.id, nowTs);
  await Promise.all(missing.map(async (uid) => {
    try {
      const m = await findUser(uid);
      if (m) users[uid] = m;
    } catch { /* недоступный профиль — пропускаем */ }
  }));
}

function publicFortMap(forUserGuildId, userId = null) {
  return allianceWorld.forts.map((f) => {
    refreshFortState(f);
    const capitalCount = controlledCapitalCount(forUserGuildId);
    const state = f.shieldEndsAt ? 'shield' : (f.siegeStartedAt ? 'siege' : 'open');
    return {
      id: f.id,
      name: f.name,
      territory: f.territory,
      biome: f.biome,
      icon: f.icon,
      tier: f.tier,
      capital: Boolean(f.capital),
      throne: Boolean(f.throne),
      position: f.position,
      bonus: f.bonus,
      baseHp: f.baseHp,
      hp: Math.round(f.garrisonHp),
      maxHp: Math.round(f.garrisonMaxHp),
      damageCapPct: f.damageCapPct,
      defenseSlots: f.defenseSlots,
      defense: (f.defense || []).map((slot) => ({ ...slot })),
      ownerAllianceId: f.ownerAllianceId,
      isYours: f.ownerAllianceId === forUserGuildId,
      state,
      underAttack: state === 'siege',
      shieldEndsAt: f.shieldEndsAt || null,
      siegeStartedAt: f.siegeStartedAt || null,
      garrisonPct: f.garrisonMaxHp ? Math.round((f.garrisonHp / f.garrisonMaxHp) * 100) : 100,
      assaultCount: f.assaultCount || 0,
      hpGrowthPct: Math.max(0, Math.round((f.garrisonMaxHp / f.baseHp - 1) * 100)),
      contributions: contributionRows(f),
      lastCapture: f.lastCapture || null,
      defenseBonusPct: Math.round(defenseBonusFor(f) * 100),
      activeDefenders: activeDefenderCount(f),
      myAttempts: userId ? siegeAttemptsFor(f, userId) : { remaining: SIEGE_ATTEMPTS_MAX, nextAt: null },
      throneAccess: f.throne ? {
        controlledCapitals: capitalCount,
        requiredCapitals: THRONE_CAPITALS_REQUIRED,
        unlocked: capitalCount >= THRONE_CAPITALS_REQUIRED,
      } : null,
    };
  });
}

function validateTag(tag) {
  const t = String(tag || '').trim().toUpperCase().slice(0, 4);
  if (t.length < 2 || t.length > 4) return null;
  if (!/^[A-Z0-9А-ЯЁ]{2,4}$/.test(t)) return null;
  return t;
}

/**
 * Срок жизни заявки в альянс (1.9.31): экран «Мои заявки» показывает статус
 * «Истекла», а офицеру такая заявка больше не мешает — семь дней хватает,
 * чтобы её рассмотреть.
 */
const APPLICATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

module.exports = {
  ALLIANCE_COMBAT_BONUS_CAP,
  treasuryCapacity,
  APPLICATION_TTL_MS,
  EMBLEM_ARTS,
  EMBLEM_TINTS,
  sanitizeEmblem,
  ensureUserAllianceFields,
  ensureAllianceGuild,
  readGuildProcessed,
  markGuildProcessed,
  getMemberRole,
  canManageAlliance,
  isMagister,
  officerCount,
  getAllianceWorld,
  loadAllianceWorld,
  exportAllianceWorld,
  markAllianceWorldSynced,
  isAllianceWorldDirty,
  syncAllianceWorldFromRemote,
  enforceWorldHoldingsCaps,
  initAllianceWorld,
  allianceCombatBonus,
  allianceTechBonuses,
  allianceIncomeBonusPct,
  allianceIncomeMultFor,
  addAllianceXp,
  CONTRIBUTION_POINTS,
  awardAllianceActivity,
  awardActivityStar,
  touchAllianceActivity,
  ensureGuildActivity,
  activityWeekKey,
  activityWeekEndAt,
  claimActivityChest,
  activityChestTiers,
  todayActivityFor,
  setAllianceAnnouncement,
  ANNOUNCEMENT_MAX_LEN,
  donateTreasury,
  treasuryShortage,
  spendTreasury,
  allianceXpForUpgrade,
  allianceXpForContribution,
  spawnAllianceChest,
  claimAllianceChest,
  createHelpRequest,
  pushHelpRequest,
  pruneHelpRequests,
  clickHelp,
  applyHelpToOwner,
  _resetMembersLoadedThrottle,
  removeFromOtherGuilds,
  tickFortIncome,
  addChatMessage,
  publicChat,
  startFortAttack,
  applyFortDamage,
  setFortDefense,
  controlledCapitalCount,
  declareWar,
  resolveWarIfEnded,
  publicAlliance,
  ensureGuildMembersLoaded,
  GUILD_MEMBERS_LOAD_THROTTLE_MS,
  publicFortMap,
  validateTag,
  defaultEmblem,
  maxMembersForAlliance,
  buildingUpgradeCost,
  techUpgradeCost,
  techResourceCost,
  levelBenefitsFor,
  ALLIANCE_LEVEL_BENEFITS,
  ACTIVITY_WEEK_TARGET,
  GUILD_BOSS_DAILY_MAX,
  CREATE_COST_CRYSTALS,
  CREATE_FREE_LORD_LEVEL,
  ALLIANCE_ROLES,
  JOIN_MODES,
  GUILD_LANGUAGES,
  BUILDINGS,
  TECH_TREE,
  MAX_OFFICERS,
};
