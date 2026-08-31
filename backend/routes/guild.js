// Гильдии + подземелье (совместный рейд-босс) — роуты вынесены из server.js.
// Расширенная альянс-система (/api/alliance/*) живёт в routes/alliance.js.
const alliance = require('../alliance');
const { buildGuildLeaderboard } = require('../leaderboards');
const glory = require('../glory');
const { ECON_SCALE } = require('../economy');
const { hashBattleLog } = require('../battle-log');
const { capRewardCrystals } = require('../economy-limits');
const { addBloodRubies } = require('../account-talents');
const { ensureUserMaterials } = require('../materials');
const { recordTokenEvent } = require('../token-events');
const { ensureSquads } = require('../starter-heroes');
const { requireSquadNotMining } = require('../territory-squads');
// Атомарный claim убийства рейд-босса (SET NX в KV; in-memory в file-mode) —
// защита от двойной kill-награды при гонке инстансов (см. storage.js).
// Модуль нужен и целиком: loadUsersByIds вызывается через объект модуля,
// чтобы тесты могли подменить его шпионом (аудит 1-9).
const storage = require('../storage');
const { claimGuildBossKill, releaseGuildBossKill } = storage;
// Дневной пул арены — источник счётчика «Арена» в блоке «Сегодня» (1.9.22).
const { pvpEnergy } = require('../battle-energy');
// У рейд-босса раунды — бюджет урона: бой обязан держать прежний предел (см.
// combat-engine: явный maxRounds = бюджетный режим, поведение не менялось).
const { BOSS_BATTLE_ROUNDS } = require('../combat-engine');

const GUILD_EMBLEMS = ['🛡️','⚔️','🐉','🦅','🔥','⚡','💀','👑','🌙','🗡️'];

const RAID_BOSS_CYCLE_MS = 7 * 24 * 60 * 60 * 1000;
const RAID_BOSS_ACTIVE_MS = 4 * 24 * 60 * 60 * 1000;
// Текущий первый рейд открыт сразу; далее Вархан возвращается раз в неделю.
const RAID_BOSS_EPOCH = Date.UTC(2026, 6, 12);

const GUILD_BOSS_COOLDOWN_MS = 60 * 1000;
// 1.6.0: константа переехала в alliance-config (publicAlliance отдаёт её в UI).
const GUILD_BOSS_DAILY_MAX = alliance.GUILD_BOSS_DAILY_MAX;
// Один удар не может снять больше этой доли от maxHp босса — иначе сильный
// игрок заканчивал рейд первой же атакой и «попытки» фактически исчезали.
// При HP, масштабированном от силы альянса, кап 20% даёт ≥5 капнутых ударов
// на рейд — кап обратно не уменьшать.
const GUILD_BOSS_MAX_DMG_PCT = 0.2;
// HP босса растёт от суммарной силы АКТИВНЫХ членов альянса (1.8.0:
// allianceActivity.lastSeenAt за 7 дней, пол 1 член; раньше — всех членов):
// maxHp = base(level) * (1 + totalPower / GUILD_BOSS_POWER_REF).
// 1.6.0: squadPowerFor переехал на единую боевую шкалу (= heroPower = powerA
// боя), REF перекалиброван под неё. Замеры на dev-данных: свежий гость ~290,
// активный mid-игрок ~1000, прокачанный прод-аккаунт ~15000. За «типичного
// активного члена» взята мощь ~1000 ⇒ REF = 1000 / 0.8 = 1250:
//   соло-игрок   → maxHp ≈ 1.8× базы (1 + 1000/1250),
//   5 членов     → maxHp ≈ 5× базы   (1 + 5000/1250),
// с полом raidBossBaseHp для слабых/новых кланов. Тюнится одним числом.
const GUILD_BOSS_POWER_REF = 1250;
// Поражение в бою с боссом: отряд восстанавливается 10 минут.
const GUILD_BOSS_RECOVER_MS = 10 * 60 * 1000;
// Статы босса ×1.7 от базовой формулы (1.5.8: было 1.3 — босс почти не наносил
// урона героям и не ощущался угрозой; ×2.1 в свою очередь ваншотил слабые отряды
// новичков — см. аудит). 1.7 — компромисс: заметный урон и реальное поражение,
// но не мгновенный вайп на 1-м уровне. %HP-кап (GUILD_BOSS_MAX_DMG_PCT) не даёт
// сильному отряду закрыть рейд одним ударом.
const GUILD_BOSS_STAT_MULT = 1.7;
// Боевая стойка для BattleScene; boss.icon остаётся для карточки/панели альянса.
const BOSS_BATTLE_IMAGE = '/images/alliance/boss/varkhan-battle-stance.webp';

function raidBossBaseHp(level) {
  return Math.round(80000 * Math.pow(1.35, level - 1));
}

function newRaidBoss(level) {
  const maxHp = raidBossBaseHp(level);
  const cycle = Math.max(0, Math.floor((Date.now() - RAID_BOSS_EPOCH) / RAID_BOSS_CYCLE_MS));
  const startsAt = RAID_BOSS_EPOCH + cycle * RAID_BOSS_CYCLE_MS;
  return {
    level,
    name: 'Вархан, Кровавый Колосс',
    // nameKey — ключ i18n; name остаётся русским фолбэком для старых клиентов.
    nameKey: 'alliance.bossNames.varkhan',
    icon: '/images/alliance/boss/varkhan-battle.webp',
    battleImage: BOSS_BATTLE_IMAGE,
    cycle,
    startsAt,
    endsAt: startsAt + RAID_BOSS_ACTIVE_MS,
    maxHp,
    hp: maxHp,
    // HP спавнится по базе и лениво пересчитывается от силы альянса при первом
    // async-контексте (/api/guild/mine, boss/attack) — см. scaleRaidBossHp.
    scaledPower: 0,
    powerPending: true,
    hpFormulaVersion: BOSS_HP_FORMULA_VERSION,
    damageLog: {},   // userId -> total damage dealt this cycle
    defeatedCount: 0,
  };
}

// Версия формулы HP босса. При смене (напр. новый GUILD_BOSS_POWER_REF) уже
// заспавненный босс пересчитывается на лету, без ожидания следующего 7-дневного
// цикла. % прогресса (hp) сохраняется пропорционально.
// v3: шкала squadPowerFor сменилась (единая боевая, как heroPower). Сохранённый
// scaledPower версий <3 посчитан в СТАРОЙ шкале — переиспользовать его в новой
// формуле нельзя: форсим полный пересчёт от состава (powerPending), % прогресса
// переносим через _hpPctKept.
// v4 (1.8.0): HP считается только от АКТИВНЫХ членов (allianceActivity.lastSeenAt
// за 7 дней, пол 1 активный член) — «мёртвые души» больше не раздувают HP босса.
const BOSS_HP_FORMULA_VERSION = 4;
// Окно активности члена альянса для HP босса (1.8.0).
const BOSS_ACTIVE_MEMBER_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
function recomputeBossHpIfStale(boss) {
  if (!boss || boss.hpFormulaVersion === BOSS_HP_FORMULA_VERSION) return;
  // Ещё не масштабирован от силы альянса — версию проставим после scaleRaidBossHp.
  if (boss.powerPending || !boss.scaledPower) return;
  if (boss.hpFormulaVersion < 4) {
    // Старая шкала/состав scaledPower — полный пересчёт от активного состава
    // (лениво, в async-контексте mine/attack), % прогресса сохраняем.
    boss._hpPctKept = Math.max(0, Math.min(1, (boss.hp || 0) / (boss.maxHp || 1)));
    boss.powerPending = true;
    return;
  }
  const oldMax = boss.maxHp || 1;
  const newMax = Math.round(raidBossBaseHp(boss.level) * (1 + boss.scaledPower / GUILD_BOSS_POWER_REF));
  const pct = Math.max(0, Math.min(1, (boss.hp || 0) / oldMax));
  boss.maxHp = newMax;
  boss.hp = Math.round(newMax * pct); // тот же % прогресса на новой шкале
  boss.hpFormulaVersion = BOSS_HP_FORMULA_VERSION;
}

function refreshRaidBoss(guild, now = Date.now()) {
  const cycle = Math.max(0, Math.floor((now - RAID_BOSS_EPOCH) / RAID_BOSS_CYCLE_MS));
  if (!guild.boss || guild.boss.cycle !== cycle) {
    const prev = guild.boss;
    let nextLevel = Math.max(1, prev?.level || 1);
    // 1.8.0: босс пережил окно (рейд провален) — следующий цикл на уровень
    // ниже (мин 1), а участникам прошлого damageLog положена частичная выплата
    // (50% kill-награды пропорционально доле урона) — платится лениво при
    // следующей атаке (payPartialBossPayout), маркер живёт в guild blob.
    if (prev && prev.hp > 0) {
      nextLevel = Math.max(1, (prev.level || 1) - 1);
      const totalDmg = Object.values(prev.damageLog || {}).reduce((s, d) => s + Math.max(0, Number(d) || 0), 0);
      if (totalDmg > 0) {
        guild.bossPartialPayout = {
          level: prev.level || 1,
          cycle: prev.cycle,
          damageLog: { ...prev.damageLog },
        };
      }
    }
    guild.boss = newRaidBoss(nextLevel);
  }
  recomputeBossHpIfStale(guild.boss); // применить новую формулу HP к уже заспавненному боссу
  // Самозалечивание hp > maxHp: дельта-merge складывал одинаковый спавн/скейл
  // двух инстансов вдвое (57.8M при maxHp 28.9M на проде 28.08). Лишнее —
  // фантом, реального урона сверх maxHp быть не может — обрезаем при касании.
  if (guild.boss.hp > guild.boss.maxHp) guild.boss.hp = guild.boss.maxHp;
  guild.boss.active = now >= guild.boss.startsAt && now < guild.boss.endsAt && guild.boss.hp > 0;
  guild.boss.nextStartsAt = guild.boss.startsAt + RAID_BOSS_CYCLE_MS;
  return guild.boss;
}

// Остаток дневных попыток игрока — чтобы фронт после перезагрузки показывал
// реальный баланс, а не «5/5» до первого клика.
function bossAttemptsRemaining(user, now = Date.now()) {
  const stats = user?.guildBossStats;
  if (!stats) return GUILD_BOSS_DAILY_MAX;
  const today = new Date(now).toISOString().slice(0, 10);
  const used = stats.dailyDate === today ? (stats.dailyCount || 0) : 0;
  return Math.max(0, GUILD_BOSS_DAILY_MAX - used);
}

function registerGuildRoutes(app, deps) {
  const {
    users,
    guilds,
    ac,
    heroPower,
    publicState,
    saveDataToDisk,
    respondPersistError,
    withConflictRetry,
    withIdempotentResult,
    findUser,
    saveSecondaryUser,
    squadPowerFor,
    applyPassiveIncome,
    requireServerBattleTeam,
    buildPlayerBattleTeam,
    simulateBattle,
    applyBattleDmg,
    grantBossChestDrop,
    refreshGuilds,
  } = deps;

  // Батч-загрузка профилей одним mget (аудит 1-9): раньше каждый нужный
  // профиль тянулся отдельным findUser → N round-trip'ов KV на операцию.
  // Кого батч не вернул (file-mode, недоступный профиль, тестовый харнес) —
  // догружаем прежним поштучным findUser. Возвращает { id → user }.
  async function batchLoadUsers(ids) {
    const missing = [...new Set((ids || []).filter((id) => id && !users[id]))];
    if (!missing.length || typeof storage.loadUsersByIds !== 'function') return {};
    try {
      return await storage.loadUsersByIds(missing) || {};
    } catch {
      return {}; // сбой батча не роняет операцию — ниже сработает findUser
    }
  }

  // Ленивый пересчёт HP свежего босса от силы альянса. Вызывается только из
  // async-контекстов (mine, attack) — в синхронных (createGuild, publicGuild)
  // босс остаётся с базовым HP и флагом powerPending до первого пересчёта.
  async function scaleRaidBossHp(guild, boss) {
    if (!findUser || !squadPowerFor) { boss.powerPending = false; return; }
    // Гонка двух параллельных пересчётов: оба видели powerPending и поздний
    // перезаписывал boss.hp = maxHp (хил до full) уже после чужих ударов.
    // Промис ставится в _scaling синхронно, до первого await; повторный вызов
    // ждёт тот же пересчёт. Промис не переживает JSON-сериализацию blob'а
    // (станет {}), поэтому проверка thenable — «протухший» флаг игнорируется.
    if (typeof boss._scaling?.then === 'function') return boss._scaling;
    const run = async () => {
      let totalPower = 0;
      let activeCount = 0;
      let bestAny = 0;
      const now = Date.now();
      // Полный список members: maxMembersForAlliance даёт до 50, срез по 20
      // занижал HP босса для больших альянсов.
      // 1.8.0: HP считается только от АКТИВНЫХ членов (allianceActivity.lastSeenAt
      // за 7 дней) — «мёртвые души» не раздувают босса. Пол 1 активный член:
      // если активных нет вовсе, HP считается от сильнейшего члена альянса.
      const memberIds = guild.members || [];
      const batch = await batchLoadUsers(memberIds);
      for (const mid of memberIds) {
        let m = users[mid] || batch[mid] || null;
        if (!m) {
          try { m = await findUser(mid); } catch { m = null; } // недоступный профиль — пропускаем
        }
        if (!m) continue;
        let best = 0;
        for (const sq of ensureSquads(m)) best = Math.max(best, squadPowerFor(m, sq) || 0);
        bestAny = Math.max(bestAny, best);
        const lastSeenAt = m.allianceActivity?.lastSeenAt || 0;
        if (lastSeenAt && now - lastSeenAt <= BOSS_ACTIVE_MEMBER_WINDOW_MS) {
          totalPower += best;
          activeCount += 1;
        }
      }
      if (!activeCount) totalPower = bestAny;
      boss.scaledPower = totalPower;
      boss.maxHp = Math.round(raidBossBaseHp(boss.level) * (1 + totalPower / GUILD_BOSS_POWER_REF));
      // Пересчёт после смены шкалы (v3): переносим % прогресса, а не хилим до full.
      boss.hp = boss._hpPctKept != null
        ? Math.round(boss.maxHp * boss._hpPctKept)
        : boss.maxHp;
      delete boss._hpPctKept;
      boss.powerPending = false;
      boss.hpFormulaVersion = BOSS_HP_FORMULA_VERSION; // посчитан текущей формулой
    };
    const scaling = run().finally(() => { delete boss._scaling; });
    boss._scaling = scaling;
    return scaling;
  }

  // Награда за убийство босса (1.8.0): золото масштабируется ECON_SCALE,
  // алмазы капаются capRewardCrystals у получателя, рубины — кровавые.
  // Топ-1 по урону получает +50%, топ-2-3 — +25% (множитель в guildBossAttackOp).
  function bossKillReward(level) {
    return {
      gold: (2000 + level * 800) * ECON_SCALE,
      crystals: 15 + level * 3,
      bloodRubies: 20 + level * 5,
    };
  }

  // Выдача kill-награды участнику рейда — ТОЛЬКО через ledger (аудит 3-1):
  // раньше золото/алмазы начислялись прямым `+=` мимо журнала и единого
  // дневного капа алмазов (capRewardCrystals, 500/день) — раздача обходила
  // экономику. Излишек сверх капа сгорает: capRewardCrystals возвращает лишь
  // остаток дня. Идемпотентность — как у прочих reapply (§18.3): функция
  // вызывается один раз на попытку сохранения; при CAS-конфликте
  // saveSecondaryUser накладывает её на СВЕЖУЮ копию, где первой выдачи (и
  // инкремента дневного счётчика) нет, поэтому дубля не возникает.
  function grantBossKillReward(target, personal, { requestId, guildId, cycle, rank, actionType = 'guild_boss_kill' }) {
    if (!target?.resources) return;
    const crystals = capRewardCrystals(target, personal.crystals);
    ac.applyResourceChange(target, { gold: personal.gold, crystals }, {
      actionType,
      requestId,
      meta: { guildId, cycle, rank },
    });
    addBloodRubies(target, personal.bloodRubies, actionType);
  }

  // Частичная выплата за проваленный цикл (босс пережил окно): 50% kill-награды
  // пропорционально доле урона каждого участника прошлого damageLog.
  // Возвращает id игроков, которых надо передать в saveDataToDisk (режим без
  // saveSecondaryUser); чужие профили при наличии saveSecondaryUser сохраняются
  // здесь же через CAS (§18). skipSecondaryIds — профили, которые сохранит
  // вызывающий сам (атакующий пишется общим saveDataToDisk в конце op).
  async function payPartialBossPayout(guild, { skipSecondaryIds = null } = {}) {
    const pending = guild.bossPartialPayout;
    if (!pending?.damageLog) return [];
    // Выплата одноразовая: маркер снимаем до начисления (как markGuildProcessed —
    // повтор op/shared-retry не платит дважды).
    delete guild.bossPartialPayout;
    const killReward = bossKillReward(pending.level || 1);
    const total = Object.values(pending.damageLog).reduce((s, d) => s + Math.max(0, Number(d) || 0), 0);
    if (total <= 0) return [];
    const entries = Object.entries(pending.damageLog)
      .map(([uid, rawDmg]) => ({ uid, share: Math.max(0, Number(rawDmg) || 0) / total }))
      .filter((e) => e.share > 0);
    const batch = await batchLoadUsers(entries.map((e) => e.uid));
    const paid = [];
    const secondary = [];
    for (const { uid, share } of entries) {
      let m = users[uid] || batch[uid] || null;
      if (!m && findUser) {
        try { m = await findUser(uid); } catch { m = null; }
      }
      if (!m?.resources) continue;
      const part = {
        gold: Math.round(killReward.gold * 0.5 * share),
        crystals: Math.round(killReward.crystals * 0.5 * share),
        bloodRubies: Math.round(killReward.bloodRubies * 0.5 * share),
      };
      // Выдача — только через ledger (как kill-награда, аудит 3-1): кап алмазов
      // 500/день и журнал действуют и на частичную выплату.
      grantBossKillReward(m, part, { guildId: guild.id, cycle: pending.cycle, actionType: 'guild_boss_partial' });
      if (typeof saveSecondaryUser === 'function' && !skipSecondaryIds?.has(uid)) {
        users[uid] = m; // saveSecondaryUser пишет копию из users-карты
        secondary.push({ uid, part });
      } else {
        paid.push(uid);
      }
    }
    // CAS-запись чужих профилей батчами по 25: reapply идемпотентно накладывает
    // ТУ ЖЕ выплату на свежую копию при конфликте (§18.3).
    for (let i = 0; i < secondary.length; i += 25) {
      await Promise.all(secondary.slice(i, i + 25).map(({ uid, part }) =>
        saveSecondaryUser(uid, (fresh) => {
          if (!fresh?.resources) return;
          grantBossKillReward(fresh, part, { guildId: guild.id, cycle: pending.cycle, actionType: 'guild_boss_partial' });
        })));
    }
    return paid;
  }

  function createGuild(name, icon, ownerId, opts = {}) {
    const id = 'g_' + Math.random().toString(36).slice(2, 9);
    // Герб чистим: раньше объект клиента ложился в профиль альянса как есть.
    const emblem = alliance.sanitizeEmblem(opts.emblem, icon);
    guilds[id] = {
      id,
      name: (name || 'Безымянный Альянс').slice(0, 24),
      icon: emblem.symbol || icon || GUILD_EMBLEMS[0],
      tag: alliance.validateTag(opts.tag) || alliance.validateTag(name) || 'AOB',
      emblem,
      joinMode: opts.joinMode || alliance.JOIN_MODES.OPEN,
      minLordLevel: opts.minLordLevel ?? 1,
      ownerId,
      members: [ownerId],
      createdAt: Date.now(),
      level: 1,
      gloryXp: 0,
      buildings: { council_hall: 1, barracks: 1, treasury: 1, academy: 1 },
      tech: {},
      memberRoles: { [ownerId]: alliance.ALLIANCE_ROLES.MAGISTER },
      memberStats: { [ownerId]: { gloryDonated: 0, gloryEarned: 0, joinedAt: Date.now() } },
      applications: [],
      treasury: { gold: 0, wood: 0, stone: 0, iron: 0 },
      helpRequests: [],
      chests: [],
      activeWar: null,
      warHistory: [],
      boss: newRaidBoss(1),
      _allianceV2: true,
    };
    return guilds[id];
  }

  function publicGuild(guild, usersOverride, forUserId = null) {
    refreshRaidBoss(guild);
    return alliance.publicAlliance(alliance.ensureAllianceGuild(guild), usersOverride || users, heroPower, { guilds, forUserId });
  }

  // 1.9.9: «висячий» guildId бывает двух сортов, и чинить их надо по-разному:
  //  — гильдии НЕТ в хранилище → ссылка мусорная, стираем (старое поведение);
  //  — гильдия ЖИВА, но записи в members нет → это desync ростера (следствие
  //    старых clobber blob), а не мусорная ссылка. Стирание guildId здесь
  //    добивало невиновного игрока (кейс Demskii02): clobber выкинул его из
  //    members, а «очистка» потом снесла и профильную привязку.
  //    Восстанавливаем членство с сохранением статистики.
  // Возвращает { state: 'member' | 'restored' | 'cleared', guild? }.
  function resolveMembershipDesync(user) {
    if (!user.guildId) return { state: 'cleared' };
    const g = guilds[user.guildId];
    if (!g) {
      user.guildId = null; // гильдия реально пропала — мусорная ссылка
      return { state: 'cleared' };
    }
    if ((g.members || []).includes(user.id)) return { state: 'member', guild: g };
    const ag = alliance.ensureAllianceGuild(g);
    if (ag.kicked?.[user.id]) {
      // Осознанное исключение: привязку стираем, как делает сам кик.
      user.guildId = null;
      return { state: 'cleared' };
    }
    g.members = g.members || [];
    g.members.push(user.id);
    if (!ag.memberRoles[user.id]) ag.memberRoles[user.id] = alliance.ALLIANCE_ROLES.RECRUIT;
    if (!ag.memberStats[user.id]) {
      ag.memberStats[user.id] = { gloryDonated: 0, gloryEarned: 0, joinedAt: Date.now() };
    }
    return { state: 'restored', guild: g };
  }

  // Вышедший/исключённый игрок не должен оставаться в гарнизоне фортов:
  // «мёртвая душа» держала слот защиты и бонус защиты чужого альянса.
  function removeFromFortDefense(userId) {
    for (const fort of alliance.getAllianceWorld().forts) {
      if (Array.isArray(fort.defense) && fort.defense.some((s) => s.userId === userId)) {
        fort.defense = fort.defense.filter((s) => s.userId !== userId);
      }
    }
  }

  // Список гильдий для просмотра/вступления
  app.get('/api/guild/list', async (req, res) => {
    // Свежее состояние кланов (казна/босс/война) — иначе тёплый инстанс
    // отдаёт blob со своего cold start (фикс «откатов после reload»).
    if (refreshGuilds) await refreshGuilds();
    // Мощь гильдии считаем тем же способом, что и гильд-лидерборд
    // (buildGuildLeaderboard: ростер по guildId из всех юзеров, fallback на
    // g.members, сумма heroPower членов). Один проход по юзерам на весь список —
    // индексируем по id, чтобы не было O(гильдии × юзеры).
    const powerByGuild = {};
    const gloryByGuild = {};
    for (const row of buildGuildLeaderboard(guilds, users, heroPower, Number.MAX_SAFE_INTEGER)) {
      powerByGuild[row.id] = row.totalPower;
      gloryByGuild[row.id] = row.glory;
    }
    const list = Object.values(guilds)
      .filter((g) => g.id)
      .map((g) => {
        const ag = alliance.ensureAllianceGuild(g);
        return {
          id: g.id,
          name: g.name,
          tag: ag.tag,
          icon: ag.emblem?.symbol || g.icon,
          emblem: ag.emblem,
          memberCount: g.members.length,
          maxMembers: alliance.maxMembersForAlliance(ag),
          bossLevel: g.boss?.level ?? 1,
          level: ag.level,
          // Слава альянса — СУММА славы участников (1.9.32, решение владельца).
          // Это рейтинговая величина; gloryXp остаётся опытом уровня и в
          // рейтинге не участвует, иначе получилось бы два разных «показателя
          // славы» в одном экране.
          glory: gloryByGuild[g.id] || 0,
          joinMode: ag.joinMode,
          minLordLevel: ag.minLordLevel,
          totalPower: powerByGuild[g.id] || 0,
          // Военные очки текущей войны (guild.warPoints как поля в модели нет —
          // очки живут в activeWar.points). Нет активной войны → 0.
          ratingPoints: g.activeWar?.points?.[g.id] || 0,
          activityStars: alliance.ensureGuildActivity(ag).stars || 0,
          language: g.language || 'en',
        };
      })
      .sort((a, b) => b.memberCount - a.memberCount);
    res.json({ guilds: list });
  });

  // Инфо о своей гильдии
  app.get('/api/guild/mine/:userId', async (req, res) => {
    const user = users[req.params.userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    if (!user.guildId || !guilds[user.guildId]) return res.json({ guild: null });
    // Свежее состояние клана (босс/казна/война): чтение с троттлом из KV —
    // главный фикс «откатов после reload» (прод, 28.08).
    if (refreshGuilds) await refreshGuilds();
    const g = guilds[user.guildId];
    // Свежий босс спавнится с базовым HP — пересчитываем от силы альянса один раз.
    if (g.boss?.powerPending) await scaleRaidBossHp(g, g.boss);
    // Serverless: профили части участников могли не попасть в память этого
    // инстанса. Догружаем недостающих из KV через общий хелпер (кэш в users,
    // троттлинг 45с на гильдию — см. alliance.ensureGuildMembersLoaded):
    // и участников (g.members), и тех, кто бил босса (damageLog) — вторые могли
    // выпасть из members (десинк) и не отображаться.
    const needIds = [...new Set([...(g.members || []), ...Object.keys(g.boss?.damageLog || {})])];
    await alliance.ensureGuildMembersLoaded(g, users, findUser, { extraIds: Object.keys(g.boss?.damageLog || {}) });
    // Реконсил ростера: кто состоит в этой гильдии (guildId), но выпал из members —
    // возвращаем, чтобы список участников был полным. Кикнутых (tombstone
    // guild.kicked) НЕ воскрешаем — исключение осознанное (1.6.0).
    const agSelfHeal = alliance.ensureAllianceGuild(g);
    for (const uid of needIds) {
      const u = users[uid];
      if (u && u.guildId === g.id && !(g.members || []).includes(uid) && !agSelfHeal.kicked?.[uid]) {
        g.members = g.members || [];
        g.members.push(uid);
        const ag = alliance.ensureAllianceGuild(g);
        if (!ag.memberRoles[uid]) ag.memberRoles[uid] = alliance.ALLIANCE_ROLES.RECRUIT;
        if (!ag.memberStats[uid]) ag.memberStats[uid] = { gloryDonated: 0, gloryEarned: 0, joinedAt: Date.now() };
      }
    }
    // Слава по итогам войны (1.9.32): каждый применяет СВОЮ строку журнала сам,
    // при заходе в альянс. Так мы не пишем в чужие профили из одного запроса —
    // на serverless это верный способ потерять чужой прогресс.
    const gloryDelta = glory.applyPendingGlory(user, g);
    if (gloryDelta) await saveDataToDisk(user.id);

    const guild = publicGuild(g, null, user.id);
    const bossLeft = bossAttemptsRemaining(user);
    if (guild.boss) {
      guild.boss.attacksRemaining = bossLeft;
      guild.boss.recoverUntil = user.guildBossStats?.recoverUntil || 0;
    }
    // Блок «Сегодня» на обзоре (1.9.22): арена, атаки босса и помощь — те же
    // дневные лимиты, что уже ограничивают игрока, а не отдельные счётчики.
    // arenaMax — персональный кап (maxFor): у Elite сезонного пропуска он 15,
    // а не 10, иначе кольцо арены на обзоре врёт владельцам Elite.
    guild.today = alliance.todayActivityFor(user, {
      arenaLeft: pvpEnergy.get(user),
      arenaMax: pvpEnergy.maxFor(user),
      bossAttacksLeft: bossLeft,
    });
    res.json({ guild });
  });

  // Создать альянс
  app.post('/api/guild/create', async (req, res) => {
    try {
      const { status, body } = await withConflictRetry(req.body.userId, async (user) => {
        const { name, icon, tag, emblem, joinMode } = req.body;
        if (!user) return { status: 404, body: { error: 'not found' } };
        // Членство проверяем через resolveMembershipDesync: гильдия жива, а
        // записи в members нет — это desync (старое «висячий guildId → стереть»
        // добивало невиновных, кейс Demskii02), восстанавливаем, а не стираем.
        const ms = resolveMembershipDesync(user);
        if (ms.state === 'member') {
          return { status: 400, body: { error: 'already in guild' } };
        }
        if (ms.state === 'restored') {
          alliance.removeFromOtherGuilds(guilds, user.id, user.guildId); // 1.9.10: чистим призраков
          await saveDataToDisk(user.id); // персистим восстановленный ростер
          return { status: 400, body: { error: 'already in guild', code: 'GUILD_MEMBERSHIP_RESTORED' } };
        }
        // 'cleared' — гильдии нет (или игрок кикнут): ссылка уже снята, создавать можно.
        if (!name || !name.trim()) return { status: 400, body: { error: 'name required' } };
        // Фильтр <> как в lord-name: название рендерится в чужих интерфейсах.
        if (/[<>]/.test(name)) {
          return { status: 400, body: { error: 'Недопустимые символы в названии', code: 'GUILD_NAME_INVALID' } };
        }

        alliance.ensureUserAllianceFields(user);
        const lordLevel = user.lordLevel || 1;
        const freeCreate = lordLevel >= alliance.CREATE_FREE_LORD_LEVEL;
        if (!freeCreate) {
          const charge = ac.chargeResources(user, { crystals: alliance.CREATE_COST_CRYSTALS }, {
            actionType: 'guild_create',
            requestId: req.securityContext?.requestId,
          });
          if (!charge.ok) {
            return {
              status: 400,
              body: {
                error: `Нужно ${alliance.CREATE_COST_CRYSTALS}💎 или уровень Лорда ${alliance.CREATE_FREE_LORD_LEVEL}+`,
                code: 'ALLIANCE_CREATE_COST',
              },
            };
          }
          // Повтор requestId при вытесненном replay-кэше: списание задедуплено
          // (idempotentReplay — ресурсы НЕ сняты повторно), гильдию не создаём
          // заново — иначе создание клана становилось бы бесплатным.
          if (charge.idempotentReplay) {
            return {
              status: 200,
              body: { user: publicState(user), idempotentReplay: true },
            };
          }
        }

        const guild = createGuild(name.trim(), icon, user.id, { tag, emblem, joinMode });
        user.guildId = guild.id;
        // 1.9.10: новый клан — единственный: чистим призраков в других members.
        alliance.removeFromOtherGuilds(guilds, user.id, guild.id);
        await saveDataToDisk(user.id);
        await alliance.ensureGuildMembersLoaded(guild, users, findUser);
        return { status: 200, body: { guild: publicGuild(guild), user: publicState(user) } };
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  // Вступить в альянс.
  // Обёрнуто в withConflictRetry (как /create): per-user KV-lock закрывает
  // почти всю гонку двойного вступления, но запрос может жить дольше 30с TTL
  // лока — тогда второй join того же игрока проходит по свежему профилю, а
  // первый ловит STORAGE_CONFLICT на save. Без retry первый отвечал бы 503,
  // уже добавив игрока в members своей гильдии (запись blob могла пройти) —
  // «призрак» в двух кланах сразу. Поэтому: retry на свежем профиле + откат
  // членства, добавленного прошлой попыткой.
  app.post('/api/guild/join', async (req, res) => {
    try {
      const { userId, guildId } = req.body;
      // Харнесы без withConflictRetry (старые тесты kick/join) — деградируем
      // до одного прогона op, как роут работал до обёртки.
      const conflictRetry = typeof withConflictRetry === 'function'
        ? withConflictRetry
        : (async (_id, op) => op(users[_id]));
      // Гильдия, в members которой ЭТОТ запрос добавил игрока. Между попытками
      // retry профиль перечитывается; если в свежей копии игрок уже в ДРУГОЙ
      // гильдии — наше членство призрачное и подлежит откату.
      let touchedGuildId = null;
      const rollbackGhostMembership = async () => {
        const gid = touchedGuildId;
        touchedGuildId = null;
        if (!gid) return;
        const fresh = users[userId];
        if (fresh?.guildId === gid) return; // вступление подтверждено — не трогаем
        const g = guilds[gid];
        if (!g || !(g.members || []).includes(userId)) return;
        g.members = g.members.filter((m) => m !== userId);
        const ag = alliance.ensureAllianceGuild(g);
        delete ag.memberRoles[userId];
        delete ag.memberStats[userId];
        await saveDataToDisk();
      };

      const { status, body } = await conflictRetry(userId, async (user) => {
        const guild = guilds[guildId];
        if (!user) return { status: 404, body: { error: 'user not found' } };
        if (!guild) return { status: 404, body: { error: 'guild not found' } };
        // Членство проверяем через resolveMembershipDesync (как в /create):
        // гильдия жива, а записи в members нет — desync, восстанавливаем членство,
        // а не стираем привязку. Стёртую ссылку чистим только если гильдия пропала.
        const ms = resolveMembershipDesync(user);
        if (ms.state === 'member') {
          return { status: 400, body: { error: 'already in guild' } };
        }
        if (ms.state === 'restored') {
          alliance.removeFromOtherGuilds(guilds, userId, user.guildId); // 1.9.10: чистим призраков
          await saveDataToDisk(user.id); // персистим восстановленный ростер
          return { status: 400, body: { error: 'already in guild', code: 'GUILD_MEMBERSHIP_RESTORED' } };
        }

        const ag = alliance.ensureAllianceGuild(guild);
        // 1.6.0: tombstone — исключённый Магистром не возвращается самовступлением.
        if (ag.kicked?.[userId]) {
          return { status: 403, body: { error: 'Вы исключены из этого альянса', code: 'GUILD_KICKED' } };
        }
        if ((user.lordLevel || 1) < (ag.minLordLevel || 1)) {
          return { status: 400, body: { error: `Минимальный уровень Лорда: ${ag.minLordLevel}` } };
        }
        if (guild.members.length >= alliance.maxMembersForAlliance(ag)) {
          return { status: 400, body: { error: 'guild full' } };
        }

        if (ag.joinMode === alliance.JOIN_MODES.APPLICATION) {
          if ((ag.applications || []).some((a) => a.userId === userId)) {
            return { status: 400, body: { error: 'Заявка уже отправлена' } };
          }
          ag.applications.push({ userId, at: Date.now() });
          await saveDataToDisk();
          return { status: 200, body: { pending: true, message: 'Заявка отправлена' } };
        }

        // includes-гард: при CAS-retry первая попытка могла уже добавить игрока
        // (запись blob прошла, профильный CAS — нет) — дубль в members недопустим.
        if (!guild.members.includes(userId)) guild.members.push(userId);
        touchedGuildId = guild.id;
        user.guildId = guild.id;
        ag.memberRoles[userId] = alliance.ALLIANCE_ROLES.RECRUIT;
        ag.memberStats[userId] = { gloryDonated: 0, gloryEarned: 0, joinedAt: Date.now() };
        // 1.9.10: призраков больше не будет — вычищаем из members других кланов.
        alliance.removeFromOtherGuilds(guilds, userId, guild.id);
        // await обязателен: конфликт CAS должен уйти в withConflictRetry,
        // а не в persistMiddleware как 503 после «удачного» ответа.
        await saveDataToDisk(user.id);
        // Инвариант после save: актуальный профиль (users[userId] — ссылка могла
        // быть заменена перезагрузкой) обязан указывать на целевую гильдию.
        // Расходиться может при конкурентной перезаписи профиля — тогда
        // членство откатываем, игрок не должен числиться в двух кланах.
        if (users[userId]?.guildId !== guild.id) {
          await rollbackGhostMembership();
          return { status: 409, body: { error: 'Конфликт вступления — повторите', code: 'GUILD_JOIN_CONFLICT' } };
        }
        // Вступивший сразу видит ПОЛНЫЙ состав: догружаем профили членов из KV
        // (serverless-память видит не всех) — см. alliance.ensureGuildMembersLoaded.
        await alliance.ensureGuildMembersLoaded(guild, users, findUser);
        return { status: 200, body: { guild: publicGuild(guild) } };
      });
      // Гонка join (истёкший TTL лока): retry увидел игрока уже в ДРУГОЙ
      // гильдии — сносим членство, добавленное нашей первой попыткой.
      await rollbackGhostMembership();
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  /**
   * Распустить альянс (1.9.31, вкладка «Настройки» пакета alliance-internal-v2).
   *
   * Действие необратимое, поэтому: только Магистр, обязательное подтверждение
   * точным названием альянса и запрет во время активной войны — иначе война
   * осталась бы с несуществующей стороной. Чужие профили сохраняются через
   * saveSecondaryUser с повторным наложением, как в kick.
   */
  app.post('/api/guild/disband', async (req, res) => {
    try {
      const { userId, confirmName } = req.body || {};
      const user = users[userId];
      if (!user) return res.status(404).json({ error: 'not found' });
      const guild = guilds[user.guildId];
      if (!guild) return res.status(400).json({ error: 'not in a guild' });
      const ag = alliance.ensureAllianceGuild(guild);
      if (!alliance.isMagister(ag, userId)) return res.status(403).json({ error: 'Только Магистр' });
      if (String(confirmName || '').trim() !== String(guild.name || '').trim()) {
        return res.status(400).json({ error: 'Название не совпадает', code: 'ALLIANCE_DISBAND_NAME' });
      }
      if (guild.activeWar) {
        return res.status(400).json({ error: 'Нельзя распустить альянс во время войны', code: 'ALLIANCE_DISBAND_WAR' });
      }

      const members = [...(guild.members || [])];
      const guildId = guild.id;
      delete guilds[guildId];
      user.guildId = null;
      await saveDataToDisk(userId);
      for (const memberId of members) {
        if (memberId === userId) continue;
        const target = users[memberId];
        if (target && target.guildId === guildId) target.guildId = null;
        if (typeof saveSecondaryUser === 'function') {
          await saveSecondaryUser(memberId, (fresh) => {
            if (fresh.guildId === guildId) fresh.guildId = null;
          });
        }
      }
      res.json({ ok: true, disbanded: guildId, members: members.length });
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  /**
   * Мои заявки (1.9.31, вкладка «МОИ ЗАЯВКИ» пакета alliance-complete-pack).
   *
   * Единственный источник правды по ОЖИДАЮЩИМ заявкам — сами альянсы
   * (guild.applications): дублировать их в профиль игрока нельзя, иначе списки
   * разойдутся. Решённые заявки живут в профиле заявителя (его же записывает
   * приём/отказ), потому что в альянсе их уже нет.
   */
  app.get('/api/guild/applications/:userId', async (req, res) => {
    const userId = req.params.userId;
    const user = users[userId] || (findUser ? await findUser(userId) : null);
    if (!user) return res.status(404).json({ error: 'not found' });

    const now = Date.now();
    // Решённые заявки старше двух недель (и сверх десяти записей) вымываем —
    // раньше «Отклонена»/«Истекла» висели в списке вечно, и убрать их было
    // нельзя. Самозалечивание при чтении, миграция не нужна.
    if (Array.isArray(user.allianceApplications) && user.allianceApplications.length) {
      const RESOLVED_KEEP_MS = 14 * 24 * 60 * 60 * 1000;
      const kept = user.allianceApplications
        .filter((r) => now - (r.resolvedAt || r.at || 0) <= RESOLVED_KEEP_MS)
        .slice(-10);
      if (kept.length !== user.allianceApplications.length) {
        user.allianceApplications = kept;
        saveDataToDisk();
      }
    }
    const rows = [];
    for (const g of Object.values(guilds)) {
      const app_ = (g.applications || []).find((a) => a.userId === userId);
      if (!app_) continue;
      const ag = alliance.ensureAllianceGuild(g);
      const expired = now - (app_.at || 0) > alliance.APPLICATION_TTL_MS;
      rows.push({
        guildId: g.id,
        name: g.name,
        tag: ag.tag,
        emblem: ag.emblem,
        level: ag.level,
        at: app_.at || 0,
        expiresAt: (app_.at || 0) + alliance.APPLICATION_TTL_MS,
        status: expired ? 'expired' : 'pending',
      });
    }
    for (const row of user.allianceApplications || []) {
      // Решённые: если игрок подал в тот же альянс заново, свежая запись уже
      // пришла из guild.applications — старую не показываем дважды.
      if (rows.some((r) => r.guildId === row.guildId)) continue;
      const g = guilds[row.guildId];
      const ag = g ? alliance.ensureAllianceGuild(g) : null;
      rows.push({
        guildId: row.guildId,
        name: g?.name || row.name || row.guildId,
        tag: ag?.tag || row.tag || '',
        emblem: ag?.emblem || row.emblem || null,
        level: ag?.level || row.level || 1,
        at: row.at || 0,
        resolvedAt: row.resolvedAt || 0,
        status: row.status,
      });
    }
    rows.sort((a, b) => (b.resolvedAt || b.at) - (a.resolvedAt || a.at));
    res.json({ applications: rows });
  });

  /** Отозвать СВОЮ ожидающую заявку. Решённую отменять нечего. */
  app.post('/api/guild/application/cancel', async (req, res) => {
    const { userId, guildId } = req.body || {};
    const user = users[userId] || (findUser ? await findUser(userId) : null);
    if (!user) return res.status(404).json({ error: 'not found' });
    const guild = guilds[guildId];
    if (!guild) return res.status(404).json({ error: 'guild not found' });
    const idx = (guild.applications || []).findIndex((a) => a.userId === userId);
    if (idx < 0) return res.status(404).json({ error: 'Заявка не найдена' });
    guild.applications.splice(idx, 1);
    saveDataToDisk();
    res.json({ ok: true, guildId });
  });

  // Покинуть гильдию
  app.post('/api/guild/leave', (req, res) => {
    const { userId } = req.body;
    const user = users[userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    const guild = guilds[user.guildId];
    if (!guild) {
      // Висячий guildId (гильдия пропала) — чистим ссылку, чтобы игрок не застрял.
      if (user.guildId) { user.guildId = null; saveDataToDisk(); }
      return res.json({ ok: true });
    }

    guild.members = guild.members.filter(id => id !== userId);
    user.guildId = null;
    removeFromFortDefense(userId);

    // передаём владение следующему участнику, если владелец ушёл
    if (guild.ownerId === userId && guild.members.length > 0) {
      guild.ownerId = guild.members[0];
    }
    // если гильдия опустела — удаляем
    if (guild.members.length === 0) {
      delete guilds[guild.id];
    }

    saveDataToDisk();
    res.json({ ok: true });
  });

  // Исключить участника из гильдии (только владелец/Магистр)
  app.post('/api/guild/kick', async (req, res) => {
    try {
      const { userId, targetUserId } = req.body;
      const user = users[userId];
      // 1.9.4: цель догружаем из KV/файла, если её нет в памяти инстанса —
      // раньше кик офлайн-игрока на холодном инстансе отвечал 404.
      const target = users[targetUserId] || (findUser ? await findUser(targetUserId) : null);
      if (!user) return res.status(404).json({ error: 'not found' });
      if (!target) return res.status(404).json({ error: 'target not found' });
      const guild = guilds[user.guildId];
      if (!guild) return res.status(400).json({ error: 'not in a guild' });
      if (userId === targetUserId) return res.status(400).json({ error: 'Нельзя исключить себя' });
      if (targetUserId === guild.ownerId) return res.status(400).json({ error: 'Нельзя исключить владельца' });
      const ag = alliance.ensureAllianceGuild(guild);
      if (!alliance.isMagister(ag, userId)) return res.status(403).json({ error: 'Только Магистр' });
      if (target.guildId !== guild.id || !guild.members.includes(targetUserId)) {
        return res.status(400).json({ error: 'Не в альянсе' });
      }

      guild.members = guild.members.filter(id => id !== targetUserId);
      target.guildId = null;
      delete ag.memberRoles[targetUserId];
      delete ag.memberStats[targetUserId];
      // 1.6.0: tombstone — self-heal ростера (/mine, boss/attack), самовступление
      // (join) и приём заявки (application/resolve) не воскрешают исключённого.
      ag.kicked[targetUserId] = Date.now();
      removeFromFortDefense(targetUserId);

      // 1.6.0: кик персистится ОБОИМ профилям с await — раньше saveDataToDisk()
      // без аргументов сохранял только профиль запросившего, цель теряла
      // guildId=null после cold start, а self-heal возвращал её в members.
      // 1.9.4: цель — вторичный профиль: CAS-безопасное сохранение с повторным
      // наложением мутации на свежую копию (прогресс цели не откатывается).
      await saveDataToDisk(userId);
      if (typeof saveSecondaryUser === 'function') {
        await saveSecondaryUser(targetUserId, (fresh) => {
          if (fresh.guildId === guild.id) fresh.guildId = null;
        });
      } else {
        await saveDataToDisk(targetUserId);
      }
      await alliance.ensureGuildMembersLoaded(guild, users, findUser);
      res.json({ ok: true, guild: publicGuild(guild) });
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  // Атаковать гильд-босса подземелья.
  // Тело вынесено в op для replay-обёртки (как /api/alliance/forts/attack):
  // повтор requestId возвращает кэшированный ответ без двойного урона и наград,
  // а сохранение идёт через await — конфликт CAS честно уходит в respondPersistError.
  async function guildBossAttackOp(req, user, markResult) {
    const { userId } = req.body;
    if (!user) return { status: 404, body: { error: 'not found' } };
    // Форс-свежее состояние клана перед мутацией: урон по боссу должен
    // ложиться на актуальную копию, а не на blob с cold start (фикс «откатов»).
    if (refreshGuilds) await refreshGuilds({ force: true });
    const guild = guilds[user.guildId];
    if (!guild) return { status: 400, body: { error: 'not in a guild' } };
    // Самоисцеление ростера: игрок бьёт босса по своему guildId, но мог выпасть из
    // guild.members (десинк после clobber blob'а) — тогда он не отображался среди
    // участников. Возвращаем его в members, чтобы альянс видел всех, кто состоит.
    // 1.6.0: кикнутых (tombstone guild.kicked) не воскрешаем.
    if (!(guild.members || []).includes(userId) && !alliance.ensureAllianceGuild(guild).kicked?.[userId]) {
      guild.members = guild.members || [];
      guild.members.push(userId);
      const ag = alliance.ensureAllianceGuild(guild);
      if (!ag.memberRoles[userId]) ag.memberRoles[userId] = alliance.ALLIANCE_ROLES.RECRUIT;
      if (!ag.memberStats[userId]) ag.memberStats[userId] = { gloryDonated: 0, gloryEarned: 0, joinedAt: Date.now() };
    }

    // Выбор отряда: 0 — боевой (user.battleTeam), 1–2 — отряды со вкладки «Герои».
    const rawSquad = req.body.squadIndex;
    const squadIndex = rawSquad === undefined || rawSquad === null ? 0 : Number(rawSquad);
    if (!Number.isInteger(squadIndex) || squadIndex < 0 || squadIndex > 2) {
      return { status: 400, body: { error: 'Некорректный номер отряда', code: 'SQUAD_INDEX_INVALID' } };
    }

    let squadUids;
    if (squadIndex === 0) {
      const teamCheck = requireServerBattleTeam(user);
      if (!teamCheck.ok) return { status: teamCheck.status, body: { error: teamCheck.error, code: teamCheck.code } };
      squadUids = teamCheck.heroUids;
    } else {
      const mining = requireSquadNotMining(user, squadIndex);
      if (!mining.ok) return { status: 400, body: { error: mining.error, code: mining.code } };
      // Отряд хранится слотами (1.9.88) — пустые слоты в бой не берём.
      squadUids = (ensureSquads(user)[squadIndex] || []).filter(Boolean);
      if (!squadUids.length) {
        return { status: 400, body: { error: `Отряд ${squadIndex + 1} пуст — собери его во вкладке «Герои»`, code: 'SQUAD_EMPTY' } };
      }
    }

    const now = Date.now();
    const boss = refreshRaidBoss(guild, now);
    // Свежий босс (новый цикл) — пересчитываем HP от силы альянса до проверок.
    if (boss.powerPending) await scaleRaidBossHp(guild, boss);
    // Уровень босса на момент удара — личная награда и kill-награда считаются
    // по нему, до возможного инкремента уровня при убийстве.
    const bossLevelAtHit = boss.level;
    // CAS-retry: shared-мутации guild blob (урон по боссу, казна, слава,
    // rewardAll участникам рейда) не откатываются вместе с профилем атакующего.
    // Помечаем их requestId в blob (как war/raid): при повторе op применяются
    // только user-side мутации, двойного урона/наград нет.
    const ag = alliance.ensureAllianceGuild(guild);
    const requestId = req.securityContext?.requestId;
    const prevShared = alliance.readGuildProcessed(ag, requestId);
    const sharedApplied = Boolean(prevShared);
    // sharedApplied: босс мёртв от первой попытки — это retry, не новая атака,
    // 409 отнимал бы у атакующего его rewardAll.
    if (!boss.active && !sharedApplied) {
      return { status: 409, body: { error: boss.hp <= 0 ? 'Босс уже повержен. Новый рейд начнётся позже' : 'Рейдовый босс сейчас отсутствует', code: 'GUILD_BOSS_INACTIVE' } };
    }
    user.guildBossStats = user.guildBossStats || { lastAt: 0, dailyCount: 0, dailyDate: '' };
    const today = new Date().toISOString().slice(0, 10);
    if (user.guildBossStats.dailyDate !== today) {
      user.guildBossStats.dailyCount = 0;
      user.guildBossStats.dailyDate = today;
    }
    // Отряд восстанавливается после поражения — бить босса им нельзя.
    if ((user.guildBossStats.recoverUntil || 0) > now) {
      const waitSec = Math.ceil((user.guildBossStats.recoverUntil - now) / 1000);
      return { status: 429, body: { error: `Отряд восстанавливается после поражения. Повтор через ${waitSec} сек`, code: 'SQUAD_RECOVERING', waitSec, recoverUntil: user.guildBossStats.recoverUntil } };
    }
    if (user.guildBossStats.dailyCount >= GUILD_BOSS_DAILY_MAX) {
      return { status: 429, body: { error: 'Дневной лимит ударов по боссу исчерпан', code: 'GUILD_BOSS_DAILY_LIMIT' } };
    }
    if (now - (user.guildBossStats.lastAt || 0) < GUILD_BOSS_COOLDOWN_MS) {
      const waitSec = Math.ceil((GUILD_BOSS_COOLDOWN_MS - (now - user.guildBossStats.lastAt)) / 1000);
      return { status: 429, body: { error: `Подождите ${waitSec} сек перед следующим ударом`, code: 'GUILD_BOSS_COOLDOWN' } };
    }

    applyPassiveIncome(user);

    const built = buildPlayerBattleTeam(user, { isPvp: false, heroUids: squadUids });
    if (!built.ok) return { status: built.status || 400, body: { error: built.error, code: built.code } };
    const { team: buffedTeamSyn, heroUids } = built;

    // 1.8.0: частичная выплата за проваленный прошлый цикл (босс пережил окно).
    // Платится один раз при первой атаке нового цикла; чужие профили сохраняются
    // внутри через saveSecondaryUser (CAS), атакующий — общим saveDataToDisk
    // ниже (его op ещё мутирует: hitGold, попытки). Маркер одноразовый —
    // CAS-retry не платит дважды.
    const partialPaidUserIds = await payPartialBossPayout(guild, { skipSecondaryIds: new Set([userId]) });

    const bossStat = (v) => Math.round(v * GUILD_BOSS_STAT_MULT);
    const bossTeam = [{
      name: boss.name,
      nameKey: boss.nameKey || null,
      image: boss.battleImage || BOSS_BATTLE_IMAGE, // боевая стойка; протекает в teamBResult через serializeSide → спрайт босса в BattleScene
      isBoss: true,
      stats: { str: bossStat(40 + boss.level * 22), int: bossStat(20 + boss.level * 14), sta: bossStat(60 + boss.level * 30), agi: bossStat(15 + boss.level * 8), acc: bossStat(15 + boss.level * 8) },
      maxHp: boss.hp, // текущее HP босса — общий пул на всю гильдию
      role: 'boss',
      level: 99,
      // 4 скила — синхронно с теми, что показывает publicAlliance (alliance.js boss.skills)
      skills: [
        { slot: 1, id: 'cleave', name: 'Кровокованный раскол', nameKey: 'alliance.bossSkills.cleave', icon: '/images/alliance/boss/skill-cleave.webp', unlockLevel: 1, damagePct: 175, healPct: 0, cooldown: 2, level: Math.min(20, boss.level) },
        { slot: 2, id: 'chains', name: 'Цепи погибели', nameKey: 'alliance.bossSkills.chains', icon: '/images/alliance/boss/skill-chains.webp', unlockLevel: 1, damagePct: 120, healPct: 0, cooldown: 3, level: Math.min(20, boss.level) },
        { slot: 3, id: 'rage', name: 'Багровая ярость', nameKey: 'alliance.bossSkills.rage', icon: '/images/alliance/boss/skill-rage.webp', unlockLevel: 1, damagePct: 150, healPct: 0, cooldown: 4, level: Math.min(20, boss.level) },
        { slot: 4, id: 'heart', name: 'Сердце колосса', nameKey: 'alliance.bossSkills.heart', icon: '/images/alliance/boss/skill-heart.webp', unlockLevel: 1, damagePct: 0, healPct: 12, cooldown: 5, level: Math.min(20, boss.level) },
      ],
    }];

    // Детерминированный seed (как в фортах/рейдах): requestId делает бой
    // воспроизводимым при conflict-retry, battleLogHash — аудируемым.
    const result = simulateBattle(buffedTeamSyn, bossTeam, null, {
      seed: `guild_boss_${userId}_${requestId || now}`,
      maxRounds: BOSS_BATTLE_ROUNDS,
    });
    const battleLogHash = hashBattleLog(result);
    applyBattleDmg(user, heroUids, 0.7, { won: true });

    // Поражение — отряд уходит на восстановление. Попытка при этом расходуется
    // (бой состоялся; иначе проигрыши были бы бесплатными разведками кулдауна).
    user.guildBossStats.recoverUntil = result.winner !== 'A' ? now + GUILD_BOSS_RECOVER_MS : 0;

    // Считаем реальный урон, нанесённый боссу в этом бою — по стороне боя (B),
    // а не по совпадению имени: имя героя игрока могло совпасть с именем босса
    // (как в фортах, routes/alliance.js fortAttackOp).
    // ТОЛЬКО положительный урон по боссу. Раньше суммировались все события стороны
    // B, включая САМОЛЕЧЕНИЕ босса («Сердце колосса») — при активном хиле сумма
    // становилась отрицательной → actualDmg<0 → boss.hp РОС (доходил до миллионов),
    // а вклад в damageLog уходил в минус. Хил/щиты не уменьшают нанесённый урон.
    const dmgDealt = result.log
      .filter(e => e.targetSide === 'B')
      .reduce((s, e) => s + Math.max(0, Number(e.damage) || 0), 0);

    // Кап на один удар — без него сильный отряд убивал босса 1 уровня первой
    // атакой (80k HP), рейд закрывался и «5 попыток» превращались в одну.
    const cappedDmg = Math.min(dmgDealt, Math.ceil(boss.maxHp * GUILD_BOSS_MAX_DMG_PCT));

    let actualDmg;
    let defeated = false;
    let rewardAll = null;
    let bossChestDrop = null;
    // Личная награда за удар (1.8.0) и kill-награда атакующего — в маркере
    // shared-мутации, чтобы CAS-retry начислил ровно те же суммы.
    let hitGold;
    let attackerReward = null;
    let attackerChest = false;
    // Получатели kill-награды, сохранённые через saveSecondaryUser (CAS) —
    // их исключаем из финального saveDataToDisk (двойная запись одного
    // профиля дала бы лишний CAS-конфликт).
    const killSecondaryUids = new Set();

    if (sharedApplied) {
      // CAS-retry: урон по боссу, damageLog, казна, слава и rewardAll участникам
      // уже применены первой попыткой и пережили конфликт в blob. Итог боя берём
      // из маркера — ответ совпадает с первой попыткой. Атакующему доначисляем
      // его долю rewardAll: его профиль перечитан свежим, награда в нём не
      // сохранилась (иначе replay-кэш вернул бы ответ без повторного op).
      actualDmg = prevShared.damage || 0;
      defeated = Boolean(prevShared.defeated);
      rewardAll = prevShared.rewardAll || null;
      hitGold = prevShared.hitGold ?? (300 + 100 * bossLevelAtHit) * ECON_SCALE;
      const retryReward = prevShared.attackerReward || rewardAll;
      if (defeated && retryReward) {
        // Профиль перечитан свежим (выдача первой попытки не сохранилась) —
        // начисляем заново через ledger; кап пересчитается от персистентного
        // дневного счётчика и даст ту же сумму, что в первой попытке.
        grantBossKillReward(user, retryReward, { requestId, guildId: guild.id, cycle: boss.cycle, rank: 'retry' });
        ensureUserMaterials(user);
        // Усиленный сундук — топ-3 по урону (старые маркеры без флага — как раньше).
        if (prevShared.attackerChest !== false) bossChestDrop = grantBossChestDrop(user, 'enhanced');
      }
    } else {
      actualDmg = Math.max(0, Math.min(cappedDmg, boss.hp)); // урон боссу не бывает отрицательным
      boss.hp = Math.max(0, Math.min(boss.maxHp, boss.hp - actualDmg)); // HP не превышает maxHp и не уходит в минус
      // Ключ создаём только при ненулевом уроне: иначе добивший уже мёртвого
      // босса (проигравший гонку kill, actualDmg=0) попадал в damageLog с 0
      // и забирал место (×1.25) в ЕДИНСТВЕННОЙ раздаче kill-награды.
      if (actualDmg > 0 || boss.damageLog[userId] != null) {
        boss.damageLog[userId] = Math.max(0, (boss.damageLog[userId] || 0) + actualDmg);
      }
      // 1.8.0: личная награда за удар по уровню босса на момент удара.
      hitGold = (300 + 100 * bossLevelAtHit) * ECON_SCALE;

      if (boss.hp <= 0) {
        defeated = true;
        // Гонка убийства: два инстанса (или два запроса на одном — второй вошёл
        // в ветку с boss.hp уже 0) могут добить босса одновременно, а
        // mergeGuildBoss сливает их без конфликта → kill-награда всем ×2.
        // Атомарный claim на цикл босса: награды раздаёт только победитель
        // claim'а; проигравший сохраняет лишь свой урон (уже применён выше).
        const killClaim = await claimGuildBossKill(guild.id, boss.cycle, { bossRef: boss });
        if (!killClaim.claimed) {
          // Убийство уже оплачено другим инстансом: defeatedCount/level и
          // rewardAll НЕ трогаем — они приедут с чужой записью через merge.
          boss.active = false;
        } else {
        // Стэш для release: если запрос упадёт ДО персиста (503), роут
        // освободит ключ — иначе kill-награда цикла не выплачивалась бы никому.
        req._guildBossKillClaim = { guildId: guild.id, cycle: boss.cycle, bossRef: boss };
        boss.defeatedCount += 1;
        rewardAll = bossKillReward(bossLevelAtHit);
        // Уровень растёт после подсчёта награды: следующий цикл рейда
        // (refreshRaidBoss → newRaidBoss) спавнит босса сильнее.
        boss.level += 1;
        // Награда за убийство — всем из damageLog с бонусом за место по урону:
        // топ-1 +50%, топ-2-3 +25%; усиленный сундук — топ-3 (не добившему).
        // На serverless профиль участника мог ни разу не попасть на этот инстанс,
        // поэтому грузим из KV/файла, а не только из in-memory users[uid] — иначе
        // награда терялась навсегда. Загрузка — ОДНИМ mget (аудит 1-9): раньше
        // каждый участник тянулся отдельным findUser (до 50 round-trip'ов на
        // убийство). Чужие профили сохраняются через saveSecondaryUser (CAS +
        // reapply, §18), а не общим saveDataToDisk со stale-копии.
        const ranking = Object.entries(boss.damageLog)
          .map(([uid, dmg]) => ({ uid, dmg: Math.max(0, Number(dmg) || 0) }))
          .sort((a, b) => b.dmg - a.dmg);
        const batch = await batchLoadUsers(ranking.map((r) => r.uid).filter((uid) => uid !== userId));
        const killSecondary = [];
        for (const [rank, row] of ranking.entries()) {
          let m = row.uid === userId ? user : (users[row.uid] || batch[row.uid] || null);
          if (!m && row.uid !== userId) {
            try { m = await findUser(row.uid); } catch { m = null; }
          }
          if (!m?.resources) continue;
          const mult = rank === 0 ? 1.5 : (rank <= 2 ? 1.25 : 1);
          const personal = {
            gold: Math.round(rewardAll.gold * mult),
            crystals: Math.round(rewardAll.crystals * mult),
            bloodRubies: Math.round(rewardAll.bloodRubies * mult),
          };
          grantBossKillReward(m, personal, { requestId, guildId: guild.id, cycle: boss.cycle, rank });
          if (rank <= 2) {
            const drop = grantBossChestDrop(m, 'enhanced');
            if (row.uid === userId) bossChestDrop = drop;
          }
          if (row.uid === userId) {
            attackerReward = personal;
            attackerChest = rank <= 2;
          } else if (typeof saveSecondaryUser === 'function') {
            users[row.uid] = m; // saveSecondaryUser пишет копию из users-карты
            killSecondary.push({ uid: row.uid, personal, rank });
            killSecondaryUids.add(row.uid);
          }
        }
        // CAS-запись чужих профилей батчами по 25: при конфликте reapply
        // идемпотентно накладывает ТУ ЖЕ награду на свежую копию (§18.3) —
        // на свежей копии ни выдачи, ни инкремента дневного счётчика нет,
        // поэтому ledger и кап применяются ровно один раз.
        // Сундук при повторе роллится заново — дубля не будет: первая
        // попытка не сохранилась, а сам конфликт редок.
        for (let i = 0; i < killSecondary.length; i += 25) {
          await Promise.all(killSecondary.slice(i, i + 25).map(({ uid, personal, rank }) =>
            saveSecondaryUser(uid, (fresh) => {
              if (!fresh?.resources) return;
              grantBossKillReward(fresh, personal, { requestId, guildId: guild.id, cycle: boss.cycle, rank });
              if (rank <= 2) grantBossChestDrop(fresh, 'enhanced');
            })));
        }
        ensureUserMaterials(user);
        boss.active = false;
        }
      }
    }

    const bossAttackId = `guild_boss_${userId}_${now}`;
    // 1.8.0: награда за удар разделена. ЛИЧНО игроку — золото по уровню босса
    // (hitGold, начисляется ниже через anti-cheat ledger). АЛЬЯНСУ — доля урона
    // в казну (actualDmg/16, было /8) и слава в копилку прокачки.
    const treasuryGold = Math.round(actualDmg / 16) * ECON_SCALE;
    const gloryGain = Math.max(1, Math.round(actualDmg / 200));
    if (!sharedApplied) {
      ag.treasury = ag.treasury || { gold: 0, wood: 0, stone: 0, iron: 0 };
      // Кап вместимости казны — тот же, что в donateTreasury/tickFortIncome
      // (alliance.js): удар по боссу не должен переполнять склад.
      // ×ECON_SCALE: без масштаба кап 65 000 схлопывал казну в сотни тысяч.
      const treasuryCap = require('../alliance').treasuryCapacity(ag);
      ag.treasury.gold = Math.min(treasuryCap, (ag.treasury.gold || 0) + treasuryGold);
      // Слава с ударов идёт через addAllianceXp (как донат славы): уровень
      // альянса пересчитывается сразу, а не при следующем донате.
      alliance.addAllianceXp(ag, gloryGain);
      if (ag.memberStats?.[userId]) {
        ag.memberStats[userId].gloryEarned = (ag.memberStats[userId].gloryEarned || 0) + gloryGain;
      }
      // Маркер ДО saveDataToDisk: при CAS-retry shared-часть не применится
      // второй раз, а итог боя (и точная награда атакующего) восстановится
      // из маркера.
      alliance.markGuildProcessed(ag, requestId, { damage: actualDmg, defeated, rewardAll, hitGold, attackerReward, attackerChest });
    }
    // Личная награда за удар — user-side мутация: при CAS-retry профиль
    // перечитан свежим, поэтому начисляем заново (как dailyCount и слава).
    ac.applyResourceChange(user, { gold: hitGold }, {
      actionType: 'guild_boss_hit',
      requestId,
      meta: { guildId: guild.id, bossLevel: bossLevelAtHit, damage: actualDmg },
    });
    const reward = { gold: hitGold, treasuryGold, glory: gloryGain, toAlliance: true };

    user.guildBossStats.lastAt = now;
    user.guildBossStats.dailyCount += 1;
    alliance.awardAllianceActivity(user, 'boss_hit', guilds, guild.id, { sharedApplied });
    recordTokenEvent(user, 'guild_boss', bossAttackId, { damage: actualDmg });
    ac.runAntiAbuseChecks(user, 'battle', req, { route: 'guild_boss', damage: actualDmg, defeated });

    // Состав в ответе — полный: догружаем профили членов из KV (serverless).
    await alliance.ensureGuildMembersLoaded(guild, users, findUser);
    const response = {
      status: 200,
      body: {
        result,
        battleMeta: {
          mode: 'guild_boss',
          backgroundTheme: 'siege-throne',
          enemies: [{ name: boss.name, nameKey: boss.nameKey || null, image: boss.battleImage || BOSS_BATTLE_IMAGE, icon: boss.icon, isBoss: true, level: 99 }],
        },
        reward,
        damageDealt: actualDmg,
        bossAttackId,
        battleLogHash,
        defeated,
        rewardAll,
        bossChestDrop,
        attacksRemaining: Math.max(0, GUILD_BOSS_DAILY_MAX - user.guildBossStats.dailyCount),
        recoverUntil: user.guildBossStats.recoverUntil || 0,
        guild: (() => { const g = publicGuild(guild, null, userId); if (g.boss) { g.boss.attacksRemaining = bossAttemptsRemaining(user); g.boss.recoverUntil = user.guildBossStats.recoverUntil || 0; } return g; })(),
        user: publicState(user),
      },
    };
    markResult(response);
    // Сохраняем не только атакующего, но и всех из damageLog — при убийстве
    // босса им уже начислены rewardAll, а босс в guild blob умирает персистентно.
    // Плюс получатели частичной выплаты за проваленный прошлый цикл (1.8.0),
    // если они не ушли через saveSecondaryUser. Профили, сохранённые через
    // saveSecondaryUser (CAS) выше, исключаем — иначе вторая запись того же
    // профиля дала бы лишний CAS-конфликт. При CAS-конфликте оставшегося
    // профиля persistMiddleware ответит честным 503 (без молчаливого
    // «успеха»), конфликтный профиль перечитывается свежим.
    await saveDataToDisk(...new Set([
      userId,
      ...Object.keys(boss.damageLog).filter((uid) => !killSecondaryUids.has(uid)),
      ...partialPaidUserIds,
    ]));
    return response;
  }

  app.post('/api/guild/boss/attack', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(
        req.body?.userId,
        req.securityContext?.requestId,
        (user, markResult) => guildBossAttackOp(req, user, markResult),
      );
      res.status(status).json(body);
    } catch (e) {
      // Claim убийства взят, но запрос упал ДО персиста: освобождаем ключ,
      // иначе kill-награда этого цикла не досталась бы никому (claim есть,
      // а выплаты нет). После удачного ответа claim освобождать нельзя.
      if (req._guildBossKillClaim) {
        const { guildId, cycle, bossRef } = req._guildBossKillClaim;
        req._guildBossKillClaim = null;
        await releaseGuildBossKill(guildId, cycle, { bossRef }).catch(() => {});
      }
      respondPersistError(res, e);
    }
  });
}

module.exports = { registerGuildRoutes };
