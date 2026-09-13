/**
 * Ежедневный босс (1.8.1) — API роуты, логика в backend/daily-boss.js.
 *
 * Контракт для фронта:
 *   GET  /api/daily-boss/state/:userId — босс дня + пул боёв игрока
 *   POST /api/daily-boss/attack        — бой (полный battleResult + battleMeta,
 *                                        как гильд-босс/война, для BattleScene)
 *
 * Идемпотентность: withIdempotentResult (replay-кэш по requestId) — повтор
 * возвращает сохранённый ответ без повторной траты попытки и наград. Бой и
 * дроп детерминированы seed'ом от requestId, поэтому CAS-retry воспроизводит
 * тот же исход. Rate-limit/anti-abuse — ac.runAntiAbuseChecks (как battle).
 */
const { hashBattleLog } = require('../battle-log');
const dailyBoss = require('../daily-boss');
const { dungeonGoldForFloor } = require('./battle');
// У босса раунды — бюджет урона: бой обязан держать прежний предел (см.
// combat-engine: явный maxRounds = бюджетный режим, поведение не менялось).
const { BOSS_BATTLE_ROUNDS } = require('../combat-engine');

function registerDailyBossRoutes(app, deps) {
  const {
    users,
    ac,
    publicState,
    saveDataToDisk,
    respondPersistError,
    withIdempotentResult,
    requireServerBattleTeam,
    buildPlayerBattleTeam,
    simulateBattle,
    applyBattleDmg,
    applyPassiveIncome,
    capRewardCrystals,
    backpackAddItem,
    CHEST_TYPES,
    findUser,
  } = deps;

  // Цель грузим через findUser (не только память): на serverless профиль
  // мог не попасть на этот инстанс (как routes/alliance-war.js).
  async function loadUser(userId) {
    return users[userId] || (findUser ? await findUser(userId) : null);
  }

  // ── GET /api/daily-boss/state/:userId ──
  app.get('/api/daily-boss/state/:userId', async (req, res) => {
    try {
      const user = await loadUser(req.params.userId);
      if (!user) return res.status(404).json({ error: 'not found' });
      const now = Date.now();
      res.json({
        boss: dailyBoss.dailyBossInfo(now),
        pool: dailyBoss.dailyBossPublicState(user, now),
      });
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  // ── POST /api/daily-boss/attack ──
  // Мутируется только профиль атакующего (shared-объектов нет — босс
  // персональный), поэтому replay-обёртки withIdempotentResult достаточно.
  async function dailyBossAttackOp(req, user, markResult) {
    const { userId } = req.body;
    if (!user) return { status: 404, body: { error: 'not found' } };
    const now = Date.now();
    const requestId = req.securityContext?.requestId;

    const st = dailyBoss.ensureDailyBossState(user, now);
    if (st.battles <= 0) {
      return {
        status: 429,
        body: {
          error: 'Закончились бои ежедневного босса',
          code: 'DAILY_BOSS_EMPTY',
          msUntilNext: dailyBoss.msUntilNextRegen(user, now),
        },
      };
    }
    const teamCheck = requireServerBattleTeam(user);
    if (!teamCheck.ok) return { status: teamCheck.status, body: { error: teamCheck.error, code: teamCheck.code } };

    applyPassiveIncome(user);
    const built = buildPlayerBattleTeam(user, { isPvp: false });
    if (!built.ok) return { status: built.status || 400, body: { error: built.error, code: built.code } };

    // Босс масштабируется от собранного отряда (со всеми бонусами) ×1.2.
    const bossTeam = dailyBoss.buildDailyBossTeam(st.bossId, built.team);

    // Попытка тратится ПОСЛЕ всех валидаций (как energy pool): отклонённый
    // запрос пул не сжигает. Бой состоялся — попытка расходуется при любом
    // исходе (поражение не бесплатная разведка, как у гильд-босса).
    dailyBoss.spendDailyBossBattle(user, now);
    ac.runAntiAbuseChecks(user, 'battle', req, { route: 'daily_boss', bossId: st.bossId });

    // Детерминированный seed (requestId) — бой воспроизводим при retry и
    // аудируем по хэшу лога (как fort/boss/war).
    const seed = `daily_boss_${st.date}_${userId}_${requestId || now}`;
    // Сила и запас HP босса — по пробному бою ЭТОГО отряда (решение владельца
    // 13.09, DAILY_BOSS_PACE): босс от сырых статов не видел вещей, крита и
    // защиты, и средний/тяжёлый тир побеждал в 96–100% боёв за 2–3 раунда.
    const fightTeam = dailyBoss.calibrateDailyBossTeam(built.team, bossTeam, { seed, simulate: simulateBattle });
    const result = simulateBattle(built.team, fightTeam, null, { seed, maxRounds: BOSS_BATTLE_ROUNDS });
    const won = result.winner === 'A';
    const battleLogHash = hashBattleLog(result);
    applyBattleDmg(user, built.heroUids, 0.5, { won });

    // Награда за БОЙ (любой исход): золото по тиру данжа игрока + пыль ×3.
    user.resources = user.resources || {};
    const gold = dungeonGoldForFloor(Math.max(1, user.pveTier || 0));
    ac.applyResourceChange(user, { gold }, {
      actionType: 'daily_boss_fight',
      requestId,
      meta: { bossId: st.bossId, date: st.date, won },
    });
    user.heroDust = (user.heroDust || 0) + dailyBoss.DAILY_BOSS_DUST;
    const reward = { gold, heroDust: dailyBoss.DAILY_BOSS_DUST };

    let summonCardDrop = false;
    let chestDrop = null;
    if (won) {
      user.wins = (user.wins || 0) + 1;
      // Алмазы — через единый дневной кап (capRewardCrystals мутирует дневной
      // счётчик и возвращает фактическую выдачу).
      const crystals = dailyBoss.DAILY_BOSS_WIN_CRYSTALS;
      // 2.0.21 (аудит): выдача шла прямой записью — алмазы не попадали в журнал
      // экономики, и в отчётах их эмиссия была невидима.
      if (crystals > 0) {
        ac.applyResourceChange(user, { crystals }, {
          actionType: 'daily_boss_win',
          requestId: req.securityContext?.requestId,
        });
      }
      reward.crystals = crystals;
      // Шансовый дроп: 10% карта призыва, 25% железный сундук. Броски
      // детерминированы seed'ом боя — replay даёт тот же дроп.
      const rolls = dailyBoss.rollDailyBossDrops(seed);
      if (rolls.summonCard) {
        ac.applyResourceChange(user, { summonCards: 1 }, {
          actionType: 'daily_boss_drop',
          requestId: req.securityContext?.requestId,
        });
        summonCardDrop = true;
      }
      if (rolls.chest) {
        const add = backpackAddItem(user, 'chest', dailyBoss.DAILY_BOSS_CHEST_ID, 1);
        if (add.ok) {
          chestDrop = { id: dailyBoss.DAILY_BOSS_CHEST_ID, name: CHEST_TYPES[dailyBoss.DAILY_BOSS_CHEST_ID]?.name || dailyBoss.DAILY_BOSS_CHEST_ID, nameKey: `chest.name.${dailyBoss.DAILY_BOSS_CHEST_ID}` };
        }
      }
    } else {
      user.losses = (user.losses || 0) + 1;
    }

    const bossUnit = bossTeam[0];
    const response = {
      status: 200,
      body: {
        won,
        result,
        battleLogHash,
        battleMeta: {
          mode: 'daily_boss',
          backgroundTheme: 'siege-throne',
          enemies: [{
            name: bossUnit.name,
            nameKey: bossUnit.nameKey || null,
            image: bossUnit.image,
            templateId: bossUnit.templateId,
            monsterId: bossUnit.monsterId,
            role: bossUnit.role,
            level: bossUnit.level,
            isBoss: true,
          }],
        },
        reward,
        summonCardDrop,
        chestDrop,
        boss: dailyBoss.dailyBossInfo(now),
        pool: dailyBoss.dailyBossPublicState(user, now),
        user: publicState(user),
      },
    };
    markResult(response);
    await saveDataToDisk(userId);
    return response;
  }

  app.post('/api/daily-boss/attack', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(
        req.body?.userId,
        req.securityContext?.requestId,
        (user, markResult) => dailyBossAttackOp(req, user, markResult),
      );
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });
}

module.exports = { registerDailyBossRoutes };
