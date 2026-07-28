// Гильдии + подземелье (совместный рейд-босс) — роуты вынесены из server.js.
// Расширенная альянс-система (/api/alliance/*) живёт в routes/alliance.js.
const alliance = require('../alliance');
const { buildGuildLeaderboard } = require('../leaderboards');
const { ECON_SCALE } = require('../economy');
const { hashBattleLog } = require('../battle-log');
const { capRewardCrystals } = require('../economy-limits');
const { addBloodRubies } = require('../account-talents');
const { ensureUserMaterials } = require('../materials');
const { recordTokenEvent } = require('../token-events');
const { ensureSquads } = require('../starter-heroes');
const { requireSquadNotMining } = require('../territory-squads');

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
// HP босса растёт от суммарной силы ВСЕХ членов альянса (мощь лучшего отряда
// каждого): maxHp = base(level) * (1 + totalPower / GUILD_BOSS_POWER_REF).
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
const BOSS_HP_FORMULA_VERSION = 3;
function recomputeBossHpIfStale(boss) {
  if (!boss || boss.hpFormulaVersion === BOSS_HP_FORMULA_VERSION) return;
  // Ещё не масштабирован от силы альянса — версию проставим после scaleRaidBossHp.
  if (boss.powerPending || !boss.scaledPower) return;
  if (boss.hpFormulaVersion < 3) {
    // Старая шкала scaledPower — полный пересчёт от состава (лениво, в async-
    // контексте mine/attack), % прогресса сохраняем.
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
  if (!guild.boss || guild.boss.cycle !== cycle) guild.boss = newRaidBoss(Math.max(1, guild.boss?.level || 1));
  recomputeBossHpIfStale(guild.boss); // применить новую формулу HP к уже заспавненному боссу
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
    squadPowerFor,
    applyPassiveIncome,
    requireServerBattleTeam,
    buildPlayerBattleTeam,
    simulateBattle,
    applyBattleDmg,
    grantBossChestDrop,
  } = deps;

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
      // Полный список members: maxMembersForAlliance даёт до 50, срез по 20
      // занижал HP босса для больших альянсов.
      for (const mid of (guild.members || [])) {
        let m = null;
        try { m = await findUser(mid); } catch { m = null; } // недоступный профиль — пропускаем
        if (!m) continue;
        let best = 0;
        for (const sq of ensureSquads(m)) best = Math.max(best, squadPowerFor(m, sq) || 0);
        totalPower += best;
      }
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

  function createGuild(name, icon, ownerId, opts = {}) {
    const id = 'g_' + Math.random().toString(36).slice(2, 9);
    const emblem = opts.emblem || alliance.defaultEmblem(icon);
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
  app.get('/api/guild/list', (req, res) => {
    // Мощь гильдии считаем тем же способом, что и гильд-лидерборд
    // (buildGuildLeaderboard: ростер по guildId из всех юзеров, fallback на
    // g.members, сумма heroPower членов). Один проход по юзерам на весь список —
    // индексируем по id, чтобы не было O(гильдии × юзеры).
    const powerByGuild = {};
    for (const row of buildGuildLeaderboard(guilds, users, heroPower, Number.MAX_SAFE_INTEGER)) {
      powerByGuild[row.id] = row.totalPower;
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
          bossLevel: g.boss.level,
          level: ag.level,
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
    const g = guilds[user.guildId];
    // Свежий босс спавнится с базовым HP — пересчитываем от силы альянса один раз.
    if (g.boss?.powerPending) await scaleRaidBossHp(g, g.boss);
    // Serverless: профили части участников могли не попасть в память этого
    // инстанса. Подгружаем недостающих из KV ОДИН раз и кешируем в users —
    // последующие опросы /mine их уже не читают из KV (экономия KV-запросов:
    // раньше все члены читались из KV на КАЖДЫЙ показ). Троттлинг ≤1 раза/60с
    // на гильдию — на случай новых участников между запросами.
    const nowTs = Date.now();
    // Догружаем недостающих: и участников (g.members), и тех, кто бил босса
    // (damageLog) — вторые могли выпасть из members (десинк) и не отображаться.
    const needIds = [...new Set([...(g.members || []), ...Object.keys(g.boss?.damageLog || {})])];
    if (needIds.some((uid) => !users[uid]) && nowTs - (g._membersLoadedAt || 0) > 60000) {
      g._membersLoadedAt = nowTs;
      await Promise.all(needIds
        .filter((uid) => !users[uid])
        .map(async (uid) => {
          try { const m = await findUser(uid); if (m) users[uid] = m; } catch { /* недоступный профиль — пропускаем */ }
        }));
    }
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
    const guild = publicGuild(g, null, user.id);
    if (guild.boss) {
      guild.boss.attacksRemaining = bossAttemptsRemaining(user);
      guild.boss.recoverUntil = user.guildBossStats?.recoverUntil || 0;
    }
    res.json({ guild });
  });

  // Создать альянс
  app.post('/api/guild/create', async (req, res) => {
    try {
      const { status, body } = await withConflictRetry(req.body.userId, async (user) => {
        const { name, icon, tag, emblem, joinMode } = req.body;
        if (!user) return { status: 404, body: { error: 'not found' } };
        // Только реально существующая гильдия блокирует создание. «Висячий» guildId
        // (гильдия пропала из хранилища — напр. после clobber blob'а на serverless)
        // самоисцеляем: чистим ссылку, чтобы игрок не застревал между «создай заново»
        // (mine/guildOf видят null) и «already in guild» (старый guard видел truthy).
        if (user.guildId && guilds[user.guildId] && (guilds[user.guildId].members || []).includes(user.id)) {
          return { status: 400, body: { error: 'already in guild' } };
        }
        if (user.guildId) user.guildId = null;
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
        }

        const guild = createGuild(name.trim(), icon, user.id, { tag, emblem, joinMode });
        user.guildId = guild.id;
        await saveDataToDisk(user.id);
        return { status: 200, body: { guild: publicGuild(guild), user: publicState(user) } };
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  // Вступить в альянс
  app.post('/api/guild/join', (req, res) => {
    const { userId, guildId } = req.body;
    const user = users[userId];
    const guild = guilds[guildId];
    if (!user) return res.status(404).json({ error: 'user not found' });
    if (!guild) return res.status(404).json({ error: 'guild not found' });
    // Самоисцеление «висячего» guildId (как в /create): блокируем вступление ТОЛЬКО
    // если игрок реально состоит в существующей гильдии. Если гильдия пропала или
    // игрока в ней нет (десинк после clobber blob'а) — чистим ссылку, иначе игрок
    // застревал на «already in guild» и не мог вступить никуда.
    if (user.guildId && guilds[user.guildId] && (guilds[user.guildId].members || []).includes(user.id)) {
      return res.status(400).json({ error: 'already in guild' });
    }
    if (user.guildId) user.guildId = null;

    const ag = alliance.ensureAllianceGuild(guild);
    // 1.6.0: tombstone — исключённый Магистром не возвращается самовступлением.
    if (ag.kicked?.[userId]) {
      return res.status(403).json({ error: 'Вы исключены из этого альянса', code: 'GUILD_KICKED' });
    }
    if ((user.lordLevel || 1) < (ag.minLordLevel || 1)) {
      return res.status(400).json({ error: `Минимальный уровень Лорда: ${ag.minLordLevel}` });
    }
    if (guild.members.length >= alliance.maxMembersForAlliance(ag)) {
      return res.status(400).json({ error: 'guild full' });
    }

    if (ag.joinMode === alliance.JOIN_MODES.APPLICATION) {
      if ((ag.applications || []).some((a) => a.userId === userId)) {
        return res.status(400).json({ error: 'Заявка уже отправлена' });
      }
      ag.applications.push({ userId, at: Date.now() });
      saveDataToDisk();
      return res.json({ pending: true, message: 'Заявка отправлена' });
    }

    guild.members.push(userId);
    user.guildId = guild.id;
    ag.memberRoles[userId] = alliance.ALLIANCE_ROLES.RECRUIT;
    ag.memberStats[userId] = { gloryDonated: 0, gloryEarned: 0, joinedAt: Date.now() };
    saveDataToDisk();
    res.json({ guild: publicGuild(guild) });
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
      const target = users[targetUserId];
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
      await saveDataToDisk(userId, targetUserId);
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
      squadUids = ensureSquads(user)[squadIndex] || [];
      if (!squadUids.length) {
        return { status: 400, body: { error: `Отряд ${squadIndex + 1} пуст — собери его во вкладке «Герои»`, code: 'SQUAD_EMPTY' } };
      }
    }

    const now = Date.now();
    const boss = refreshRaidBoss(guild, now);
    // Свежий босс (новый цикл) — пересчитываем HP от силы альянса до проверок.
    if (boss.powerPending) await scaleRaidBossHp(guild, boss);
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

    const bossStat = (v) => Math.round(v * GUILD_BOSS_STAT_MULT);
    const bossTeam = [{
      name: boss.name,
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

    if (sharedApplied) {
      // CAS-retry: урон по боссу, damageLog, казна, слава и rewardAll участникам
      // уже применены первой попыткой и пережили конфликт в blob. Итог боя берём
      // из маркера — ответ совпадает с первой попыткой. Атакующему доначисляем
      // его долю rewardAll: его профиль перечитан свежим, награда в нём не
      // сохранилась (иначе replay-кэш вернул бы ответ без повторного op).
      actualDmg = prevShared.damage || 0;
      defeated = Boolean(prevShared.defeated);
      rewardAll = prevShared.rewardAll || null;
      if (defeated && rewardAll) {
        user.resources.gold     += rewardAll.gold;
        user.resources.crystals += capRewardCrystals(user, rewardAll.crystals);
        addBloodRubies(user, rewardAll.bloodRubies, 'guild_boss_kill');
        ensureUserMaterials(user);
        bossChestDrop = grantBossChestDrop(user, 'enhanced');
      }
    } else {
      actualDmg = Math.max(0, Math.min(cappedDmg, boss.hp)); // урон боссу не бывает отрицательным
      boss.hp = Math.max(0, Math.min(boss.maxHp, boss.hp - actualDmg)); // HP не превышает maxHp и не уходит в минус
      boss.damageLog[userId] = Math.max(0, (boss.damageLog[userId] || 0) + actualDmg);

      if (boss.hp <= 0) {
        defeated = true;
        boss.defeatedCount += 1;
        rewardAll = { gold: (500 + boss.level * 150) * ECON_SCALE, crystals: 10 + boss.level * 2, bloodRubies: 15 + boss.level * 3 };
        // Уровень растёт после подсчёта награды: следующий цикл рейда
        // (refreshRaidBoss → newRaidBoss) спавнит босса сильнее.
        boss.level += 1;
        // Награда за убийство — всем из damageLog. На serverless профиль участника
        // мог ни разу не попасть на этот инстанс, поэтому грузим через findUser
        // (KV/файл), а не только in-memory users[uid] — иначе награда терялась
        // навсегда. Каждый получатель сохраняется в saveDataToDisk ниже.
        for (const uid of Object.keys(boss.damageLog)) {
          const m = uid === userId ? user : await findUser(uid);
          if (!m) continue;
          m.resources.gold     += rewardAll.gold;
          m.resources.crystals += capRewardCrystals(m, rewardAll.crystals);
          addBloodRubies(m, rewardAll.bloodRubies, 'guild_boss_kill');
        }
        ensureUserMaterials(user);
        bossChestDrop = grantBossChestDrop(user, 'enhanced');
        boss.active = false;
      }
    }

    const bossAttackId = `guild_boss_${userId}_${now}`;
    // 1.5: награда за удар капает АЛЬЯНСУ, не лично: золото — в казну,
    // слава — в копилку прокачки. Личной остаётся только общая выплата
    // rewardAll при убийстве босса.
    const treasuryGold = Math.round(actualDmg / 8) * ECON_SCALE;
    const gloryGain = Math.max(1, Math.round(actualDmg / 200));
    if (!sharedApplied) {
      ag.treasury = ag.treasury || { gold: 0, wood: 0, stone: 0, iron: 0 };
      // Кап вместимости казны — тот же, что в donateTreasury/tickFortIncome
      // (alliance.js): удар по боссу не должен переполнять склад.
      const treasuryCap = 50000 + (ag.buildings?.treasury || 1) * 15000;
      ag.treasury.gold = Math.min(treasuryCap, (ag.treasury.gold || 0) + treasuryGold);
      ag.gloryXp = (ag.gloryXp || 0) + gloryGain;
      if (ag.memberStats?.[userId]) {
        ag.memberStats[userId].gloryEarned = (ag.memberStats[userId].gloryEarned || 0) + gloryGain;
      }
      // Маркер ДО saveDataToDisk: при CAS-retry shared-часть не применится
      // второй раз, а итог боя восстановится из маркера.
      alliance.markGuildProcessed(ag, requestId, { damage: actualDmg, defeated, rewardAll });
    }
    const reward = { treasuryGold, glory: gloryGain, toAlliance: true };

    user.guildBossStats.lastAt = now;
    user.guildBossStats.dailyCount += 1;
    alliance.awardAllianceGlory(user, 'boss_hit', guilds, guild.id, { sharedApplied });
    recordTokenEvent(user, 'guild_boss', bossAttackId, { damage: actualDmg });
    ac.runAntiAbuseChecks(user, 'battle', req, { route: 'guild_boss', damage: actualDmg, defeated });

    const response = {
      status: 200,
      body: {
        result,
        battleMeta: {
          mode: 'guild_boss',
          backgroundTheme: 'siege-throne',
          enemies: [{ name: boss.name, image: boss.battleImage || BOSS_BATTLE_IMAGE, icon: boss.icon, isBoss: true, level: 99 }],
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
    // При CAS-конфликте чужого профиля persistMiddleware ответит честным 503
    // (без молчаливого «успеха»), конфликтный профиль перечитывается свежим.
    await saveDataToDisk(userId, ...Object.keys(boss.damageLog));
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
      respondPersistError(res, e);
    }
  });
}

module.exports = { registerGuildRoutes };
