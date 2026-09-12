// Территория (шахты без алмазов + расширение + автосбор) — роуты вынесены из server.js.
const {
  TERRITORY_TYPES,
  TERRITORY_MAX_SLOTS,
  TERRITORY_GUARD_NAMES,
  TERRITORY_GUARD_HEROES,
  settleTerritory,
  territoryGuardTier,
  territoryRate,
  recallPenaltyPct,
  publicTerritoryState,
} = require('../territory');
const ts = require('../territory-squads');
const { parseTerritorySlotKey } = require('../validation/schemas');
const { normalizeResourceKey, unknownResourceTypeError } = require('../resources');
const { territoryExpandCost } = require('../economy');
const { territoryCollectBonus, territoryIncomeComparison } = require('../economy-features');
const { bumpDailyCounter, getDailyCounter } = require('../anti-cheat/security-profile');
const { questProgress } = require('../daily-quests');
const { enqueueSaveFailureHandler } = require('../request-persist');

// Единый дневной лимит сборов с шахт: одиночный /collect и /collect-all
// инкрементят ОДИН счётчик 'territoryCollects' — раньше лимит 24 стоял только
// на collect-all и обходился одиночными сборами. collect-all считается за
// 1 сбор независимо от числа слотов (списывать по слотам — наказывать за
// удобную кнопку относительно ручных кликов по каждой шахте).
const TERRITORY_COLLECT_DAILY_MAX = 24;

function registerTerritoryRoutes(app, deps) {
  const {
    users,
    ac,
    publicState,
    saveDataToDisk,
    respondPersistError,
    withIdempotentResult,
    applyPassiveIncome,
    woodCapFor,
    stoneCapFor,
    territoryHelpers,
    buildPlayerBattleTeam,
    simulateBattle,
    applyBattleDmg,
  } = deps;

  app.get('/api/territory/status/:userId', (req, res) => {
    const user = users[req.params.userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    applyPassiveIncome(user);
    const caps = { wood: woodCapFor(user), stone: stoneCapFor(user) };
    const helpers = territoryHelpers();
    // GET ничего не сохраняет: досчёт только в память. Двоения нет — мутирующий
    // запрос на холодном инстансе досчитает то же окно от persisted lastAccrueAt
    // ещё раз и сохранит один раз (settleTerritory идемпотентен).
    settleTerritory(user, Date.now(), helpers);
    res.json({
      territory: user.territory || {},
      territorySlots: user.territorySlots || { gold: 2, wood: 2, stone: 2, iron: 2 },
      maxSlots: TERRITORY_MAX_SLOTS,
      incomeComparison: territoryIncomeComparison(user.buildings, user.territorySlots),
      collectBonus: territoryCollectBonus(user, caps),
      territoryStats: {
        ...publicTerritoryState(user, helpers),
        // Те же поля дневного лимита, что отдаёт publicState в server.js, —
        // иначе после поллинга status UI «забывал» про кап 24 сбора.
        collectsToday: getDailyCounter(user, 'territoryCollects'),
        collectDailyMax: TERRITORY_COLLECT_DAILY_MAX,
      },
      warehouseFillPct: {
        wood: caps.wood > 0 ? Math.round((user.resources.wood || 0) / caps.wood * 100) : 0,
        stone: caps.stone > 0 ? Math.round((user.resources.stone || 0) / caps.stone * 100) : 0,
      },
    });
  });

  app.post('/api/territory/expand', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
        const { resType: rawResType, resource } = req.body;
        if (!user) return { status: 404, body: { error: 'not found' } };
        const resType = normalizeResourceKey(rawResType || resource);
        if (!resType || !TERRITORY_TYPES[resType]) {
          return { status: 400, body: { error: unknownResourceTypeError(rawResType || resource) } };
        }

        const slots = user.territorySlots[resType] || 2;
        if (slots >= TERRITORY_MAX_SLOTS) return { status: 400, body: { error: 'max slots' } };

        const cost = territoryExpandCost(slots);
        const charge = ac.chargeResources(user, { gold: cost }, {
          actionType: 'territory_expand',
          requestId: req.securityContext?.requestId,
          meta: { resType },
        });
        if (!charge.ok) return { status: 400, body: { error: charge.error } };
        // Повтор requestId при вытесненном replay-кэше: золото не списано —
        // слот повторно не выдаём.
        if (charge.idempotentReplay) {
          return { status: 200, body: { user: publicState(user), idempotentReplay: true } };
        }

        user.territorySlots[resType] = slots + 1;
        const result = { status: 200, body: { user: publicState(user) } };
        markResult(result);
        await saveDataToDisk(user.id);
        return result;
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  // Превью атаки на участок — создаёт battle session (как waves/pve)
  app.post('/api/territory/attack-preview', async (req, res) => {
    const { userId, slotKey, resType: rawResType, resource, slotIndex } = req.body;
    const user = req.gameUser || users[userId];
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

    const squadCheck = ts.requireFreeSquad(user, req.body.squadIndex);
    if (!squadCheck.ok) return res.status(squadCheck.status).json({ error: squadCheck.error, code: squadCheck.code });

    const session = await ac.createPveBattleSession(user, {
      type: 'territory',
      slotKey,
      resType,
      slotIndex,
      squadIndex: Number(req.body.squadIndex),
    });
    saveDataToDisk();
    res.json({
      battleId: session.battleId,
      battleExpiresAt: session.expiresAt,
      slotKey,
      resType,
      slotIndex,
    });
  });

  // Атака на участок (побеждаем "стража", захватываем)
  app.post('/api/territory/attack', async (req, res) => {
    const { userId, slotKey, resType: rawResType, resource, slotIndex, battleId } = req.body;
    const user = req.gameUser || users[userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    if (!battleId) {
      return res.status(400).json({ error: 'battleId required — обновите превью атаки', code: 'BATTLE_ID_REQUIRED' });
    }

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

    const squadCheck = ts.requireFreeSquad(user, req.body.squadIndex);
    if (!squadCheck.ok) return res.status(squadCheck.status).json({ error: squadCheck.error, code: squadCheck.code });

    const sessionResult = await ac.consumePveBattleSession(user, battleId);
    if (!sessionResult.ok) return res.status(400).json(sessionResult);
    // Как в боях подземелья и башни: сейв не лёг из-за конфликта версии —
    // сессию назад, чтобы повтор сыграл тот же бой (см. armBattleSessionRelease).
    if (typeof ac.releasePveBattleSession === 'function') {
      enqueueSaveFailureHandler((err) => (err && err.code === 'STORAGE_CONFLICT'
        ? ac.releasePveBattleSession(user, battleId) : null));
    }
    if (sessionResult.session.type !== 'territory') {
      return res.status(400).json({ error: 'Неверный тип сессии боя', code: 'BATTLE_TYPE_MISMATCH' });
    }
    if (
      sessionResult.session.slotKey !== slotKey
      || sessionResult.session.resType !== resType
      || sessionResult.session.slotIndex !== slotIndex
      || sessionResult.session.squadIndex !== Number(req.body.squadIndex)
    ) {
      return res.status(400).json({ error: 'Участок не совпадает с сессией боя', code: 'BATTLE_SLOT_MISMATCH' });
    }

    applyPassiveIncome(user);
    ac.runAntiAbuseChecks(user, 'battle', req, { route: 'territory', battleId, slotKey });

    const built = buildPlayerBattleTeam(user, { isPvp: false, heroUids: squadCheck.heroUids });
    if (!built.ok) return res.status(built.status || 400).json({ error: built.error, code: built.code });
    const { team: buffedSyn, heroUids } = built;

    // Внутри шахты — не одинокий страж, а логово: ур.1 средние монстры,
    // ур.2 сильные. Состав и сила берутся из TERRITORY_GUARD_TIERS.
    const tier = territoryGuardTier(slotIndex);
    const type = TERRITORY_TYPES[resType];
    const lordScale = 1 + (user.lordLevel || 1) * 0.02;
    const guardName = TERRITORY_GUARD_NAMES[slotIndex % TERRITORY_GUARD_NAMES.length];
    const guard = Array.from({ length: tier.count }, (_, i) => {
      const nameIdx = (slotIndex + i) % TERRITORY_GUARD_NAMES.length;
      const sm = tier.statMult * (i === 0 ? 1 : 0.85);
      return {
        name: i === 0 ? guardName : TERRITORY_GUARD_NAMES[nameIdx],
        // nameKey — ключ i18n (territory.guard.<idx>); name — русский фолбэк.
        nameKey: `territory.guard.${nameIdx}`,
        role: i === 0 ? 'tank' : 'dps',
        // Боевой спрайт — герой battle-arena по templateId (2.1.x: рядовых
        // монстров не осталось); без него страж был чёрным квадратом.
        templateId: TERRITORY_GUARD_HEROES[nameIdx % TERRITORY_GUARD_HEROES.length],
        unitType: 'hero',
        level: Math.round(tier.levelBase + i * 2),
        stats: {
          str: Math.round((48 + i * 6) * sm), int: Math.round(30 * sm), sta: Math.round((62 + i * 5) * sm),
          agi: Math.round(28 * sm), acc: Math.round(28 * sm),
        },
        maxHp: Math.round(type.guardBaseHp * tier.hpMult * (i === 0 ? 1 : 0.8) * lordScale),
        skills: [
          { slot: 1, name: 'Удар стража', unlockLevel: 1, damagePct: 130, healPct: 0, cooldown: 2, level: 6 },
          { slot: 3, name: 'Стойка', desc: 'Raises own DEF', unlockLevel: 1, damagePct: 0, healPct: 0, durationTurns: 2, cooldown: 3, level: 4 },
        ],
      };
    });

    const result = simulateBattle(buffedSyn, guard, null, { seed: sessionResult.session.seed });
    applyBattleDmg(user, heroUids, 0.5, { won: result.winner === 'A' });
    // 1.5.8: территория — только захват шахты. Победа НЕ учитывается в статистике,
    // опыт Лорда и пыль НЕ начисляются (иначе это была неограниченная ферма
    // побед/LordXP/пыли — см. аудит). Смысл боя — посадить отряд в шахту.

    let captured = false;
    let captureReward = 0;
    if (result.winner === 'A') {
      captured = true;
      user.territory = user.territory || {};
      // Поля settle сразу на месте: гидрация старой схемы — только для слотов,
      // захваченных до перехода на ленивый досчёт.
      user.territory[slotKey] = {
        claimed: true,
        claimedAt: Date.now(),
        lastAccrueAt: Date.now(),
        accruedManual: 0,
        lostAmount: 0,
        resType,
        squadIndex: Number(req.body.squadIndex),
      };
      captureReward = Math.round(territoryRate(slotIndex) * 0.5);
      ac.applyResourceChange(user, { [resType]: captureReward }, {
        actionType: 'territory_capture_reward',
        requestId: req.securityContext?.requestId,
        meta: { slotKey, resType },
      });
    }

    ac.recordClaim(user, 'battle', battleId, { requestId: req.securityContext?.requestId, territory: true, captured });
    saveDataToDisk();
    res.json({
      result,
      captured,
      captureReward: captured ? { resource: resType, amount: captureReward } : null,
      battleMeta: { mode: 'territory', resType, slotIndex, guardName, guardNameKey: `territory.guard.${slotIndex % TERRITORY_GUARD_NAMES.length}`, captured, battleId },
      user: publicState(user),
    });
  });

  app.post('/api/territory/collect-all', (req, res) => {
    const { userId } = req.body;
    const user = users[userId];
    if (!user) return res.status(404).json({ error: 'not found' });

    const collectsToday = getDailyCounter(user, 'territoryCollects');
    if (collectsToday >= TERRITORY_COLLECT_DAILY_MAX) {
      return res.status(429).json({
        error: 'Дневной лимит сбора с участков исчерпан',
        code: 'TERRITORY_COLLECT_DAILY_LIMIT',
        dailyCap: TERRITORY_COLLECT_DAILY_MAX,
      });
    }

    applyPassiveIncome(user);
    const helpers = territoryHelpers();
    settleTerritory(user, Date.now(), helpers);
    const collected = {};
    let slotsCollected = 0;
    const requestId = req.securityContext?.requestId;

    for (const [slotKey, slot] of Object.entries(user.territory || {})) {
      if (!slot?.claimed) continue;
      const resType = normalizeResourceKey(slot.resType);
      if (!resType || !TERRITORY_TYPES[resType]) continue;
      // Выплата — из накопленного settleTerritory, а не пересчёт от claimedAt.
      const amount = Math.floor(slot.accruedManual || 0);
      if (amount <= 0) continue;
      collected[resType] = (collected[resType] || 0) + amount;
      // Новый цикл: штраф отзыва и накопление стартуют заново; сгоревшее
      // (lostAmount) живёт накопительно и не сбрасывается.
      slot.claimedAt = Date.now();
      slot.lastAccrueAt = slot.claimedAt;
      slot.accruedManual = 0;
      slotsCollected += 1;
    }

    if (Object.keys(collected).length > 0) {
      ac.applyResourceChange(user, collected, {
        actionType: 'territory_collect_all',
        requestId,
        meta: { slotsCollected },
      });
    }

    if (slotsCollected > 0) {
      bumpDailyCounter(user, 'territoryCollects');
      questProgress(user, 'territoryCollects');
    }
    saveDataToDisk();

    res.json({ collected, slotsCollected, user: publicState(user) });
  });

  app.post('/api/territory/collect', (req, res) => {
    const { userId, slotKey } = req.body;
    const user = users[userId];
    if (!user) return res.status(404).json({ error: 'not found' });

    // Тот же дневной счётчик, что и у collect-all: иначе лимит 24 обходился
    // одиночными сборами по каждой шахте.
    const collectsToday = getDailyCounter(user, 'territoryCollects');
    if (collectsToday >= TERRITORY_COLLECT_DAILY_MAX) {
      return res.status(429).json({
        error: 'Дневной лимит сбора с участков исчерпан',
        code: 'TERRITORY_COLLECT_DAILY_LIMIT',
        dailyCap: TERRITORY_COLLECT_DAILY_MAX,
      });
    }

    const slot = user.territory && user.territory[slotKey];
    if (!slot || !slot.claimed) return res.status(400).json({ error: 'not captured' });

    const resType = normalizeResourceKey(slot.resType);
    if (!resType || !TERRITORY_TYPES[resType]) {
      return res.status(400).json({ error: unknownResourceTypeError(slot.resType) });
    }

    applyPassiveIncome(user);
    settleTerritory(user, Date.now(), territoryHelpers());
    const amount = Math.floor(slot.accruedManual || 0);
    if (amount <= 0) return res.json({ amount: 0, user: publicState(user) });

    ac.applyResourceChange(user, { [resType]: amount }, {
      actionType: 'territory_collect',
      requestId: req.securityContext?.requestId,
      meta: { slotKey, resType },
    });
    // Новый цикл: штраф отзыва и накопление стартуют заново.
    slot.claimedAt = Date.now();
    slot.lastAccrueAt = slot.claimedAt;
    slot.accruedManual = 0;
    slot.resType = resType;
    bumpDailyCounter(user, 'territoryCollects');
    questProgress(user, 'territoryCollects');
    saveDataToDisk();

    res.json({ amount, user: publicState(user) });
  });

  // Отзыв отряда с шахты. Досрочно — часть добытого сгорает: до 2 ч теряется
  // 50%, на 3-м часу 35%, на последнем 25%. Отработавший полный цикл отряд
  // уходит без потерь и забирает всё.
  app.post('/api/territory/release', (req, res) => {
    const { userId, slotKey } = req.body;
    const user = users[userId];
    if (!user) return res.status(404).json({ error: 'not found' });

    const slot = user.territory?.[slotKey];
    if (!slot?.claimed) {
      if (user.territory) delete user.territory[slotKey];
      return res.json({ collected: null, penaltyPct: 0, user: publicState(user) });
    }

    applyPassiveIncome(user);
    settleTerritory(user, Date.now(), territoryHelpers());
    const resType = normalizeResourceKey(slot.resType);
    // Штраф — от claimedAt старта цикла; выплата — из накопленного settle.
    const penaltyPct = recallPenaltyPct(slot);
    let paid = 0;
    if (resType && TERRITORY_TYPES[resType]) {
      paid = Math.floor((slot.accruedManual || 0) * (1 - penaltyPct));
      if (paid > 0) {
        ac.applyResourceChange(user, { [resType]: paid }, {
          actionType: 'territory_recall',
          requestId: req.securityContext?.requestId,
          meta: { slotKey, resType, penaltyPct },
        });
      }
    }

    delete user.territory[slotKey];
    saveDataToDisk();
    res.json({
      collected: paid > 0 ? { resource: resType, amount: paid } : null,
      penaltyPct,
      user: publicState(user),
    });
  });
}

module.exports = { registerTerritoryRoutes, TERRITORY_COLLECT_DAILY_MAX };
