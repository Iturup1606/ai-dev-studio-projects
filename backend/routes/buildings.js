const BP = require('../buildings-progression');

// Ошибка сохранения после исчерпания retry — честный 503 клиенту.
function respondPersistError(res, e) {
  if (e?.code === 'STORAGE_CONFLICT') {
    return res.status(503).json({ error: 'Конфликт сохранения. Повторите действие.', code: 'STORAGE_CONFLICT' });
  }
  console.error('⚠️  building route persist:', e.message);
  return res.status(503).json({ error: 'Прогресс не удалось сохранить. Повторите действие.', code: 'PERSISTENCE_FAILED' });
}

const { THIRD_SLOT_CRYSTALS } = require('../economy-features');

function registerBuildingRoutes(app, deps) {
  const {
    users,
    guilds,
    ac,
    publicState,
    saveDataToDisk,
    withConflictRetry,
    withIdempotentResult,
    applyPassiveIncome,
    BUILDINGS_META,
    MAX_BUILDING_LEVEL,
    MAX_CASTLE_LEVEL,
    getResourceAmount,
    notEnoughRes,
    upgradeCost,
    buildingUpgradeDuration,
    castleUpgradeDuration,
    getResearchEffect,
    freeConstructionSlot,
    activeConstructionQueues,
    autoClaimConstruction,
    autoClaimResearch,
    requiredCastleLevelForBuilding,
    castleGateError,
    speedupCost,
    ensureCastleTreasury,
    donateTreasuryPoints,
    CASTLE_DONATE_MIN,
    CASTLE_DONATE_DAILY_CAP,
    normalizeResourceKey,
  } = deps;

  app.post('/api/building/upgrade', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
        const { building } = req.body;
        if (!user) return { status: 404, body: { error: 'not found' } };
        if (!BUILDINGS_META[building]) return { status: 400, body: { error: 'unknown building' } };

        applyPassiveIncome(user);
        autoClaimConstruction(user);
        const slotKey = freeConstructionSlot(user);
        if (!slotKey) {
          return { status: 400, body: { error: 'Все строительные слоты заняты', queues: activeConstructionQueues(user) } };
        }
        // Одно здание — одна очередь: без проверки его можно было поставить во
        // ВСЕ слоты сразу. Оба апгрейда целили в один уровень (12→13), второй
        // завершался no-op (13→13), а ресурсы сгорали при старте.
        const alreadyQueued = ['constructionQueue', 'constructionQueue2', 'constructionQueue3']
          .some((k) => user[k]?.type === 'building' && user[k]?.key === building);
        if (alreadyQueued) {
          return { status: 409, body: { error: 'Здание уже улучшается', code: 'BUILDING_ALREADY_UPGRADING' } };
        }

        const lvl = user.buildings[building].level;
        if (lvl >= MAX_BUILDING_LEVEL) return { status: 400, body: { error: 'max level' } };

        // 1.5.8: мягкий пороговый гейт по замку (до 5 свободно, 6–10 — замок 5,
        // 11+ — замок 10, дальше без ограничений).
        const needCastle = requiredCastleLevelForBuilding(lvl);
        if ((user.castleLevel || 1) < needCastle) {
          return { status: 400, body: castleGateError(needCastle) };
        }

        const discount = getResearchEffect(user, 'construction');
        // 1.6.0: тех альянса forge_pact (buildDiscountPct) — скидка на улучшение
        // зданий игрока. Раньше эффект считался в techBonuses, но не применялся.
        let allianceDiscount = 0;
        if (user.guildId && guilds?.[user.guildId]) {
          const alliance = require('../alliance');
          allianceDiscount = alliance.allianceTechBonuses(alliance.ensureAllianceGuild(guilds[user.guildId])).buildDiscountPct || 0;
        }
        const totalDiscount = 1 - (1 - discount) * (1 - allianceDiscount / 100);
        // 1.4.1: здания карты города считаются по новой сезонной прогрессии —
        // цена в ДВУХ ресурсах (дерево/камень/железо), золото не участвует.
        const mapId = BP.BUILDING_IDS.find((id) => BP.STORAGE_KEY[id] === building);
        let cost;
        if (mapId) {
          const raw = BP.upgradeCostFor(mapId, lvl + 1) || {};
          cost = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Math.round(v * (1 - totalDiscount))]));
        } else {
          const resKey = BUILDINGS_META[building].resource;
          cost = { [resKey]: Math.round(upgradeCost(building, lvl) * (1 - totalDiscount)) };
        }

        for (const [resKey, amount] of Object.entries(cost)) {
          const have = getResourceAmount(user, resKey);
          if (have < amount) {
            return { status: 400, body: { error: notEnoughRes(resKey, amount, have), missingResource: resKey } };
          }
        }

        const charge = ac.chargeResources(user, cost, {
          actionType: 'building_upgrade',
          requestId: req.securityContext?.requestId,
          meta: { building, level: lvl + 1 },
        });
        if (!charge.ok) return { status: 400, body: { error: charge.error } };
        // Повтор requestId при вытесненном replay-кэше: списание задедуплено —
        // вторую постройку того же запроса не запускаем (бесплатный апгрейд).
        if (charge.idempotentReplay) {
          return { status: 200, body: { user: publicState(user), idempotentReplay: true } };
        }

        const duration = Math.round(buildingUpgradeDuration(lvl) * (1 - discount));
        user[slotKey] = { type: 'building', key: building, targetLevel: lvl + 1, finishAt: Date.now() + duration * 1000, duration };
        if (user.guildId && guilds?.[user.guildId]) {
          const alliance = require('../alliance');
          alliance.pushHelpRequest(user, alliance.ensureAllianceGuild(guilds[user.guildId]), 'building', slotKey);
        }
        const result = { status: 200, body: { user: publicState(user) } };
        markResult(result);
        await saveDataToDisk();
        return result;
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  app.post('/api/building/claim', async (req, res) => {
    try {
      const { status, body } = await withConflictRetry(req.body.userId, async (user) => {
        if (!user) return { status: 404, body: { error: 'not found' } };
        const claimed = autoClaimConstruction(user);
        if (!claimed) return { status: 400, body: { error: 'not ready' } };
        await saveDataToDisk();
        return { status: 200, body: { claimed, user: publicState(user) } };
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  /**
   * Третий слот стройки за алмазы (1.9.38).
   *
   * После того как время стало главным лимитом застройки, платящему нечем было
   * обогнать активного F2P: ресурсы докупались, а очередь оставалась той же.
   * Слот живёт до конца сезона — вместе с застройкой он и сбрасывается.
   */
  app.post('/api/building/buy-slot', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
        if (!user) return { status: 404, body: { error: 'not found' } };
        if (user.thirdBuildSlot) {
          return { status: 400, body: { error: 'Третий слот уже открыт', code: 'SLOT_ALREADY_OWNED' } };
        }
        const cost = THIRD_SLOT_CRYSTALS;
        const charge = ac.chargeResources(user, { crystals: cost }, {
          actionType: 'build_slot_buy',
          requestId: req.securityContext?.requestId,
        });
        if (!charge.ok) {
          return { status: 400, body: { error: notEnoughRes('crystals', cost, getResourceAmount(user, 'crystals')) } };
        }
        user.thirdBuildSlot = true;
        const result = { status: 200, body: { cost, user: publicState(user) } };
        markResult(result);
        await saveDataToDisk();
        return result;
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  app.post('/api/building/speedup', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
        if (!user) return { status: 404, body: { error: 'not found' } };
        autoClaimConstruction(user);
        // 1.9.38: слотов может быть три (третий покупается за алмазы).
        const queueKey = req.body.slot === 3 ? 'constructionQueue3'
          : req.body.slot === 2 ? 'constructionQueue2' : 'constructionQueue';
        const q = user[queueKey];
        if (!q) return { status: 400, body: { error: 'nothing to speed up' } };

        const secondsLeft = Math.max(0, Math.round((q.finishAt - Date.now()) / 1000));
        const cost = speedupCost(secondsLeft);
        const charge = ac.chargeResources(user, { crystals: cost }, {
          actionType: 'building_speedup',
          requestId: req.securityContext?.requestId,
          meta: { slot: req.body.slot },
        });
        if (!charge.ok) {
          return { status: 400, body: { error: notEnoughRes('crystals', cost, getResourceAmount(user, 'crystals')) } };
        }

        q.finishAt = Date.now();
        const claimed = autoClaimConstruction(user);
        const result = { status: 200, body: { cost, claimed, user: publicState(user) } };
        markResult(result);
        await saveDataToDisk();
        return result;
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  app.post('/api/castle/upgrade', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
        if (!user) return { status: 404, body: { error: 'not found' } };
        applyPassiveIncome(user);
        autoClaimConstruction(user);
        const slotKey = freeConstructionSlot(user);
        if (!slotKey) {
          return { status: 400, body: { error: 'Все строительные слоты заняты', queues: activeConstructionQueues(user) } };
        }
        // Замок — тоже одна очередь: два апгрейда замка в разных слотах целили
        // в один уровень, второй завершался no-op, ресурсы сгорали.
        const castleQueued = ['constructionQueue', 'constructionQueue2', 'constructionQueue3']
          .some((k) => user[k]?.type === 'castle');
        if (castleQueued) {
          return { status: 409, body: { error: 'Замок уже улучшается', code: 'BUILDING_ALREADY_UPGRADING' } };
        }

        const lvl = user.castleLevel || 1;
        if (lvl >= MAX_CASTLE_LEVEL) return { status: 400, body: { error: 'max level' } };

        // Замок теперь качается камнем и железом, как остальные здания карты.
        const cost = BP.upgradeCostFor('castle', lvl + 1) || {};
        for (const [resKey, amount] of Object.entries(cost)) {
          const have = getResourceAmount(user, resKey);
          if (have < amount) {
            return { status: 400, body: { error: notEnoughRes(resKey, amount, have), missingResource: resKey } };
          }
        }
        const charge = ac.chargeResources(user, cost, {
          actionType: 'castle_upgrade',
          requestId: req.securityContext?.requestId,
          meta: { level: lvl + 1 },
        });
        if (!charge.ok) return { status: 400, body: { error: charge.error } };
        // Повтор requestId при вытесненном replay-кэше: списание задедуплено —
        // вторую постройку замка того же запроса не запускаем.
        if (charge.idempotentReplay) {
          return { status: 200, body: { user: publicState(user), idempotentReplay: true } };
        }

        const duration = castleUpgradeDuration(lvl);
        user[slotKey] = { type: 'castle', key: 'castle', targetLevel: lvl + 1, finishAt: Date.now() + duration * 1000, duration };
        const result = { status: 200, body: { user: publicState(user) } };
        markResult(result);
        await saveDataToDisk();
        return result;
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  app.post('/api/castle/donate', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
        const { resType: rawResType, amount } = req.body;
        if (!user) return { status: 404, body: { error: 'not found' } };

        const resType = normalizeResourceKey(rawResType);
        if (resType !== 'wood' && resType !== 'stone') {
          return { status: 400, body: { error: 'Можно пожертвовать только дерево или камень' } };
        }

        const batch = Math.floor(Number(amount) || 0);
        if (batch < CASTLE_DONATE_MIN) {
          return { status: 400, body: { error: `Минимум ${CASTLE_DONATE_MIN} за раз` } };
        }

        applyPassiveIncome(user);
        const treasury = ensureCastleTreasury(user);
        const donatedToday = resType === 'wood' ? treasury.woodToday : treasury.stoneToday;
        if (donatedToday + batch > CASTLE_DONATE_DAILY_CAP) {
          return { status: 400, body: { error: `Дневной лимит ${CASTLE_DONATE_DAILY_CAP}` } };
        }

        const have = getResourceAmount(user, resType);
        if (have < batch) return { status: 400, body: { error: notEnoughRes(resType, batch, have) } };

        const charge = ac.chargeResources(user, { [resType]: batch }, {
          actionType: 'castle_donate',
          requestId: req.securityContext?.requestId,
          meta: { resType, batch },
        });
        if (!charge.ok) return { status: 400, body: { error: charge.error } };
        // Повтор requestId при вытесненном replay-кэше: ресурс не списан —
        // очки казны и опыт лорда повторно не начисляем.
        if (charge.idempotentReplay) {
          return {
            status: 200,
            body: {
              donated: 0,
              resType,
              pointsGained: 0,
              lordXp: 0,
              treasury: deps.publicCastleTreasury(user),
              user: publicState(user),
              idempotentReplay: true,
            },
          };
        }

        const points = donateTreasuryPoints(resType, batch);
        treasury.points += points;
        if (resType === 'wood') treasury.woodToday += batch;
        else treasury.stoneToday += batch;

        const lordXp = Math.max(1, Math.floor(batch / 200));
        deps.addLordXpServer(user, lordXp);

        const result = {
          status: 200,
          body: {
            donated: batch,
            resType,
            pointsGained: points,
            lordXp,
            treasury: deps.publicCastleTreasury(user),
            user: publicState(user),
          },
        };
        markResult(result);
        await saveDataToDisk();
        return result;
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  app.post('/api/research/speedup', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
        if (!user) return { status: 404, body: { error: 'not found' } };
        autoClaimResearch(user);
        const q = user.researchQueue;
        if (!q) return { status: 400, body: { error: 'nothing to speed up' } };

        const secondsLeft = Math.max(0, Math.round((q.finishAt - Date.now()) / 1000));
        const cost = speedupCost(secondsLeft);
        const charge = ac.chargeResources(user, { crystals: cost }, {
          actionType: 'research_speedup',
          requestId: req.securityContext?.requestId,
        });
        if (!charge.ok) {
          return { status: 400, body: { error: notEnoughRes('crystals', cost, getResourceAmount(user, 'crystals')) } };
        }

        q.finishAt = Date.now();
        const claimed = autoClaimResearch(user);
        const result = { status: 200, body: { cost, claimed, user: publicState(user) } };
        markResult(result);
        await saveDataToDisk();
        return result;
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });
}

module.exports = { registerBuildingRoutes };
