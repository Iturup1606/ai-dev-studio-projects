/**
 * Alliance War v2 API routes (1.8.0) — логика в backend/alliance-war.js.
 *
 * Контракт для фронта:
 *   GET  /api/alliance/war/state/:userId — полное состояние войны игрока
 *   POST /api/alliance/war/declare       — объявление (офицер/Магистр, ≥5 членов, казна)
 *   POST /api/alliance/war/attack        — бой с целью (полный battleResult + battleMeta)
 *   POST /api/alliance/war/assist        — союзник из другого клана на сторону войны
 *   GET  /api/alliance/war/leaderboard   — активные войны (по суммарному урону)
 *
 * Идемпотентность: мутации обёрнуты в withIdempotentResult (replay-кэш по
 * requestId), shared-часть (война живёт в двух guild blob) при CAS-retry
 * пропускается по маркеру guild.processedRequests на blob воюющей стороны.
 */
const { hashBattleLog } = require('../battle-log');
const { displayLordName } = require('../lord-name');
const { WAR_DECLARE_COST_GOLD } = require('../alliance-config');

function registerAllianceWarRoutes(app, deps) {
  const {
    users,
    guilds,
    heroPower,
    publicState,
    saveDataToDisk,
    requireServerBattleTeam,
    buildPlayerBattleTeam,
    simulateBattle,
    applyBattleDmg,
    withIdempotentResult,
    respondPersistError,
    findUser,
    refreshGuilds,
  } = deps;

  const alliance = require('../alliance');
  const war2 = require('../alliance-war');

  function guildOf(user) {
    if (!user?.guildId || !guilds[user.guildId]) return null;
    return alliance.ensureAllianceGuild(guilds[user.guildId]);
  }

  // Цель атаки/списка грузим через findUser (не только память): на serverless
  // профиль противника мог не попасть на этот инстанс.
  async function loadUser(userId) {
    return users[userId] || (findUser ? await findUser(userId) : null);
  }

  // publicAlliance с гарантированно полным составом (serverless): догружаем
  // профили членов из KV до рендера — см. alliance.ensureGuildMembersLoaded.
  async function publicAllianceFull(guild, forUserId) {
    await alliance.ensureGuildMembersLoaded(guild, users, findUser);
    return alliance.publicAlliance(guild, users, heroPower, { guilds, forUserId });
  }

  // Может ли клан игрока объявить войну прямо сейчас (для кнопки на фронте).
  function canDeclareNow(guild, userId) {
    if (!guild) return false;
    if (!alliance.canManageAlliance(guild, userId)) return false;
    if (guild.activeWar) return false;
    if ((guild.members || []).length < 5) return false;
    return true;
  }

  // Активные войны чужих кланов, к которым игрок может присоединиться союзником.
  function assistableWars(guildsMap, myGuild, now) {
    const out = [];
    for (const g of Object.values(guildsMap || {})) {
      const war = g?.activeWar;
      if (!war || war2.warPhase(war, now) !== 'active') continue;
      if (myGuild && (war.attackerId === myGuild.id || war.defenderId === myGuild.id)) continue;
      const att = guildsMap[war.attackerId];
      const def = guildsMap[war.defenderId];
      const alliesCount = (side) => (war.allies || []).filter((a) => a.side === side).length;
      out.push({
        warId: war.id,
        attacker: { allianceId: war.attackerId, tag: att?.tag || null, name: att?.name || null, full: alliesCount(war.attackerId) >= 3 },
        defender: { allianceId: war.defenderId, tag: def?.tag || null, name: def?.name || null, full: alliesCount(war.defenderId) >= 3 },
        endsAt: war.endsAt,
      });
      if (out.length >= 10) break;
    }
    return out;
  }

  // Полное состояние войны для игрока (член воюющего клана или союзник).
  async function buildWarState(user) {
    const now = Date.now();
    const guild = guildOf(user);
    // Ленивый резолв протухшей войны при чтении (как publicAlliance).
    if (guild?.activeWar) war2.resolveWarIfEnded(guild, guilds, now, users);
    const found = war2.findWarForUser(guilds, user);
    // 1.8.2: до чтения мержим копии войны обеих сторон — единая картина
    // урона (после cold start у сторон РАЗНЫЕ копии activeWar).
    if (found) found.war = war2.syncWarCopies(guilds, found.war);
    if (!found || war2.warPhase(found.war, now) === 'ended') {
      return {
        phase: 'none',
        war: null,
        canDeclare: canDeclareNow(guild, user?.id),
        // Войны других кланов, к которым можно присоединиться союзником (до 3 на сторону).
        assistable: assistableWars(guilds, guild, now),
        declareCost: { gold: WAR_DECLARE_COST_GOLD },
      };
    }
    const { war, side } = found;
    const enemyId = war2.enemySideId(war, side);
    const enemyGuild = guilds[enemyId] ? alliance.ensureAllianceGuild(guilds[enemyId]) : null;
    const enemyIds = (enemyGuild?.members || []).slice();

    // Цели по убыванию мощи; beaten — из эффективного прогресса (с учётом
    // сброса цикла, если все побиты). Профили целей догружаем из KV.
    const progress = war2.effectiveProgress(war, user.id, enemyIds);
    const targets = [];
    for (const uid of enemyIds) {
      const target = await loadUser(uid);
      if (!target) continue;
      targets.push({
        userId: uid,
        nick: displayLordName(target),
        power: heroPower(target),
        beaten: progress.beatenIds.includes(uid),
      });
    }
    targets.sort((a, b) => b.power - a.power);

    const budget = war2.battleBudget(war, user.id, now);
    const groupBonus = war2.groupBonusInfo(war, side, now);
    const allies = [];
    for (const a of war.allies || []) {
      const allyUser = await loadUser(a.userId);
      allies.push({ userId: a.userId, nick: allyUser ? displayLordName(allyUser) : 'Лорд', side: a.side });
    }

    // Урон по игрокам (1.8.1): war.damageByUser копится в recordWarBattle.
    // Сторона игрока — по членству в воюющих кланах, союзники — по записи
    // в war.allies (isAlly). ours/theirs — относительно стороны запросившего.
    const contributors = { ours: [], theirs: [] };
    for (const [uid, dmg] of Object.entries(war.damageByUser || {})) {
      const damage = Math.max(0, Math.round(Number(dmg) || 0));
      if (damage <= 0) continue;
      const allyEntry = (war.allies || []).find((a) => a.userId === uid);
      const isOurs = allyEntry
        ? allyEntry.side === side
        : (guild?.members || []).includes(uid);
      const contributorUser = await loadUser(uid);
      contributors[isOurs ? 'ours' : 'theirs'].push({
        userId: uid,
        nick: contributorUser ? displayLordName(contributorUser) : 'Лорд',
        damage,
        isAlly: Boolean(allyEntry),
      });
    }
    contributors.ours.sort((a, b) => b.damage - a.damage);
    contributors.theirs.sort((a, b) => b.damage - a.damage);

    return {
      phase: war2.warPhase(war, now),
      war: {
        id: war.id,
        side,
        opponent: enemyGuild ? {
          id: enemyGuild.id,
          name: enemyGuild.name,
          tag: enemyGuild.tag,
          emblem: enemyGuild.emblem,
        } : null,
        prepEndsAt: war.prepEndsAt || null,
        endsAt: war.endsAt,
        damage: { ours: war2.warScore(war, side), theirs: war2.warScore(war, enemyId) },
        targets,
        myProgress: {
          beatenCount: progress.beatenIds.length,
          totalTargets: targets.length,
          cycle: progress.cycle,
          battlesLeft: budget.left,
          hourResetsAt: budget.resetsAt,
        },
        groupBonus,
        allies,
        contributors,
        canDeclare: canDeclareNow(guild, user.id),
      },
      canDeclare: canDeclareNow(guild, user.id),
    };
  }

  // ── GET /api/alliance/war/state/:userId ──
  app.get('/api/alliance/war/state/:userId', async (req, res) => {
    try {
      const user = await loadUser(req.params.userId);
      if (!user) return res.status(404).json({ error: 'not found' });
      // Свежее состояние войны из KV (троттл) — тёплый инстанс иначе
      // отдаёт войну «как на cold start» (фикс «откатов после reload»).
      if (refreshGuilds) await refreshGuilds();
      res.json(await buildWarState(user));
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  // ── POST /api/alliance/war/declare ──
  app.post('/api/alliance/war/declare', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(req.body?.userId, req.securityContext?.requestId, async (user, markResult) => {
        // Каноническое поле — targetAllianceId; targetGuildId — легаси-алиас
        // (фронт слал его с рождения war v2, declare падал с WAR_TARGET_NOT_FOUND).
        const { userId, targetAllianceId, targetGuildId } = req.body;
        const targetId = targetAllianceId || targetGuildId;
        // Форс-свежее состояние кланов перед объявлением: стоимость войны и
        // «у кого уже есть активная война» проверяются по актуальному blob.
        if (refreshGuilds) await refreshGuilds({ force: true });
        const guild = guildOf(user);
        if (!user || !guild) return { status: 400, body: { error: 'not in alliance' } };
        if (!alliance.canManageAlliance(guild, userId)) return { status: 403, body: { error: 'Только офицеры и Магистр' } };
        const requestId = req.securityContext?.requestId;
        // CAS-retry: война уже создана первой попыткой (казна списана, war
        // раздан обоим blob) — возвращаем её по маркеру без повторного списания.
        const prev = alliance.readGuildProcessed(guild, requestId);
        if (prev?.warId) {
          const war = guild.activeWar?.id === prev.warId ? guild.activeWar : null;
          if (war) {
            const response = {
              status: 200,
              body: { war, replayed: true, alliance: await publicAllianceFull(guild, userId) },
            };
            markResult(response);
            return response;
          }
        }
        const result = war2.declareWar(guild, targetId, guilds);
        if (!result.ok) return { status: 400, body: { error: result.error, code: result.code, missingResource: result.missingResource } };
        alliance.markGuildProcessed(guild, requestId, { warId: result.war.id });
        const response = {
          status: 200,
          body: { war: result.war, alliance: await publicAllianceFull(guild, userId) },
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

  // ── POST /api/alliance/war/attack ──
  // Мутируются: профиль атакующего (слава/HP), война в двух guild blob
  // (урон, прогресс, лимит, бонус). Цель только ЧИТАЕТСЯ.
  async function warAttackOp(req, user, markResult) {
    const { userId, targetUserId } = req.body;
    const requestId = req.securityContext?.requestId;
    const now = Date.now();
    if (!user) return { status: 404, body: { error: 'not found' } };
    // Форс-свежая война перед боем: очки/HP замков обеих сторон должны
    // быть актуальны, а не с cold start (фикс «откатов после reload»).
    if (refreshGuilds) await refreshGuilds({ force: true });
    const guild = guildOf(user);

    const found = war2.findWarForUser(guilds, user);
    if (!found) return { status: 400, body: { error: 'Нет активной войны', code: 'WAR_NONE' } };
    const { side } = found;
    // 1.8.2: merge копий войны обеих сторон ДО любых мутаций — иначе урон,
    // нанесённый противником с другого инстанса, невидим и затирается записью.
    const war = war2.syncWarCopies(guilds, found.war);
    const phase = war2.warPhase(war, now);
    if (phase === 'ended') {
      war2.resolveWarIfEnded(guilds[war.attackerId] || guild, guilds, now);
      return { status: 400, body: { error: 'Война завершена', code: 'WAR_ENDED' } };
    }
    if (phase === 'preparing') {
      return { status: 400, body: { error: 'Война ещё готовится — рейды запрещены', code: 'WAR_PREPARING', prepEndsAt: war.prepEndsAt } };
    }

    // Blob воюющей стороны — носитель маркера идемпотентности и техов.
    const sideGuild = guilds[side] ? alliance.ensureAllianceGuild(guilds[side]) : null;
    const prevShared = sideGuild ? alliance.readGuildProcessed(sideGuild, requestId) : null;

    // Цель — через findUser (не только память).
    const target = await loadUser(targetUserId);
    if (!target) return { status: 404, body: { error: 'Цель не найдена' } };
    const enemyId = war2.enemySideId(war, side);
    const enemyGuild = guilds[enemyId] ? alliance.ensureAllianceGuild(guilds[enemyId]) : null;
    if (!enemyGuild || target.guildId !== enemyId) {
      return { status: 400, body: { error: 'Цель не из вражеского альянса', code: 'WAR_BAD_TARGET' } };
    }

    // Ротация целей: сброс цикла, если все побиты; побитую бить нельзя.
    // При CAS-retry (prevShared) цель уже записана побитой первой попыткой —
    // проверки пропускаем, итог берём из маркера.
    const progress = war2.ensureCycle(war, userId, enemyGuild.members || []);
    if (!prevShared) {
      if (progress.beatenIds.includes(targetUserId)) {
        return { status: 400, body: { error: 'Цель уже побита в этом цикле', code: 'WAR_TARGET_BEATEN' } };
      }
      const budget = war2.battleBudget(war, userId, now);
      if (budget.left <= 0) {
        return { status: 429, body: { error: 'Лимит боёв: 10 в час', code: 'WAR_HOURLY_LIMIT', hourResetsAt: budget.resetsAt } };
      }
    }

    const teamCheck = requireServerBattleTeam(user);
    if (!teamCheck.ok) return { status: teamCheck.status, body: { error: teamCheck.error } };
    const built = buildPlayerBattleTeam(user, { isPvp: true });
    if (!built.ok) return { status: built.status || 400, body: { error: built.error } };
    const defBuilt = buildPlayerBattleTeam(target, { isPvp: true });
    const defenders = defBuilt.ok ? defBuilt.team : [];

    // Детерминированный seed (requestId) — бой воспроизводим при retry и
    // аудируем по хэшу лога (как fort/boss).
    const result = simulateBattle(built.team, defenders, null, {
      seed: `war_${war.id}_${userId}_${targetUserId}_${requestId || now}`,
    });
    const won = result.winner === 'A';
    const battleLogHash = hashBattleLog(result);

    // Урон по стороне B боя (как fortAttackOp): хил/щиты не уменьшают урон.
    const baseDamage = result.log
      .filter((e) => e.targetSide === 'B')
      .reduce((s, e) => s + Math.max(0, Number(e.damage) || 0), 0);

    let damage;
    let groupBonus;
    if (prevShared) {
      damage = prevShared.damage || 0;
      groupBonus = prevShared.groupBonus || { attackers: 0, mult: 0, expiresAt: null };
    } else {
      // Групповой бонус: текущий атакующий сначала фиксируется в окне.
      war2.touchAttacker(war, side, userId, now);
      groupBonus = war2.groupBonusInfo(war, side, now);
      // Тех war_horn (warPointsPct) стороны усиливает урон войны.
      const warPointsPct = sideGuild ? (alliance.allianceTechBonuses(sideGuild).warPointsPct || 0) : 0;
      damage = Math.round(baseDamage * (1 + groupBonus.mult) * (1 + warPointsPct / 100));
      war2.recordWarBattle(war, { side, userId, targetUserId, damage, won, now });
      war2.consumeBattle(war, userId, now);
      alliance.markGuildProcessed(sideGuild, requestId, { damage, groupBonus, won, targetUserId });
    }

    // Слава — в клан самого игрока (для союзника — его собственный).
    alliance.awardAllianceActivity(user, won ? 'pvp_win' : 'pve_win', guilds, user.guildId, { sharedApplied: Boolean(prevShared) });
    // HP героев не тратится: applyBattleDmg восстанавливает полное HP.
    applyBattleDmg(user, built.heroUids, 0.5, { won });

    const budget = war2.battleBudget(war, userId, now);
    const effProgress = war2.effectiveProgress(war, userId, enemyGuild.members || []);
    const response = {
      status: 200,
      body: {
        won,
        result,
        battleLogHash,
        battleMeta: {
          mode: 'alliance_war',
          warId: war.id,
          backgroundTheme: 'siege-crossroads',
          enemies: defenders.map((fighter) => ({
            name: fighter.name,
            monsterId: fighter.monsterId,
            templateId: fighter.templateId,
            role: fighter.role,
            level: fighter.level,
          })),
        },
        damage,
        baseDamage,
        groupBonus,
        target: { userId: targetUserId, nick: displayLordName(target), beaten: won },
        war: {
          id: war.id,
          side,
          endsAt: war.endsAt,
          damage: { ours: war2.warScore(war, side), theirs: war2.warScore(war, enemyId) },
        },
        myProgress: {
          beatenCount: effProgress.beatenIds.length,
          totalTargets: (enemyGuild.members || []).length,
          cycle: effProgress.cycle,
          battlesLeft: budget.left,
          hourResetsAt: budget.resetsAt,
        },
        user: publicState(user),
        alliance: guild ? await publicAllianceFull(guild, userId) : null,
      },
    };
    markResult(response);
    await saveDataToDisk();
    return response;
  }

  app.post('/api/alliance/war/attack', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(
        req.body?.userId,
        req.securityContext?.requestId,
        (user, markResult) => warAttackOp(req, user, markResult),
      );
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  // ── POST /api/alliance/war/assist ──
  app.post('/api/alliance/war/assist', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(req.body?.userId, req.securityContext?.requestId, async (user, markResult) => {
        const { userId, warId, side } = req.body;
        if (!user) return { status: 404, body: { error: 'not found' } };
        // Форс-свежая война: союзник записывается в актуальную копию (фикс «откатов»).
        if (refreshGuilds) await refreshGuilds({ force: true });
        const sideGuild = guilds[side] ? alliance.ensureAllianceGuild(guilds[side]) : null;
        let war = sideGuild?.activeWar;
        if (!war || war.id !== warId) return { status: 404, body: { error: 'Война не найдена', code: 'WAR_NOT_FOUND' } };
        // 1.8.2: merge копий обеих сторон до записи союзника.
        war = war2.syncWarCopies(guilds, war);
        const requestId = req.securityContext?.requestId;
        // CAS-retry: союзник уже записан первой попыткой — повтор не дублирует.
        if (alliance.readGuildProcessed(sideGuild, requestId)?.assist === userId) {
          const response = { status: 200, body: { ok: true, replayed: true, warId, side, allies: war.allies } };
          markResult(response);
          return response;
        }
        const result = war2.joinWarAssist(war, user, side);
        if (!result.ok) return { status: 400, body: { error: result.error, code: result.code } };
        alliance.markGuildProcessed(sideGuild, requestId, { assist: userId });
        const response = { status: 200, body: { ok: true, warId, side, allies: war.allies } };
        markResult(response);
        await saveDataToDisk();
        return response;
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  // ── GET /api/alliance/war/leaderboard ──
  app.get('/api/alliance/war/leaderboard', (_req, res) => {
    res.json({ wars: war2.buildWarLeaderboard(guilds) });
  });
}

module.exports = { registerAllianceWarRoutes };
