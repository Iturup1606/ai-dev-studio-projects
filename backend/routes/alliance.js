/**
 * Alliance API routes — extends guild system.
 */
const { capRewardCrystals } = require('../economy-limits');

function registerAllianceRoutes(app, deps) {
  const {
    users,
    guilds,
    heroPower,
    publicState,
    saveDataToDisk,
    createGuildBase,
    newRaidBoss,
    requireServerBattleTeam,
    buildPlayerBattleTeam,
    simulateBattle,
    applyBattleDmg,
    withIdempotentResult,
    respondPersistError,
    findUser,
    saveSecondaryUser,
    BUILDINGS,
    TECH_TREE,
    refreshGuilds,
  } = deps;

  const alliance = require('../alliance');
  const { SHIELD_SHAPES, EMBLEM_SYMBOLS, EMBLEM_COLORS } = require('../alliance-config');
  // Берём функции напрямую из подмодулей: корневой anti-cheat/index.js
  // экспортирует только registerAntiCheat/adminAuth, а bound-объект `ac`
  // существует лишь в server.js — через него этот роут падал с TypeError.
  const { assertNotClaimed, recordClaim } = require('../anti-cheat/idempotency');
  const { applyResourceChange } = require('../anti-cheat/resource-ledger');

  function guildOf(user) {
    if (!user?.guildId || !guilds[user.guildId]) return null;
    return alliance.ensureAllianceGuild(guilds[user.guildId]);
  }

  // Суммарная мощь всех членов альянса — для формулы HP замка.
  function allianceTotalPower(allianceId) {
    const g = guilds[allianceId];
    if (!g) return 0;
    return (g.members || []).reduce((s, mid) => s + (users[mid] ? heroPower(users[mid]) : 0), 0);
  }

  // publicAlliance с гарантированно полным составом (serverless): догружаем
  // профили членов из KV до рендера, иначе ответ «терял» часть участников
  // и перезаписывал полный ростер на фронте неполным. Вызывать только из
  // async-контекста — см. alliance.ensureGuildMembersLoaded.
  async function publicAllianceFull(guild, forUserId) {
    await alliance.ensureGuildMembersLoaded(guild, users, findUser);
    // 1.9.40: витрине соперничества нужен рейтинг альянсов — место и разрыв до
    // следующей строчки считаются по нему. Ошибку глотаем: рейтинг не должен
    // ронять экран альянса.
    let guildLeaderboard = null;
    try {
      guildLeaderboard = require('../leaderboards').buildGuildLeaderboard(guilds, users, heroPower, 100);
    } catch (e) {
      console.warn('⚠️  guild leaderboard for rivalry:', e.message);
    }
    return alliance.publicAlliance(guild, users, heroPower, { guilds, forUserId, guildLeaderboard });
  }

  // ── Glory & donate ──
  app.post('/api/alliance/treasury/donate', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(req.body?.userId, req.securityContext?.requestId, async (user, markResult) => {
        const { userId, gold, wood, stone, iron, crystals } = req.body;
        // Форс-свежая казна перед мутацией: донат должен ложиться на
        // актуальный blob, а не на копию с cold start (фикс «откатов»).
        if (refreshGuilds) await refreshGuilds({ force: true });
        const guild = guildOf(user);
        if (!user || !guild) return { status: 400, body: { error: 'not in alliance' } };
        // CAS-retry: казна уже пополнена первой попыткой — списываем с
        // перечитанного профиля ровно те же суммы, казну не трогаем.
        const requestId = req.securityContext?.requestId;
        const prev = alliance.readGuildProcessed(guild, requestId);
        const applied = alliance.donateTreasury(user, guild, { gold, wood, stone, iron, crystals }, prev ? { applied: prev.donated || {} } : {});
        // Раньше при нулевом зачислении роут отвечал 200 и «ничего не происходило»:
        // игрок не понимал, что казна уже полна или ресурсов не хватает.
        if (!prev && !Object.keys(applied).length) {
          return {
            status: 400,
            body: {
              error: 'Ничего не зачислено: казна уже заполнена по этим ресурсам или их не хватает',
              code: 'TREASURY_NOTHING_DONATED',
              treasury: guild.treasury,
            },
          };
        }
        alliance.markGuildProcessed(guild, requestId, { donated: applied });
        const response = { status: 200, body: { treasury: guild.treasury, alliance: await publicAllianceFull(guild, userId), user: publicState(user) } };
        markResult(response);
        await saveDataToDisk();
        return response;
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  app.post('/api/alliance/building/upgrade', async (req, res) => {
    try {
      // withConflictRetry-обёртка: апгрейд мутирует общий guild blob, при
      // CAS-retry без маркера слава/ресурсы списывались бы дважды (как tech).
      const { status, body } = await withIdempotentResult(req.body?.userId, req.securityContext?.requestId, async (user, markResult) => {
        const { userId, buildingId } = req.body;
        const guild = guildOf(user);
        if (!user || !guild) return { status: 400, body: { error: 'not in alliance' } };
        if (!alliance.canManageAlliance(guild, userId)) return { status: 403, body: { error: 'Недостаточно прав' } };
        const meta = BUILDINGS[buildingId];
        if (!meta) return { status: 400, body: { error: 'unknown building' } };
        // CAS-retry: списание ресурсов и уровень здания уже применены первой
        // попыткой — проверки и мутацию пропускаем (как tech/upgrade).
        const requestId = req.securityContext?.requestId;
        if (!alliance.readGuildProcessed(guild, requestId)) {
          const cur = guild.buildings[buildingId] || 1;
          if (cur >= meta.maxLevel) return { status: 400, body: { error: 'max level' } };
          const cost = alliance.buildingUpgradeCost(buildingId, cur + 1);
          // 1.9.32: улучшение оплачивается ТОЛЬКО казной — четыре ресурса и
          // алмазы на высоких уровнях. Прежняя «слава прокачки» убрана; заодно
          // ушла странность, когда апгрейд здания опускал уровень альянса.
          const shortage = alliance.treasuryShortage(guild, cost);
          if (shortage) return { status: 400, body: { error: shortage.error, missingResource: shortage.key } };
          alliance.spendTreasury(guild, cost);
          guild.buildings[buildingId] = cur + 1;
          // Часть вложенного возвращается опытом альянса — уровень двигают
          // вклады и стройка, а не отдельная валюта.
          alliance.addAllianceXp(guild, alliance.allianceXpForUpgrade(cost));
          alliance.markGuildProcessed(guild, requestId);
        }
        const response = { status: 200, body: { alliance: await publicAllianceFull(guild, userId) } };
        markResult(response);
        await saveDataToDisk();
        return response;
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  app.post('/api/alliance/tech/upgrade', async (req, res) => {
    try {
      // withConflictRetry-обёртка: tech мутирует общий guild blob, при CAS-retry
      // без маркера слава списывалась бы с blob дважды (как donate/war).
      const { status, body } = await withIdempotentResult(req.body?.userId, req.securityContext?.requestId, async (user, markResult) => {
        const { userId, techId } = req.body;
        const guild = guildOf(user);
        if (!user || !guild) return { status: 400, body: { error: 'not in alliance' } };
        if (!alliance.canManageAlliance(guild, userId)) return { status: 403, body: { error: 'Недостаточно прав' } };
        const tech = TECH_TREE.find((t) => t.id === techId);
        if (!tech) return { status: 400, body: { error: 'unknown tech' } };
        const academy = guild.buildings?.academy || 1;
        if (academy < tech.requiresAcademy) return { status: 400, body: { error: 'Нужна более высокая Академия' } };
        // CAS-retry: списание ресурсов и уровень tech уже применены первой
        // попыткой — проверки и мутацию пропускаем, иначе retry спотыкался бы о
        // собственный результат первой попытки.
        const requestId = req.securityContext?.requestId;
        if (!alliance.readGuildProcessed(guild, requestId)) {
          const cur = guild.tech[techId] || 0;
          if (cur >= tech.maxLevel) return { status: 400, body: { error: 'max level' } };
          // 1.9.32: технология оплачивается казной — ресурсы и алмазы у сильных
          // узлов. Славы прокачки больше нет.
          const cost = alliance.techUpgradeCost(techId, cur + 1);
          const shortage = alliance.treasuryShortage(guild, cost);
          if (shortage) return { status: 400, body: { error: shortage.error, missingResource: shortage.key } };
          alliance.spendTreasury(guild, cost);
          guild.tech[techId] = cur + 1;
          alliance.addAllianceXp(guild, alliance.allianceXpForUpgrade(cost));
          alliance.markGuildProcessed(guild, requestId);
        }
        const response = { status: 200, body: { alliance: await publicAllianceFull(guild, userId) } };
        markResult(response);
        await saveDataToDisk();
        return response;
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  // ── Settings & roles ──
  app.post('/api/alliance/settings', async (req, res) => {
    const { userId, joinMode, minLordLevel, tag, emblem, language } = req.body;
    const user = users[userId];
    const guild = guildOf(user);
    if (!user || !guild) return res.status(400).json({ error: 'not in alliance' });
    if (!alliance.isMagister(guild, userId)) return res.status(403).json({ error: 'Только Магистр' });
    if (joinMode) {
      // Whitelist: всё, что не 'application', раньше молча работало как open.
      if (!Object.values(alliance.JOIN_MODES).includes(joinMode)) {
        return res.status(400).json({ error: 'unknown join mode' });
      }
      guild.joinMode = joinMode;
    }
    if (minLordLevel != null) guild.minLordLevel = Math.max(1, Math.min(50, Math.floor(minLordLevel)));
    if (language != null) {
      // Язык альянса — только из локалей игры (frontend/src/i18n: en/ru/zh).
      if (!alliance.GUILD_LANGUAGES.includes(language)) {
        return res.status(400).json({ error: 'unknown language' });
      }
      guild.language = language;
    }
    if (tag) {
      const t = alliance.validateTag(tag);
      if (!t) return res.status(400).json({ error: 'Тег 2-4 символа A-Z' });
      const taken = Object.values(guilds).some((g) => g.id !== guild.id && g.tag === t);
      if (taken) return res.status(400).json({ error: 'Тег занят' });
      guild.tag = t;
    }
    if (emblem) {
      // Фильтр по допустимым значениям конфига — в emblem попадал любой мусор.
      // sanitizeEmblem знает и про новые поля пакета: art (пять гербов) и tint
      // (три цветовых акцента).
      guild.emblem = alliance.sanitizeEmblem({ ...guild.emblem, ...emblem }, guild.icon);
    }
    saveDataToDisk();
    res.json({ alliance: await publicAllianceFull(guild, userId) });
  });

  app.post('/api/alliance/role/set', async (req, res) => {
    const { userId, targetUserId, role } = req.body;
    const user = users[userId];
    const guild = guildOf(user);
    if (!user || !guild) return res.status(400).json({ error: 'not in alliance' });
    if (!alliance.isMagister(guild, userId)) return res.status(403).json({ error: 'Только Магистр' });
    if (!guild.members.includes(targetUserId)) return res.status(400).json({ error: 'Не в альянсе' });
    if (targetUserId === guild.ownerId) return res.status(400).json({ error: 'Нельзя сменить роль Магистра' });
    // Только известные роли; Магистр определяется владением, не этим роутом.
    const allowedRoles = Object.values(alliance.ALLIANCE_ROLES).filter((r) => r !== alliance.ALLIANCE_ROLES.MAGISTER);
    if (!allowedRoles.includes(role)) return res.status(400).json({ error: 'unknown role' });
    if (role === alliance.ALLIANCE_ROLES.OFFICER && alliance.officerCount(guild) >= alliance.MAX_OFFICERS) {
      return res.status(400).json({ error: 'Лимит офицеров' });
    }
    guild.memberRoles[targetUserId] = role;
    saveDataToDisk();
    res.json({ alliance: await publicAllianceFull(guild, userId) });
  });

  app.post('/api/alliance/application/resolve', async (req, res) => {
    try {
      const { userId, applicantId, accept } = req.body;
      const user = users[userId];
      const guild = guildOf(user);
      if (!user || !guild) return res.status(400).json({ error: 'not in alliance' });
      if (!alliance.canManageAlliance(guild, userId)) return res.status(403).json({ error: 'Недостаточно прав' });
      const idx = (guild.applications || []).findIndex((a) => a.userId === applicantId);
      if (idx < 0) return res.status(404).json({ error: 'Заявка не найдена' });
      // 1.9.4: заявителя резолвим ДО вырезания заявки и с догрузкой из KV —
      // раньше заявка вырезалась первой, а проверка `users[applicantId]` на
      // холодном инстансе отвечала 404: заявка терялась, приём не происходил.
      let applicant = null;
      if (accept) {
        applicant = users[applicantId] || (findUser ? await findUser(applicantId) : null);
        if (!applicant) return res.status(404).json({ error: 'Игрок не найден' });
        if (applicant.guildId) return res.status(400).json({ error: 'Уже в альянсе' });
        // 1.6.0: tombstone — исключённого не принимаем обратно заявкой.
        if (guild.kicked?.[applicantId]) return res.status(403).json({ error: 'Игрок исключён из этого альянса', code: 'GUILD_KICKED' });
        if (guild.members.length >= alliance.maxMembersForAlliance(guild)) return res.status(400).json({ error: 'Альянс полон' });
      }
      guild.applications.splice(idx, 1);
      // Решение записываем в профиль заявителя: в альянсе заявки уже нет, а
      // экран «Мои заявки» должен показать «Принята» или «Отклонена».
      // Идемпотентно: повторный резолв той же заявки не плодит записи.
      if (applicant || !accept) {
        const target = applicant || users[applicantId] || (findUser ? await findUser(applicantId) : null);
        if (target) {
          if (!Array.isArray(target.allianceApplications)) target.allianceApplications = [];
          const log = target.allianceApplications;
          const prev = log.findIndex((r) => r.guildId === guild.id);
          const row = {
            guildId: guild.id,
            name: guild.name,
            tag: guild.tag,
            emblem: guild.emblem,
            level: guild.level,
            at: prev >= 0 ? log[prev].at : Date.now(),
            resolvedAt: Date.now(),
            status: accept ? 'accepted' : 'rejected',
          };
          if (prev >= 0) log[prev] = row; else log.push(row);
          // Держим журнал коротким: экран показывает недавние заявки.
          if (log.length > 20) log.splice(0, log.length - 20);
        }
      }
      if (accept) {
        guild.members.push(applicantId);
        applicant.guildId = guild.id;
        guild.memberRoles[applicantId] = alliance.ALLIANCE_ROLES.RECRUIT;
        guild.memberStats[applicantId] = { gloryDonated: 0, gloryEarned: 0, joinedAt: Date.now() };
        // 1.9.10: принятый в клан — больше ни в каком: чистим призраков.
        alliance.removeFromOtherGuilds(guilds, applicantId, guild.id);
      }
      // 1.6.0: accept мутирует ДВА профиля (офицер + заявитель) — сохраняем оба
      // с await, иначе guildId заявителя терялся после cold start.
      // 1.9.4: заявитель — вторичный профиль, CAS-безопасное сохранение.
      await saveDataToDisk(userId);
      if (accept && applicant) {
        if (typeof saveSecondaryUser === 'function') {
          await saveSecondaryUser(applicantId, (fresh) => {
            if (!fresh.guildId) fresh.guildId = guild.id;
          });
        } else {
          await saveDataToDisk(applicantId);
        }
      }
      res.json({ alliance: await publicAllianceFull(guild, userId) });
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  // ── Help & chests ──
  app.post('/api/alliance/help/click', async (req, res) => {
    const { userId } = req.body;
    const user = users[userId];
    const guild = guildOf(user);
    if (!user || !guild) return res.status(400).json({ error: 'not in alliance' });
    // 1.9.6: владельцы заявок догружаются из KV — раньше клик по заявке
    // офлайн-соклановца молча не засчитывался (профиля не было в памяти),
    // а сокращение его таймера не персистилось.
    const ownerIds = [...new Set((guild.helpRequests || []).map((r) => r.userId))]
      .filter((id) => id && id !== userId && !users[id]);
    await Promise.all(ownerIds.map((id) => findUser(id).catch(() => null)));
    const result = alliance.clickHelp(user, guild, users);
    if (!result.ok) return res.status(400).json({ error: result.error });
    saveDataToDisk();
    // Помогнутые владельцы — вторичные профили: сокращение таймера персистим
    // CAS-безопасно, при конфликте мутация накладывается на свежую копию.
    if (typeof saveSecondaryUser === 'function') {
      for (const h of result.helpedOwners || []) {
        await saveSecondaryUser(h.ownerId, (fresh) => alliance.applyHelpToOwner(fresh, h.req));
      }
    }
    res.json({ ...result, user: publicState(user), alliance: await publicAllianceFull(guild, userId) });
  });

  app.post('/api/alliance/chest/claim', async (req, res) => {
    // Аудит 3-3: обёртка withIdempotentResult (как у соседних роутов) —
    // повтор с тем же requestId возвращает сохранённый ответ без повторной
    // выдачи, а CAS-retry восстанавливает награды из маркера blob (claimedBy
    // там уже стоит от первой попытки, сундук второй раз не помечаем).
    // Без обёртки (тестовый харнес) — прямой вызов op.
    const idem = typeof withIdempotentResult === 'function'
      ? withIdempotentResult
      : (uid, _requestId, op) => op(users[uid], () => {});
    try {
      const { status, body } = await idem(req.body?.userId, req.securityContext?.requestId, async (user, markResult) => {
        const { userId, chestId } = req.body;
        const guild = guildOf(user);
        if (!user || !guild) return { status: 400, body: { error: 'not in alliance' } };
        if (!chestId) return { status: 400, body: { error: 'chestId required' } };

        const requestId = req.securityContext?.requestId;
        const claimId = `alliance_chest_${guild.id}_${chestId}`;
        // CAS-retry: claimedBy в blob уже мутирован первой попыткой (свежий
        // claimAllianceChest вернул бы «Уже получено»), а профиль перечитан
        // свежим — суммы выдачи берём из маркера, доначисляем их и журнал.
        const prevShared = alliance.readGuildProcessed(guild, requestId);
        let rewards;
        if (prevShared) {
          rewards = { ...(prevShared.rewards || {}) };
        } else {
          const dup = assertNotClaimed(user, 'alliance_chest', claimId);
          if (!dup.ok) return { status: 409, body: dup };
          const result = alliance.claimAllianceChest(user, guild, chestId);
          if (!result.ok) return { status: 400, body: { error: result.error } };
          rewards = result.rewards || {};
          // Маркер ДО saveDataToDisk — иначе retry потерял бы суммы выдачи.
          alliance.markGuildProcessed(guild, requestId, { rewards });
        }
        // Наградные алмазы — через ledger (аудит-запись). Дневной кап сундуки
        // альянса не режут: решение владельца 1.9.44, кап остался только на
        // арене (tests/alliance.test.js «дневной кап алмазов»).
        rewards.crystals = rewards.crystals || 0;
        applyResourceChange(user, {
          gold: rewards.gold || 0,
          wood: rewards.wood || 0,
          stone: rewards.stone || 0,
          iron: rewards.iron || 0,
          crystals: rewards.crystals,
          summonCards: rewards.summonCards || 0,
          heroDust: rewards.heroDust || 0,
        }, {
          actionType: 'alliance_chest_claim',
          requestId,
          meta: { claimId, chestId, guildId: guild.id },
        });
        recordClaim(user, 'alliance_chest', claimId, { requestId, chestId, guildId: guild.id });

        const response = {
          status: 200,
          body: { rewards, user: publicState(user), alliance: await publicAllianceFull(guild, userId) },
        };
        markResult(response);
        await saveDataToDisk();
        return response;
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  // ── Звёзды активности: клейм недельного сундука (1.6.0) ──
  // Офицеры и Магистр клеймят сундук для ВСЕХ членов (падает в общие сундуки
  // альянса), один раз за неделю. Идемпотентно: флаг chestClaimedWeek в blob +
  // маркер processedRequests для CAS-retry.
  app.post('/api/alliance/activity/claim', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(req.body?.userId, req.securityContext?.requestId, async (user, markResult) => {
        const guild = guildOf(user);
        if (!user || !guild) return { status: 400, body: { error: 'not in alliance' } };
        const requestId = req.securityContext?.requestId;
        const sharedApplied = Boolean(alliance.readGuildProcessed(guild, requestId));
        const result = alliance.claimActivityChest(guild, user.id, { sharedApplied, tierId: req.body?.tierId || null });
        if (!result.ok) {
          const errStatus = (result.code === 'ACTIVITY_NOT_MAGISTER' || result.code === 'ACTIVITY_NOT_MANAGER') ? 403 : 400;
          return { status: errStatus, body: { error: result.error, code: result.code } };
        }
        alliance.markGuildProcessed(guild, requestId);
        const response = {
          status: 200,
          body: { ...result, alliance: await publicAllianceFull(guild, user.id) },
        };
        markResult(response);
        await saveDataToDisk();
        return response;
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  // ── Объявление альянса (1.9.22) ──
  // Один текст на два экрана: блок на «Обзоре» и закреплённая плашка над чатом.
  // Держим в гильдии, а не в чате: история чата режется до 100 сообщений, и
  // закреплённое объявление в ней просто терялось бы.
  app.post('/api/alliance/announcement', async (req, res) => {
    try {
      const user = users[req.body?.userId];
      const guild = guildOf(user);
      if (!user || !guild) return res.status(400).json({ error: 'not in alliance' });
      const result = alliance.setAllianceAnnouncement(guild, user.id, req.body?.text);
      if (!result.ok) {
        return res.status(result.code === 'ANNOUNCE_NOT_MANAGER' ? 403 : 400)
          .json({ error: result.error, code: result.code });
      }
      await saveDataToDisk();
      res.json({ announcement: result.announcement, alliance: await publicAllianceFull(guild, user.id) });
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  // ── Forts ──
  app.get('/api/alliance/forts/:userId', (req, res) => {
    const user = users[req.params.userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    res.json({ forts: alliance.publicFortMap(user.guildId, user.id), serverNow: Date.now() });
  });

  // Тело атаки вынесено в op для replay-обёртки (отступы тела сохранены).
  // Defender здесь только ЧИТАЕТСЯ (команда гарнизона) — мутируются атакующий
  // и guild blob (форт), оба покрывает saveDataToDisk() ниже. При CAS-конфликте
  // persistMiddleware ответит честным 503, профиль перечитывается свежим.
  async function fortAttackOp(req, user, markResult) {
    const { userId, fortId } = req.body;
    const guild = guildOf(user);
    if (!user || !guild) return { status: 400, body: { error: 'not in alliance' } };

    const teamCheck = requireServerBattleTeam(user);
    if (!teamCheck.ok) return { status: teamCheck.status, body: { error: teamCheck.error } };

    const built = buildPlayerBattleTeam(user, { isPvp: false });
    if (!built.ok) return { status: built.status || 400, body: { error: built.error } };

    const requestId = req.securityContext?.requestId;
    const start = alliance.startFortAttack(guild, fortId, userId, Date.now(), requestId);
    if (!start.ok) return { status: 400, body: { error: start.error, retryAt: start.retryAt } };

    let garrison = null;
    let defenderName = 'NPC-гарнизон';
    // 1.6.0: защитник мог не попасть в память этого инстанса (serverless) —
    // грузим из KV, иначе живой игрок подменялся слабым NPC-гарнизоном.
    const defender = start.defenderUserId
      ? (users[start.defenderUserId] || (findUser ? await findUser(start.defenderUserId) : null))
      : null;
    if (defender) {
      users[start.defenderUserId] = defender;
      const defenderBuilt = buildPlayerBattleTeam(defender, { isPvp: true });
      if (defenderBuilt.ok && defenderBuilt.team.length) {
        garrison = defenderBuilt.team;
        defenderName = defender.firstName || 'Защитник альянса';
      }
    }
    if (!garrison) {
      // 2.1.x: спрайты NPC-гарнизонов — герои battle-arena (templateId), как у
      // врагов Башни; рядовых монстров в игре не осталось.
      const npcSets = {
        frost_spire: [
          ['Ледяной волк', 'ba_shadowpaw', 'assassin'], ['Страж панциря', 'ba_stormstone', 'tank'], ['Тварь метели', 'ba_celestial', 'mage'],
        ],
        ash_bastion: [
          ['Демон разлома', 'ba_inferno', 'mage'], ['Кровавый зверь', 'ba_magma', 'tank'], ['Пепельная пасть', 'ba_duskblade', 'assassin'],
        ],
        violet_pagoda: [
          ['Сумрачный волк', 'ba_shadowpaw', 'assassin'], ['Лиловый паук', 'ba_arachnid', 'mage'], ['Страж рощи', 'ba_reeftide', 'tank'],
        ],
        harbor_citadel: [
          ['Приливный панцирник', 'ba_reeftide', 'tank'], ['Медуза глубин', 'ba_dustcobra', 'mage'], ['Гидра гавани', 'ba_briarback', 'assassin'],
        ],
        blood_crossroads: [
          ['Зверь тракта', 'ba_stonehoof', 'tank'], ['Костяной дозорный', 'ba_duskblade', 'assassin'], ['Чёрный гончий', 'ba_shadowpaw', 'assassin'],
        ],
        crimson_throne: [
          ['Архидемон Трона', 'ba_inferno', 'mage'], ['Багровый колосс', 'ba_magma', 'tank'], ['Око Бездны', 'ba_lich', 'mage'],
        ],
      };
      const totalNpcHp = start.fort.tier === 'citadel' ? 27000 : (start.fort.tier === 'fortified' ? 19500 : 13500);
      const unitHp = Math.round(totalNpcHp / 3);
      const npcLevel = start.fort.tier === 'citadel' ? 30 : (start.fort.tier === 'fortified' ? 24 : 20);
      garrison = (npcSets[start.fort.id] || npcSets.blood_crossroads).map(([name, templateId, role], index) => ({
        name,
        templateId,
        unitType: 'hero',
        maxHp: Math.round(unitHp * (role === 'tank' ? 1.18 : 0.91)),
        hp: Math.round(unitHp * (role === 'tank' ? 1.18 : 0.91)),
        stats: {
          str: 27 + npcLevel + (role === 'assassin' ? 8 : 0),
          int: 20 + npcLevel + (role === 'mage' ? 10 : 0),
          sta: 30 + npcLevel + (role === 'tank' ? 12 : 0),
          agi: 18 + index * 3,
          acc: 22 + npcLevel,
        },
        role,
        level: npcLevel,
        skills: [
          { slot: 1, name: role === 'mage' ? 'Проклятие стены' : 'Удар стражи', icon: role === 'mage' ? '🔮' : '⚔️', unlockLevel: 1, damagePct: 110 + index * 5, healPct: 0, cooldown: 2, level: 5 },
          { slot: 2, name: 'Ярость гарнизона', icon: '🔥', unlockLevel: 1, damagePct: 135, healPct: 0, cooldown: 3, level: 4 },
        ],
      }));
    }

    const result = simulateBattle(built.team, garrison, null, {
      // requestId в seed: conflict-retry воспроизводит тот же бой,
      // shared-часть (попытка/урон форта) повторно не применяется.
      seed: `fort_${fortId}_${userId}_${requestId || Date.now()}`,
    });
    const successful = result.winner === 'A';
    // Урон по гарнизону — по стороне боя (B), а не по совпадению имён:
    // имя героя игрока могло совпасть с именем NPC-защитника.
    const dmg = result.log
      .filter((e) => e.targetSide === 'B')
      .reduce((s, e) => s + Math.max(0, e.damage), 0);

    applyBattleDmg(user, built.heroUids, 0.4, { won: successful });
    if (successful) alliance.awardAllianceActivity(user, 'boss_hit', guilds, guild.id, { sharedApplied: Boolean(start.replayed) });

    const cap = Math.round(start.fort.garrisonMaxHp * start.fort.damageCapPct);
    const siegeDamage = successful ? Math.max(Math.round(cap * 0.55), dmg) : 0;
    const fortResult = alliance.applyFortDamage(fortId, guild.id, userId, siegeDamage, {
      successful,
      defenderUserId: start.defenderUserId,
      allianceTotalPower,
      requestId,
    });

    const response = {
      status: 200,
      body: {
        won: successful,
        result,
        battleMeta: {
          mode: 'siege',
          fortId: start.fort.id,
          fortName: start.fort.name,
          // Ключи i18n (alliance.fortNames.*/alliance.fortTerritory.*); name/territory — русский фолбэк.
          fortNameKey: start.fort.nameKey || null,
          territory: start.fort.territory,
          territoryKey: start.fort.territoryKey || null,
          backgroundTheme: start.fort.battleTheme || 'siege-crossroads',
          enemies: garrison.map((fighter) => ({
            name: fighter.name,
            monsterId: fighter.monsterId,
            templateId: fighter.templateId,
            role: fighter.role,
            level: fighter.level,
          })),
        },
        damage: fortResult.damage || 0,
        damageCap: fortResult.damageCap || cap,
        defenderName,
        defenderKo: fortResult.defenderKo || false,
        defenseBonusPct: fortResult.defenseBonusPct || 0,
        attemptsLeft: start.attemptsLeft,
        attemptsRegenAt: start.attemptsRegenAt,
        captured: fortResult.captured,
        winnerAllianceId: fortResult.winnerAllianceId,
        hpLeft: fortResult.hpLeft,
        forts: alliance.publicFortMap(guild.id, userId),
        alliance: await publicAllianceFull(guild, userId),
        user: publicState(user),
      },
    };
    markResult(response);
    await saveDataToDisk();
    // Наблюдаемость БАГ 8 (прод): какой урон засчитан бою и что осталось форту.
    // Расхождение этой строки со следующим GET/со [alliance-world][adopt-merged]
    // показывает, где именно урон теряется по пути в blob.
    console.log('[fort-attack]', JSON.stringify({
      userId, fortId,
      damage: fortResult.damage || 0,
      hpLeft: fortResult.hpLeft ?? null,
      captured: Boolean(fortResult.captured),
    }));
    return response;
  }

  app.post('/api/alliance/forts/attack', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(
        req.body?.userId,
        req.securityContext?.requestId,
        (user, markResult) => fortAttackOp(req, user, markResult),
      );
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  app.post('/api/alliance/forts/defense', async (req, res) => {
    const { userId, fortId, defenderUserIds } = req.body;
    const user = users[userId];
    const guild = guildOf(user);
    if (!user || !guild) return res.status(400).json({ error: 'not in alliance' });
    if (!alliance.canManageAlliance(guild, userId)) return res.status(403).json({ error: 'Только офицеры и Магистр' });
    // 1.9.6: защитники догружаются из KV — иначе офлайн-член вставал в
    // гарнизон с мощью 0 (профиля не было в памяти инстанса).
    const missing = (defenderUserIds || []).filter((id) => id && !users[id]);
    await Promise.all(missing.map((id) => findUser(id).catch(() => null)));
    const entries = (defenderUserIds || []).map((id) => ({ userId: id, power: users[id] ? heroPower(users[id]) : 0 }));
    const result = alliance.setFortDefense(guild, fortId, entries);
    if (!result.ok) return res.status(400).json({ error: result.error, retryAt: result.retryAt });
    saveDataToDisk();
    res.json({ forts: alliance.publicFortMap(guild.id, userId), alliance: await publicAllianceFull(guild, userId) });
  });

  // ── Wars ──
  // 1.8.0: система войн вынесена в routes/alliance-war.js + alliance-war.js
  // (declare/attack/assist/state/leaderboard). Здесь войн больше нет.

  app.get('/api/alliance/chat/:userId', (req, res) => {
    const user = users[req.params.userId];
    const guild = guildOf(user);
    if (!user || !guild) return res.status(400).json({ error: 'not in alliance' });
    res.json({ messages: alliance.publicChat(guild, users) });
  });

  app.post('/api/alliance/chat/send', (req, res) => {
    const { userId, text } = req.body;
    const user = users[userId];
    const guild = guildOf(user);
    if (!user || !guild) return res.status(400).json({ error: 'not in alliance' });
    const result = alliance.addChatMessage(guild, userId, text, users);
    if (!result.ok) return res.status(400).json({ error: result.error });
    saveDataToDisk();
    res.json({ message: result.message, messages: alliance.publicChat(guild, users) });
  });

  app.get('/api/alliance/config', (_req, res) => {
    res.json({
      buildings: BUILDINGS,
      techTree: TECH_TREE,
      createCostCrystals: alliance.CREATE_COST_CRYSTALS,
      createFreeLordLevel: alliance.CREATE_FREE_LORD_LEVEL,
      roles: alliance.ALLIANCE_ROLES,
    });
  });
}

module.exports = { registerAllianceRoutes };
