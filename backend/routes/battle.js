const crypto = require('crypto');
const { simulatePvpBattle } = require('../pvp-pace');
const { resolveDefenders } = require('../defense-squad');
const { hashBattleLog } = require('../battle-log');
const {
  estimateBattlerPower, ACC_CRIT_COEF, ACC_CRIT_SOFT_CAP, CRIT_CHANCE_CAP, CRIT_MULT_CAP,
} = require('../combat-engine');

const { playerCritChance, softBudget, baseCritMultiplier, accCritDamageBonus } = require('../combat/crit-defense');

/**
 * Крит и защита ровно по боевым формулам (resolveHit, ветка героя игрока в
 * combat-engine) — профиль не должен врать. 13.09: у героя игрока шанс без
 * потолка 0.65 (до 100%, избыток — в силу крита), сила крита — от редкости и
 * без потолка ×4.0, защита — плавный бюджет вместо обрезки 0.80. Прежняя копия
 * формул здесь занижала шанс и силу крита и резала защиту на 0.80 (аудит 13.09).
 */
const critRawOf = (h) => Math.min(ACC_CRIT_SOFT_CAP, (h.stats?.acc || 0) * ACC_CRIT_COEF) + (h.critChanceBonus || 0);
const critChanceOf = (h) => (h.playerHero
  ? playerCritChance(critRawOf(h)).chance
  : Math.max(0.05, Math.min(CRIT_CHANCE_CAP, critRawOf(h))));
const critMultOf = (h) => (h.playerHero
  ? baseCritMultiplier(h.rarity) + (h.equipSpecials?.critDamage || 0)
    + accCritDamageBonus(h.stats?.acc || 0, true) + playerCritChance(critRawOf(h)).overflow
  : Math.min(CRIT_MULT_CAP, baseCritMultiplier(h.rarity) + (h.equipSpecials?.critDamage || 0) + accCritDamageBonus(h.stats?.acc || 0)));
const defenseOf = (h) => (h.playerHero
  ? softBudget((h.statBonuses?.defensePct || 0) + (h.passiveDefPct || 0) + (h.equipSpecials?.damageAbsorb || 0))
  : Math.min(0.8, h.statBonuses?.defensePct || 0));
const storage = require('../storage');
const { enqueueSaveFailureHandler } = require('../request-persist');

/**
 * Сессия боя гасится ДО сохранения игрока. Если сейв не лёг из-за конфликта
 * версии (STORAGE_CONFLICT — точно ничего не записано), возвращаем сессию:
 * автоповтор клиента сыграет тот же бой (тот же seed) вместо «Этот бой уже
 * завершён». Прочие ошибки сейва сессию не трогают: неизвестно, записалось
 * ли что-то, а двойная награда хуже потерянного боя.
 */
function armBattleSessionRelease(ac, user, battleId) {
  if (!ac || typeof ac.releasePveBattleSession !== 'function') return;
  enqueueSaveFailureHandler((err) => (err && err.code === 'STORAGE_CONFLICT'
    ? ac.releasePveBattleSession(user, battleId) : null));
}
const glory = require('../glory');
const { battleSimOpts } = require('../battle-utils');
const { simulateTowerBattle } = require('../pve-pace');
const {
  strictInteger, validateMapSelection, markMapStageCompletedToday,
  resolveBattleContextFromSession, mapStageCrystals,
} = require('../battle-context');
const { TEMPER_MATERIAL } = require('../gear-forging');
const { REFORGE_MATERIAL, mapReforgeRunes } = require('../gear-reforge');
// Шанс закалочного ядра на обычном этаже карты: 8% на первом, +3% за этаж
// (до 32% на девятом). На боссе — всегда, и тем больше, чем дальше карта.
const MAP_TEMPER_CORE_BASE_CHANCE = 0.08;
/**
 * Карты призыва за рубежный этаж башни (2.0.21, заказ владельца: «каждые 10
 * уровней в наградах добавь 5 карточек призыва»).
 *
 * Рубеж — единственное место в башне, где падает валюта героев: обычные этажи
 * платят золотом и алмазами. Отсюда и заметность — до десятого этажа игрок
 * копит на призыв, а рубеж даёт сразу половину десятки.
 */
const TOWER_MILESTONE_CARDS = 5;
const MAP_TEMPER_CORE_STEP = 0.03;
const { ECON_SCALE } = require('../economy');
const { consumeFarmBattle, applyFarmFactor } = require('../farm-limits');
const { pvpEnergy, dungeonEnergy, towerEnergy, ENERGY_POOLS, BUY_BATTLES_COUNT, BUY_BATTLES_COST } = require('../battle-energy');
const { recordPvpAttack, pvpWinStreak } = require('../pvp-history');
const { getPveBattleSession } = require('../anti-cheat/battle-sessions');
const { cfg } = require('../remote-config');
const ACTIVE_REWARD_MULTIPLIER = 3;
/**
 * Ресурсные награды за БОИ подняты на 50% (2.0.22, решение владельца) — вместе
 * с уменьшением пассивного дохода зданий вдвое (BUILDING_INCOME_MULT в
 * server.js). Смысл пары правок один: город должен кормиться боями, а не
 * временем, проведённым вне игры.
 *
 * Множитель трогает ТОЛЬКО мягкие ресурсы (золото, дерево, камень, железо).
 * Алмазы, рубины, пыль и карты идут своими путями и не меняются.
 */
const RESOURCE_REWARD_BOOST = 1.5;
/** Множитель наград ивента («x2 дропа»), пока ивент включён. */
const eventMult = () => (cfg('events.active', false) ? cfg('events.dropMultiplier', 1) : 1);

// 1.7.0: лестница золота подземелья (решение владельца): ~10К до F200,
// 15К на F200–299, 20К на F300–399, 25К с F400. База ×ECON_SCALE. Дерево
// платится наравне с золотом, железо (только боссы) — четверть золота.
// Рефарм пройденных этажей платит по этажу боя; затухание за гринд —
// farm-limits.js (кристаллы и пыль не затухают).
const DUNGEON_GOLD_TIERS = [
  { minFloor: 400, base: 2500 },
  { minFloor: 300, base: 2000 },
  { minFloor: 200, base: 1500 },
  { minFloor: 1, base: 1000 },
];
function dungeonGoldForFloor(floor) {
  for (const tier of DUNGEON_GOLD_TIERS) {
    if (floor >= tier.minFloor) return tier.base * ECON_SCALE;
  }
  return DUNGEON_GOLD_TIERS[DUNGEON_GOLD_TIERS.length - 1].base * ECON_SCALE;
}

// 1.5.8: учёт побед по режимам (данж/башня/карта/волны/PvP) — для админ-панели и
// рейтинга «Чемпионы»/«Афродиты» (там теперь считаются ТОЛЬКО победы в PvP).
function bumpModeWin(user, mode) {
  if (!user.winsByMode || typeof user.winsByMode !== 'object') user.winsByMode = {};
  user.winsByMode[mode] = (user.winsByMode[mode] || 0) + 1;
}

// Карта выдаёт 2 случайных ресурса из 4 (+ алмазы отдельно). Выбор детерминирован
// по battleId, чтобы повтор идемпотентного запроса дал ту же награду (1.5.7).
const MAP_RESOURCE_KEYS = ['gold', 'wood', 'stone', 'iron'];
function pickTwoMapResources(seedStr) {
  let h = 2166136261;
  const s = String(seedStr || '');
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const a = Math.abs(h) % 4;
  let b = Math.abs(Math.imul(h ^ 0x9e3779b9, 2654435761)) % 3;
  if (b >= a) b += 1; // равномерно по оставшимся 3 → b != a
  return [MAP_RESOURCE_KEYS[a], MAP_RESOURCE_KEYS[b]];
}

function registerBattleRoutes(app, deps) {
  const {
    users,
    ac,
    publicState,
    saveDataToDisk,
    respondPersistError,
    withIdempotentResult,
    applyPassiveIncome,
    pickPvpOpponent,
    listPvpOpponents,
    previewPvpOpponent,
    ensurePvpSeasonUser,
    pveDifficulty,
    avgBattleTeamLevel,
    buildPveEnemies,
    enemyPreviewFromTeam,
    battleBackgroundTheme,
    chestDropForFloor,
    chestTypeForFloor,
    chestDropChance,
    CHEST_TYPES,
    requireServerBattleTeam,
    simulateBattle,
    applyBattleDmg,
    questProgress,
    addLordXpServer,
    LORD_XP_PER_BATTLE,
    updateMapProgressOnWin,
    recordTokenEvent,
    scaleRewardsByAccountTalents,
    ensureAccountExpertise,
    rollBloodRubyDrop,
    addBloodRubies,
    resolvePveRubyContext,
    backpackAddItem,
    grantBossChestDrop,
    resolveBossTier,
    appendBattleLog,
    findUser,
    resolveBattleTeamUids,
    getArenaEnergy,
    msUntilNextArenaEnergy,
    applyPvpSeasonOutcome,
    buildEnemyHeroTeam,
    ensureUserMaterials,
    capRewardCrystals,
    buildPlayerBattleTeam,
    buildBattleTeamSnapshot,
    heroPower,
    buildCombatReport,
    awardAllianceActivity,
    spawnAllianceChest,
    currentSeasonCombatModifier,
    consumeCraftBuffBattle,
    addMaterial,
    rollBeastLeatherFromBoss,
  } = deps;
  const WAVES_MAX = 10;
  const WAVES_SCALE_PER_WAVE = 0.15;
  const TOWER_BOSS_EVERY = 10;
  // The Tower unlocks at Lord level 2. Checked against the server-side profile
  // (never a client-sent level), so a spoofed body cannot open it early.
  const TOWER_MIN_LORD_LEVEL = 2;
  const towerLocked = (user) => (user.lordLevel || 1) < TOWER_MIN_LORD_LEVEL;
  const towerLockPayload = {
    error: 'Башня откроется на 2 уровне Лорда',
    code: 'TOWER_LOCKED_LORD_LEVEL',
    minLordLevel: TOWER_MIN_LORD_LEVEL,
  };

  // PvP-арена открывается на 6 уровне ПЕРСОНАЖА (Лорда) — проверка по серверному
  // профилю, клиентскому уровню не доверяем. Фронт прячет вкладку, но роуты —
  // авторитетный барьер (превью/список соперников/атака).
  const PVP_MIN_LORD_LEVEL = 6;
  const pvpLocked = (user) => (user.lordLevel || 1) < PVP_MIN_LORD_LEVEL;
  const pvpLockPayload = {
    error: 'Арена откроется на 6 уровне Лорда',
    code: 'PVP_LOCKED_LORD_LEVEL',
    minLordLevel: PVP_MIN_LORD_LEVEL,
  };

  // Оборачивает async-хендлер боя: любая необработанная ошибка (KV/хранилище)
  // превращается в 503, а не в 500/падение процесса.
  const guardAsync = (handler) => async (req, res, next) => {
    try {
      await handler(req, res, next);
    } catch (e) {
      console.error('⚠️  battle route error:', e?.message || e);
      if (!res.headersSent) {
        res.status(503).json({ error: 'Хранилище временно недоступно. Повторите попытку.', code: 'STORAGE_UNAVAILABLE' });
      }
    }
  };

  function finalizeBattleConsumables(user, { won = false, isBoss = false, bossTier = 'normal' } = {}) {
    // 1.9.81: заряд баффа сгорает за ЛЮБОЙ бой, а не только за победу. Раньше
    // проигранный бой был бесплатным: бафф «на 5 боёв» держался сколько угодно,
    // пока игрок проигрывал, и подписи «осталось N боёв» врали.
    if (consumeCraftBuffBattle) consumeCraftBuffBattle(user);
    if (!won || !isBoss || !addMaterial || !rollBeastLeatherFromBoss) return null;
    ensureUserMaterials(user);
    const qty = rollBeastLeatherFromBoss(bossTier);
    if (qty <= 0) return null;
    addMaterial(user, 'beast_leather', qty);
    return { materialId: 'beast_leather', count: qty, name: 'Кожа зверя' };
  }


  // 1.6.0: сохранение ЗАЩИТНИКА после PvP-боя — best-effort, отдельно от
  // атакующего. Раньше оба сохранялись одним saveGameData: CAS-конфликт чужого
  // профиля реджектил весь сейв, persistMiddleware отвечал 503 — хотя бой уже
  // сыгран, а энергия/награда атакующего персистированы (дедуп не сработает).
  // Идём в storage напрямую, минуя enqueueSave: реджект сохранения чужого
  // профиля не должен доходить до ответа атакующему. При конфликте —
  // fresh-reload защитника и повтор outcome поверх актуальной версии (1 раз).
  async function savePvpDefenderBestEffort(oppId, outcomeArgs) {
    const opp = users[oppId];
    if (!opp) return;
    try {
      await storage.saveUser(oppId, opp);
      return;
    } catch (e) {
      if (e?.code !== 'STORAGE_CONFLICT') {
        console.error('⚠️  pvp: сохранение защитника не удалось:', e?.message || e);
        return;
      }
    }
    try {
      const fresh = await findUser(oppId, { fresh: true });
      if (!fresh) return;
      applyPvpSeasonOutcome(fresh, outcomeArgs);
      await storage.saveUser(oppId, fresh);
    } catch (e2) {
      console.error('⚠️  pvp: повторное сохранение защитника не удалось:', e2?.message || e2);
    }
  }

  app.get('/api/tower/status/:userId', (req, res) => {
    const user = users[req.params.userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    res.json({
      towerFloor: user.towerFloor || 0,
      bossEvery: TOWER_BOSS_EVERY,
      // The client gates the UI on these — it never guesses the rule itself.
      unlocked: !towerLocked(user),
      minLordLevel: TOWER_MIN_LORD_LEVEL,
      lordLevel: user.lordLevel || 1,
    });
  });

  // Докупка боёв (1.4.9): +10 попыток за 200 кристаллов, в любом режиме.
  // Запас может уйти выше капа; PvP-остаток сгорает в полночь (дневной пул).
  // 1.5.2: обёрнут в withIdempotentResult — раньше повтор requestId давал
  // chargeResources idempotentReplay (без списания), но pool.grant всё равно
  // выполнялся: бесконечные бесплатные бои.
  app.post('/api/battle/buy-energy', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
        const { mode } = req.body;
        if (!user) return { status: 404, body: { error: 'not found' } };
        const pool = ENERGY_POOLS[mode];
        if (!pool) return { status: 400, body: { error: 'Неизвестный режим', code: 'ENERGY_MODE_INVALID' } };

        const charge = ac.chargeResources(user, { crystals: BUY_BATTLES_COST }, {
          actionType: 'buy_battles',
          requestId: req.securityContext?.requestId,
          meta: { mode },
        });
        if (!charge.ok) return { status: 400, body: { error: charge.error, code: 'NOT_ENOUGH_CRYSTALS' } };
        // Повтор requestId: списание задедуплено — выдачу боёв НЕ повторяем.
        if (charge.idempotentReplay) {
          return { status: 200, body: { mode, granted: 0, cost: BUY_BATTLES_COST, energy: pool.publicState(user), user: publicState(user) } };
        }

        pool.grant(user, BUY_BATTLES_COUNT);
        const result = { status: 200, body: { mode, granted: BUY_BATTLES_COUNT, cost: BUY_BATTLES_COST, energy: pool.publicState(user), user: publicState(user) } };
        markResult(result);
        await saveDataToDisk(user.id);
        return result;
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  app.get('/api/battle/combat-report/:userId', guardAsync(async (req, res) => {
    // fresh:true — как в /api/init: этот роут только читает (нет saveDataToDisk),
    // поэтому лишний KV-read безопасен (не тянет CAS/запись), но зато не даёт
    // отдать мощь из памяти инстанса, отставшей от последней ковки/перековки/
    // экипировки, сохранённой другим инстансом (see: комментарий у /api/init
    // про expected vX, got vY).
    const user = await findUser(req.params.userId, { fresh: true });
    if (!user) return res.status(404).json({ error: 'not found' });
    // Единое число мощи в превью/профиле/на главной: снапшот всегда без
    // PvP-бонуса арены (isPvp:false), как heroPower. Параметр ?mode=pvp
    // больше не раздваивает шкалу: в самом PvP-бою buildPlayerBattleTeam идёт
    // с isPvp:true (арена +4% атаки/ур., VIP глушится) — это боевая ситуация,
    // и её powerA честно показывается в результате боя, а не в «паспорте» отряда.
    const snapshot = buildBattleTeamSnapshot(user, { isPvp: false });
    if (!snapshot.ok) return res.status(snapshot.status || 400).json({ error: snapshot.error, code: snapshot.code });
    // accountPower — ПОЛНАЯ мощь игрока (весь ростер + все бонусы), показывается в
    // шапке панели; разбивка ниже остаётся по боевому отряду.
    res.json({ ...snapshot, accountPower: heroPower(user) });
  }));

  /**
   * Паспорт боевых характеристик отряда — вкладка «Характеристики» в профиле
   * (1.9.16, запрос владельца). Числа берутся из ТОГО ЖЕ боевого отряда, что
   * идёт в бой (buildPlayerBattleTeam), поэтому в профиле не может оказаться
   * цифра, которой нет в сражении. Ресурсы, VIP и прочую экономику здесь
   * намеренно не отдаём — вкладка только про боевые характеристики.
   */
  app.get('/api/hero/combat-summary/:userId', guardAsync(async (req, res) => {
    // fresh:true — тот же риск и то же лекарство, что и у combat-report выше:
    // роут read-only, лишний KV-read безопасен, а req.gameUser здесь мог прийти
    // из preloadUserMiddleware с fresh:false (GET), то есть из памяти инстанса,
    // отставшей от мутации, сохранённой на другом инстансе.
    const user = await findUser(req.params.userId, { fresh: true });
    if (!user) return res.status(404).json({ error: 'not found' });
    const built = buildPlayerBattleTeam(user, { isPvp: false });
    if (!built.ok) return res.status(built.status || 400).json({ error: built.error, code: built.code });

    const team = built.team;
    const sum = (fn) => team.reduce((s, h) => s + (Number(fn(h)) || 0), 0);
    const avg = (fn) => (team.length ? sum(fn) / team.length : 0);
    const pct = (v) => Math.round(v * 1000) / 10;

    /**
     * Боевая атака — та же формула, что в карточке героя (mapHeroForPublic) и в
     * движке: у мага и лекаря ведёт интеллект, у остальных сила.
     *
     * 2.0.20 (жалоба владельца «показываются неправильные значения»): здесь
     * стояла ПРОСТАЯ СУММА силы. Отряд с 10.6К «атаки» по этой панели бил в
     * бою заметно сильнее, и сверить одно с другим было нельзя — два экрана
     * называли «атакой» разные величины.
     */
    const battleAtk = (h) => {
      const s = h.stats || {};
      const role = String(h.role || '').toLowerCase();
      const mage = role === 'mage' || role === 'support' || (s.int || 0) > (s.str || 0) * 1.05;
      return mage
        ? (s.int || 0) * 1.8 + (s.str || 0) * 1.1
        : (s.str || 0) * 1.8 + (s.int || 0) * 1.1;
    };

    res.json({
      teamSize: team.length,
      // Суммарные — то, чем отряд бьёт и держит.
      attack: Math.round(sum(battleAtk)),
      intellect: Math.round(sum((h) => h.stats?.int)),
      maxHp: Math.round(sum((h) => h.maxHp)),
      // Средние по отряду — проценты складывать бессмысленно.
      defensePct: pct(avg((h) => defenseOf(h))),
      critChancePct: pct(avg((h) => critChanceOf(h))),
      critDamagePct: pct(avg((h) => critMultOf(h) - 1)),
      attackSpeedPct: pct(avg((h) => h.equipSpecials?.attackSpeed || 0)),
      speed: Math.round(avg((h) => h.stats?.agi)),
      accuracy: Math.round(avg((h) => h.stats?.acc)),
      power: Math.round(team.reduce((s, h) => s + estimateBattlerPower(h), 0)),
      heroes: team.map((h) => ({
        uid: h.uid,
        name: h.name,
        nameKey: h.nameKey || null,
        // templateId — клиент показывает имя героя на языке игрока (heroName.<id>).
        templateId: h.templateId || null,
        level: h.level,
        role: h.role || null,
        rarity: h.rarity || null,
        attack: Math.round(battleAtk(h)),
        intellect: Math.round(h.stats?.int || 0),
        maxHp: Math.round(h.maxHp || 0),
        defensePct: pct(defenseOf(h)),
        critChancePct: pct(critChanceOf(h)),
        critDamagePct: pct(critMultOf(h) - 1),
        attackSpeedPct: pct(h.equipSpecials?.attackSpeed || 0),
        speed: Math.round(h.stats?.agi || 0),
        accuracy: Math.round(h.stats?.acc || 0),
        power: Math.round(estimateBattlerPower(h)),
      })),
    });
  }));

  app.post('/api/battle/combat-report/simulate', (req, res) => {
    const { userId, seed, isPvp } = req.body || {};
    const user = req.gameUser || users[userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    const built = buildPlayerBattleTeam(user, { isPvp: !!isPvp });
    if (!built.ok) return res.status(built.status || 400).json({ error: built.error, code: built.code });
    const enemyTeam = built.team.map((h, i) => ({
      name: `Манекен ${i + 1}`,
      stats: {
        str: Math.round(h.stats.str * 0.85),
        int: Math.round(h.stats.int * 0.85),
        sta: h.stats.sta,
        agi: Math.round(h.stats.agi * 0.85),
        acc: Math.round(h.stats.acc * 0.85),
      },
      maxHp: Math.round(h.maxHp * 0.9),
      role: 'dummy',
      element: h.element,
    }));
    // battleSimOpts ждёт объект сессии ({ seed }), а не строку — иначе seed молча терялся.
    // pvp: !!isPvp — отчёт для PvP должен учитывать ролевой буст стат-защиты (2.0.27).
    const simOpts = battleSimOpts({ seed: seed || `combat-report-${userId}` }, { pvp: !!isPvp });
    // Отчёт для арены — тем же путём, что сама арена (подбор темпа, делитель
    // урона, разгон): иначе числа отчёта расходились с боем (ревью 13.09).
    const result = isPvp
      ? simulatePvpBattle(built.team, enemyTeam, null, simOpts)
      : simulateBattle(built.team, enemyTeam, null, simOpts);
    res.json({
      snapshot: buildBattleTeamSnapshot(user, { isPvp: !!isPvp }),
      combatReport: buildCombatReport(result),
      result: { winner: result.winner, powerA: result.powerA, powerB: result.powerB, teamAResult: result.teamAResult, teamBResult: result.teamBResult },
    });
  });

  app.get('/api/battle/pvp-preview/:userId', guardAsync(async (req, res) => {
    const user = users[req.params.userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    const lock = ac.assertActionAllowed(user, 'pvp');
    if (!lock.ok) return res.status(403).json(lock);
    if (pvpLocked(user)) return res.status(403).json(pvpLockPayload);
    ensurePvpSeasonUser(user);
    // Игрок может выбрать соперника из списка (?opponentId=). Сервер всё равно
    // перепроверяет бракет — клиенту тут доверять нельзя.
    const wanted = req.query?.opponentId ? String(req.query.opponentId) : null;
    // Кулдаун «1 мин на одну цель» проверяем ДО создания сессии — иначе игрок
    // тратил бы попытку/сессию и упирался в блок только на этапе боя.
    if (wanted) {
      const cdLeft = ac.sameOpponentCooldownLeft(user, wanted);
      if (cdLeft > 0) {
        return res.status(400).json({ error: `Этого соперника можно атаковать снова через ${Math.ceil(cdLeft / 1000)} сек`, code: 'PVP_OPPONENT_COOLDOWN', waitSec: Math.ceil(cdLeft / 1000) });
      }
      // 1.6.0: список соперников строится по KV, а previewPvpOpponent читает
      // in-memory users — на serverless выбранной цели в памяти могло не быть,
      // и превью всегда падало с PVP_OPPONENT_NOT_ALLOWED. Догружаем профиль.
      await findUser(wanted);
    }
    const preview = (wanted && previewPvpOpponent(req.params.userId, wanted))
      || (wanted ? null : pickPvpOpponent(req.params.userId));
    if (!preview) {
      return res.status(400).json({ error: 'Этого соперника атаковать нельзя', code: 'PVP_OPPONENT_NOT_ALLOWED' });
    }
    preview.userRating = user.arenaRating ?? 1000;
    const session = await ac.createPvpSession(user, preview);
    // Не убираем этот сейв: ensurePvpSeasonUser() выше при смене сезона реально
    // сбрасывает рейтинг/победы/поражения (pvp-season.js) — это надо иногда
    // персистить, не только сессию. saveUserCas теперь сам пропускает запись,
    // когда хеш профиля не изменился (обычный случай — сезон не менялся), так
    // что цена этого вызова уже почти нулевая без риска потерять редкий ролловер.
    saveDataToDisk();
    res.json({ ...preview, pvpSessionId: session.pvpSessionId, pvpExpiresAt: session.expiresAt });
  }));

  // Список соперников по рейтингу — для ручного выбора цели на арене.
  app.get('/api/battle/pvp-opponents/:userId', guardAsync(async (req, res) => {
    const user = users[req.params.userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    const lock = ac.assertActionAllowed(user, 'pvp');
    if (!lock.ok) return res.status(403).json(lock);
    if (pvpLocked(user)) return res.status(403).json(pvpLockPayload);
    // Список = 10 соперников выше по рейтингу + 10 ниже (limit делится пополам).
    const limit = Math.min(40, Math.max(2, Number(req.query?.limit) || 20));
    res.json(await listPvpOpponents(req.params.userId, { limit }));
  }));

  // guardAsync: async-хендлер без обёртки при KV-сбое в createPveBattleSession
  // вешал запрос навсегда (Express 4 не ловит async-ошибки) — у игрока «атака
  // не грузилась». Теперь сбой хранилища = честный 503, фронт покажет ретрай.
  app.post('/api/battle/pve-preview', guardAsync(async (req, res) => {
    const { userId, worldIdx, stageIdx, floor, waveNum, mode } = req.body;
    const user = req.gameUser || users[userId];
    if (!user) return res.status(404).json({ error: 'not found' });

    const lock = ac.assertActionAllowed(user, 'battles');
    if (!lock.ok) return res.status(403).json(lock);

    const hasWorld = worldIdx != null;
    const hasStage = stageIdx != null;
    if (hasWorld !== hasStage) {
      return res.status(400).json({ error: 'worldIdx and stageIdx must be provided together', code: 'MAP_CONTEXT_INCOMPLETE' });
    }

    let ctx;
    if (hasWorld) {
      const selection = validateMapSelection(user, worldIdx, stageIdx);
      if (!selection.ok) return res.status(400).json(selection);
      ctx = selection.value;
    } else if (mode === 'tower') {
      if (towerLocked(user)) return res.status(403).json(towerLockPayload);
      const parsedFloor = strictInteger(floor);
      const towerFloor = user.towerFloor || 0;
      if (parsedFloor == null || parsedFloor !== towerFloor + 1) {
        return res.status(400).json({ error: 'invalid or locked tower floor', code: 'TOWER_FLOOR_INVALID' });
      }
      ctx = {
        type: 'tower',
        floor: parsedFloor,
        waveNum,
        isBoss: parsedFloor % 10 === 0,
        difficulty: pveDifficulty(user, { floor: parsedFloor }),
      };
    } else {
      const resolvedFloor = floor ?? ((user.pveTier || 0) + 1);
      const parsedFloor = strictInteger(resolvedFloor);
      // Рефарм (1.7.0): разрешён любой этаж до текущего тира+1 включительно —
      // застрявший игрок может бить уже пройденные этажи (награды с затуханием).
      if (parsedFloor == null || parsedFloor < 1 || parsedFloor > (user.pveTier || 0) + 1) {
        return res.status(400).json({ error: 'invalid or locked floor', code: 'PVE_FLOOR_INVALID' });
      }
      ctx = {
        type: 'pve',
        floor: parsedFloor,
        waveNum,
        isBoss: parsedFloor % 10 === 0,
        difficulty: pveDifficulty(user, { floor: parsedFloor }),
      };
    }
    const difficulty = ctx.difficulty;
    const avgLevel = avgBattleTeamLevel(user);
    const enemies = buildPveEnemies(user, { ...ctx, difficulty }, avgLevel);
    const isNewFloorPreview = ctx.type === 'pve' && ctx.floor === (user.pveTier || 0) + 1;
    // Превью показывает ПОТЕНЦИАЛЬНЫЙ сундук + шанс дропа (не гарантию каждый раз).
    // Этаж передаём обязательно: сундуки падают только на рубежах (каждый 10-й),
    // и без него превью обещало бы сундук там, где его не будет.
    const chestPreviewChance = ctx.type === 'pve' ? chestDropChance(ctx.isBoss, isNewFloorPreview, ctx.floor) : 0;
    const chestPreviewId = chestPreviewChance > 0 ? chestTypeForFloor(ctx.floor, ctx.isBoss) : null;

    const session = await ac.createPveBattleSession(user, {
      type: ctx.type,
      floor: ctx.floor,
      worldIdx: ctx.worldIdx,
      stageIdx: ctx.stageIdx,
      waveNum,
      isBoss: ctx.isBoss,
      difficulty,
    });
    res.json({
      battleId: session.battleId,
      battleExpiresAt: session.expiresAt,
      difficulty,
      floor: ctx.floor ?? null,
      pveTier: user.pveTier || 0,
      maxUnlocked: (user.pveTier || 0) + 1,
      isBoss: ctx.isBoss,
      enemies: enemyPreviewFromTeam(enemies),
      backgroundTheme: battleBackgroundTheme({ ...ctx, difficulty }),
      floorReward: chestPreviewId ? { id: chestPreviewId, name: CHEST_TYPES[chestPreviewId].name, chance: chestPreviewChance } : null,
      // 1.9.71: призы этапа карты считает СЕРВЕР теми же функциями, что
      // начисляют награду. Карточка этапа рисовала свою формулу и после
      // правки наград 1.9.70 обещала алмазы на этапах, где их давно нет.
      stageRewards: hasWorld ? {
        crystals: mapStageCrystals(ctx.stageIdx),
        reforgeRunes: mapReforgeRunes(ctx.worldIdx, ctx.stageIdx),
        reforgeRuneMaterial: REFORGE_MATERIAL,
      } : null,
      crystalDayLeft: require('../economy-limits').crystalDayRemaining(user), // 0 → дневной лимит алмазов исчерпан (подсказка в UI)
    });
  }));

  app.post('/api/battle/pve', guardAsync(async (req, res) => {
    const { userId, focusTargetName, battleId } = req.body;
    const user = req.gameUser || users[userId];
    if (!user) return res.status(404).json({ error: 'not found' });

    const lock = ac.assertActionAllowed(user, 'battles');
    if (!lock.ok) return res.status(403).json(lock);
    if (!battleId) return res.status(400).json({ error: 'battleId required — обновите превью этажа', code: 'BATTLE_ID_REQUIRED' });

    const teamCheck = requireServerBattleTeam(user);
    if (!teamCheck.ok) return res.status(teamCheck.status).json({ error: teamCheck.error, code: teamCheck.code });

    // Энергию подземелья проверяем ДО consume сессии (тип берём из превью,
    // не из тела): при пустом пуле сессия не должна сгорать впустую.
    const peeked = await getPveBattleSession(user, battleId);
    if (peeked && peeked.type !== 'map' && peeked.type !== 'tower' && dungeonEnergy.get(user) <= 0) {
      return res.status(400).json({ error: 'Закончились бои подземелья', code: 'DUNGEON_ENERGY_EMPTY', msUntilNext: dungeonEnergy.msUntilNext(user) });
    }

    const sessionResult = await ac.consumePveBattleSession(user, battleId);
    // Хранилище сессий деградировало → fail-closed 503: бой не стартует,
    // сессия не сгорает, клиент повторит (двойная выдача наград недопустима).
    if (!sessionResult.ok) {
      return res.status(sessionResult.code === 'BATTLE_SESSION_STORE_UNAVAILABLE' ? 503 : 400).json(sessionResult);
    }

    armBattleSessionRelease(ac, user, battleId);

    // Чужие типы сессий (башня, волны) этот роут не обслуживает — иначе бой
    // башни через /api/battle/pve обходил бы пул towerEnergy.
    if (sessionResult.session.type !== 'pve' && sessionResult.session.type !== 'map') {
      return res.status(400).json({ error: 'Неверный тип сессии боя', code: 'BATTLE_TYPE_MISMATCH' });
    }

    const contextResult = resolveBattleContextFromSession(sessionResult.session, req.body);
    if (!contextResult.ok) return res.status(400).json(contextResult);
    const ctx = contextResult.value;

    // Подземелье тратит свой пул попыток (12, реген 6/час). Карта и башня —
    // нет: у карты свой дневной лимит, у башни свой пул.
    const isDungeon = ctx.type !== 'map' && ctx.type !== 'tower';

    if (ctx.type === 'map') {
      const selection = validateMapSelection(user, ctx.worldIdx, ctx.stageIdx);
      if (!selection.ok) return res.status(400).json(selection);
    } else if (ctx.type !== 'tower' && (ctx.floor < 1 || ctx.floor > (user.pveTier || 0) + 1)) {
      // Закрыт только этаж ВЫШЕ текущего тира+1; пройденные — рефарм (1.7.0).
      return res.status(400).json({ error: 'Этот этаж подземелья ещё закрыт', code: 'PVE_FLOOR_INVALID' });
    }

    if (isDungeon && dungeonEnergy.get(user) <= 0) {
      return res.status(400).json({ error: 'Закончились бои подземелья', code: 'DUNGEON_ENERGY_EMPTY', msUntilNext: dungeonEnergy.msUntilNext(user) });
    }

    applyPassiveIncome(user);
    ac.runAntiAbuseChecks(user, 'battle', req, { route: 'pve', battleId });
    if (isDungeon) dungeonEnergy.spend(user);

    const built = buildPlayerBattleTeam(user, { isPvp: false });
    if (!built.ok) return res.status(built.status || 400).json({ error: built.error, code: built.code });
    const { team, heroUids } = built;

    const isMap = ctx.type === 'map';
    const currentTier = user.pveTier || 0;
    const resolvedFloor = isMap ? null : ctx.floor;
    const worldIdx = ctx.worldIdx;
    const stageIdx = ctx.stageIdx;
    const difficulty = ctx.difficulty;
    const avg = team.reduce((s, h) => s + h.level, 0) / team.length;
    const enemies = buildPveEnemies(user, { ...ctx, difficulty }, avg);

    const result = simulateBattle(team, enemies, focusTargetName || null, battleSimOpts(sessionResult.session));
    applyBattleDmg(user, heroUids, 0.5, { won: result.winner === 'A' });
    questProgress(user, 'battles');
    let isNewFloor = false;
    const requestId = req.securityContext?.requestId;
    if (result.winner === 'A') {
      user.wins = (user.wins || 0) + 1;
      user.heroDust = (user.heroDust || 0) + 3; // 1.4.5: пыль за победу ×1.5 (было +2)
      addLordXpServer(user, LORD_XP_PER_BATTLE);
      awardAllianceActivity?.(user, 'pve_win');
      bumpModeWin(user, isMap ? 'map' : 'dungeon');
      if (isMap && worldIdx != null && stageIdx != null) {
        updateMapProgressOnWin(user, worldIdx, stageIdx);
        markMapStageCompletedToday(user, worldIdx, stageIdx);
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
    } else user.losses = (user.losses || 0) + 1;

    // Поражение не даёт наград (1.3.3) — награда строится и начисляется только при победе.
    // Золото/дерево/железо ×ECON_SCALE (в масштабе новой экономики).
    let reward = {};
    let chestDrop = null;
    let bossChestDrop = null;
    let materialDrop = null;
    let bloodRubiesDrop = 0;
    let bossTier = null;
    if (result.winner === 'A') {
      reward = isMap
        // 1.5.7: сложность карты поднята → награда ×1.5. Ресурсы — 2 случайных
        // из 4 (gold/wood/stone/iron) + алмазы всегда.
        ? (() => {
          const s = 1.5 * ECON_SCALE * ACTIVE_REWARD_MULTIPLIER * RESOURCE_REWARD_BOOST;
          const amounts = {
            gold: Math.round((80 + worldIdx * 80 + stageIdx * 40) * s),
            wood: Math.round((28 + worldIdx * 12 + stageIdx * 6) * s),
            stone: Math.round((24 + worldIdx * 12 + stageIdx * 6) * s),
            iron: Math.round((16 + worldIdx * 8 + stageIdx * 4) * s),
          };
          const [r1, r2] = pickTwoMapResources(battleId || `${worldIdx}-${stageIdx}-${requestId || ''}`);
          return {
            [r1]: amounts[r1],
            [r2]: amounts[r2],
            // 1.9.70 (решение владельца): на карте алмазы даёт ТОЛЬКО босс мира —
            // десятый этап. Обычные этапы 1–9 алмазов не приносят вовсе, зато
            // босс даёт 150 вместо прежних 45. Смысл: алмазы становятся наградой
            // за веху, а не капают за каждый бой.
            // 1.9.71: число переехало в battle-context — тем же значением
            // отвечает превью этапа, иначе карточка снова начнёт врать.
            crystals: mapStageCrystals(stageIdx),
          };
        })()
        : (() => {
          // 1.7.0: лестница по этажу вместо линейной формулы (70+F·15+avg·4)×30 —
          // игроки жаловались на маленькие награды глубоких этажей.
          //
          // 1.9.38 (решение владельца): подземелье даёт ТРИ РЕСУРСА СТРОЙКИ и не
          // даёт золота. Золото зарабатывается в башне — так у каждого режима
          // свой смысл: подземелье кормит город, башня кормит героев.
          const base = dungeonGoldForFloor(resolvedFloor);
          const share = Math.round(base * 0.7 * RESOURCE_REWARD_BOOST);
          const bossBonus = ctx.isBoss ? 1.25 : 1;
          const repeatFactor = isNewFloor ? 1 : 0.5;
          return {
            // 1.9.70: повторное прохождение уже пройденного этажа даёт вдвое
            // меньше мягких ресурсов и НИ ОДНОГО алмаза (было 2). Первое
            // прохождение не меняется — фарм пройденного перестаёт быть
            // равноценным продвижению вперёд.
            wood: Math.round(share * bossBonus * repeatFactor),
            stone: Math.round(share * bossBonus * repeatFactor),
            iron: Math.round(share * bossBonus * repeatFactor),
            crystals: isNewFloor ? (ctx.isBoss ? 15 : 5) : 0,
          };
        })();
      ensureAccountExpertise(user);
      // Затухание за гринд: после лимита боёв в день мягкие ресурсы урезаются
      // (кристаллы, пыль и сундуки не трогаем) — см. farm-limits.js.
      const farmFactorApplied = consumeFarmBattle(user);
      const scaledReward = applyFarmFactor(scaleRewardsByAccountTalents(reward, user.expertise), farmFactorApplied);
      ac.applyResourceChange(user, scaledReward, {
        actionType: 'battle_pve_win',
        requestId,
        meta: { battleId, floor: resolvedFloor, isMap },
      });
      reward = scaledReward;

      const rubyCtx = isMap
        ? (ctx.isBoss || stageIdx === 9 ? 'map_boss' : 'map_stage')
        : resolvePveRubyContext(ctx, difficulty);
      bloodRubiesDrop = rollBloodRubyDrop(rubyCtx, user.expertise);
      if (bloodRubiesDrop > 0) addBloodRubies(user, bloodRubiesDrop, rubyCtx);

      ac.recordClaim(user, 'battle', battleId, { requestId, won: true });

      if (!isMap) {
        const chestId = chestDropForFloor(resolvedFloor, ctx.isBoss, isNewFloor);
        if (chestId) {
          const add = backpackAddItem(user, 'chest', chestId, 1);
          if (add.ok) chestDrop = { id: chestId, name: CHEST_TYPES[chestId].name };
        }
      }

      if (ctx.isBoss) {
        bossTier = resolveBossTier({ ...ctx, worldIdx, stageIdx });
        bossChestDrop = grantBossChestDrop(user, bossTier);
      }
    } else {
      ac.recordClaim(user, 'battle', battleId, { requestId, won: false });
    }

    materialDrop = finalizeBattleConsumables(user, {
      won: result.winner === 'A',
      isBoss: ctx.isBoss,
      bossTier: bossTier || 'normal',
    });

    // 1.9.38 (решение владельца): закалочные ядра для ковки падают с КАРТЫ.
    // С босса карты — всегда, с обычных этажей 1–9 — с шансом, растущим по
    // номеру этажа. Это единственный источник материала, поэтому лестница ковки
    // остаётся длинной и завязана на живую игру, а не на кошелёк.
    let temperCoreDrop = 0;
    if (isMap && result.winner === 'A') {
      const bossStage = stageIdx === 9;
      const chance = bossStage ? 1 : MAP_TEMPER_CORE_BASE_CHANCE + stageIdx * MAP_TEMPER_CORE_STEP;
      if (bossStage || Math.random() < chance) {
        temperCoreDrop = bossStage ? 1 + worldIdx : 1;
        ensureUserMaterials(user);
        user.materials[TEMPER_MATERIAL] = (user.materials[TEMPER_MATERIAL] || 0) + temperCoreDrop;
      }
    }

    // 1.9.71 (решение владельца): руны перековки падают со ВТОРОЙ карты.
    // Без шанса — фиксированно за победу: этап карты и так ограничен одной
    // попыткой в сутки, поэтому приток считается заранее (см. gear-reforge.js),
    // а не превращается в лотерею поверх лотереи.
    let reforgeRuneDrop = 0;
    if (isMap && result.winner === 'A') {
      reforgeRuneDrop = mapReforgeRunes(worldIdx, stageIdx);
      if (reforgeRuneDrop > 0) {
        ensureUserMaterials(user);
        user.materials[REFORGE_MATERIAL] = (user.materials[REFORGE_MATERIAL] || 0) + reforgeRuneDrop;
      }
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
      battleId,
      backgroundTheme: battleBackgroundTheme({ ...ctx, difficulty }),
      difficulty,
      floor: resolvedFloor,
      isBoss: ctx.isBoss,
      enemies: enemyPreviewFromTeam(enemies),
    };

    saveDataToDisk();
    res.json({
      result,
      reward,
      bloodRubiesDrop,
      battleMeta,
      isNewFloor,
      chestDrop,
      bossChestDrop,
      materialDrop,
      temperCoreDrop,
      reforgeRuneDrop,
      battleId,
      battleLogHash: hashBattleLog(result),
      combatReport: buildCombatReport(result),
      teamSnapshot: buildBattleTeamSnapshot(user, { isPvp: false }),
      user: publicState(user),
    });
  }));

  app.post('/api/battle/pvp', guardAsync(async (req, res) => {
    // focusTargetName из тела запроса на арене не принимаем (аудит боя 13.09):
    // ручной фокус есть только у стороны A и сильнее строя и метки — поддельный
    // запрос обходил танка защитника и давал +8…11 п.п. побед. Клиент его не шлёт.
    const { userId, pvpSessionId } = req.body;
    const user = req.gameUser || users[userId];
    if (!user) return res.status(404).json({ error: 'not found' });

    const lock = ac.assertActionAllowed(user, 'pvp');
    if (!lock.ok) return res.status(403).json(lock);
    if (pvpLocked(user)) return res.status(403).json(pvpLockPayload);
    if (!pvpSessionId) {
      return res.status(400).json({ error: 'pvpSessionId required — обновите превью арены', code: 'PVP_SESSION_REQUIRED' });
    }

    const teamCheck = requireServerBattleTeam(user);
    if (!teamCheck.ok) return res.status(teamCheck.status).json({ error: teamCheck.error, code: teamCheck.code });

    // Энергию арены проверяем ДО consume сессии (как в PvE и башне): при
    // пустом дневном пуле сессия не должна сгорать впустую.
    if (pvpEnergy.get(user) <= 0) {
      return res.status(400).json({ error: 'Закончились бои арены', code: 'PVP_ENERGY_EMPTY', msUntilNext: pvpEnergy.msUntilNext(user) });
    }

    const sessionResult = await ac.consumePvpSession(user, pvpSessionId);
    // Как в PvE: деградация хранилища сессий → fail-closed 503, сессия жива.
    if (!sessionResult.ok) {
      return res.status(sessionResult.code === 'BATTLE_SESSION_STORE_UNAVAILABLE' ? 503 : 400).json(sessionResult);
    }

    applyPassiveIncome(user);

    const opponentId = sessionResult.session.opponentId;
    const pvpCheck = ac.canStartPvp(user, opponentId);
    if (!pvpCheck.ok) return res.status(400).json(pvpCheck);

    pvpEnergy.spend(user);
    ac.runAntiAbuseChecks(user, 'battle', req, { route: 'pvp', pvpSessionId, opponentId });

    // isPvp:true — боевая ситуация: здание арены даёт +4% атаки/ур., VIP-бонус
    // глушится. Поэтому powerA PvP-боя может быть выше «паспортной» мощи отряда
    // (heroPower/превью считаются с isPvp:false) ровно на бонус арены — это
    // осознанная разница «поле боя vs паспорт», а не рассинхрон формул.
    const built = buildPlayerBattleTeam(user, { isPvp: true });
    if (!built.ok) return res.status(built.status || 400).json({ error: built.error, code: built.code });
    const { team, heroUids } = built;

    let enemyTeam;
    const opponentName = sessionResult.session.opponentName;
    // Соперника грузим СВЕЖИМ из KV (fresh): устаревшая in-memory-копия имела
    // старый _storageVersion, из-за чего сохранение рейтинга защитника падало с
    // STORAGE_CONFLICT («Save conflict») и вся атака срывалась.
    const oppUser = opponentId ? await findUser(opponentId, { fresh: true }) : null;
    if (oppUser) {
      // 1.9.40: город обороняет ЗАЩИТНЫЙ отряд. Раньше защищался боевой — тот
      // самый, которым игрок сам ходит в атаку: развести состав под урон и под
      // оборону было нельзя, а перестановка отряда под подземелье молча меняла
      // защиту города. Пустой защитный отряд → боевой, как было.
      const defenders = resolveDefenders(oppUser, resolveBattleTeamUids(oppUser));
      const oppBuilt = buildPlayerBattleTeam(oppUser, {
        isPvp: true,
        heroUids: defenders.length ? defenders : null,
      });
      if (oppBuilt.ok) {
        enemyTeam = oppBuilt.team;
      } else {
        // Фолбэк: сохранённые uids отрядов протухли (герои удалены/пересозданы)
        // или не собран ни один отряд. Строим из первых героев, но через ТОТ ЖЕ
        // боевой пайплайн buildPlayerBattleTeam — раньше здесь был ручной
        // обход (heroToBattler + здания + шмот + крафт + синергия), который
        // отставал от основного пути: защитник терял витрину, бонус стихии,
        // ослабление мификов и строй, и один и тот же соперник дрался то
        // со всеми бонусами, то без — в зависимости от ветки.
        const fallbackUids = (oppUser.heroes || []).slice(0, 3).map((h) => h.uid);
        const retry = buildPlayerBattleTeam(oppUser, { isPvp: true, heroUids: fallbackUids });
        enemyTeam = retry.ok ? retry.team : [];
      }
    } else {
      enemyTeam = team.map((h, i) => ({
        // Distinct per-slot names so synthetic/bot enemies don't collide in display.
        name: sessionResult.session.opponentName
          ? `${sessionResult.session.opponentName} ${i + 1}`
          : `Соперник ${i + 1}`,
        stats: { str: h.stats.str * 0.9, int: h.stats.int * 0.9, sta: h.stats.sta, agi: h.stats.agi * 0.9, acc: h.stats.acc * 0.9 },
        maxHp: h.maxHp,
        role: 'melee',
        // Клон героя игрока — и правила героя игрока (крит, защита без стен),
        // иначе манекен бьёт по «монстровым» потолкам (ревью 13.09).
        playerHero: true,
      }));
    }

    const result = simulatePvpBattle(team, enemyTeam, null, battleSimOpts(sessionResult.session, {
      seasonModifier: currentSeasonCombatModifier(),
      // 2.0.27: ролевой буст стат-защиты (всем +20 п.п., танкам +30) — ТОЛЬКО на
      // арене (PvP). PvE (данж/башня/боссы) флаг не ставит, сложность там прежняя.
      pvp: true,
      // 1.9.81: на арене защитный процент был выключен — при коротких боях он
      // работал «оборонительным налогом»: до 80% митигации превращали бой в
      // размен, который не успевал кончиться, и победителя выбирал предел.
      // 2.0.20: возвращён. Причина прежнего решения ушла вместе с живучестью —
      // замер на отрядах в полном снаряжении: без защиты бой длится 13.1
      // раунда, с защитой 19.6 (цель владельца — двадцать), и ни один бой не
      // упирается в предел. Заодно защита снова что-то значит на арене: игрок
      // вкладывался в неё, а на арене она не работала вовсе.
      noDefensePct: false,
      // Темп арены — в simulatePvpBattle: делитель урона (только PvP — общий
      // ломает PvE, см. combat-scale), разгон, стойкость по мощи и подбор
      // запаса HP под коридор 25–30 раундов (2026-09-13, требование владельца).
    }), simulateBattle);
    const pvpBattleId = `pvp_${pvpSessionId}`;
    const won = result.winner === 'A';
    // Ничья (обе стороны пали одновременно, например от тика) — рейтинг не
    // трогаем ни у кого: раньше `!won` отдавал её защитнику как победу.
    const isDraw = result.winner === 'draw';
    // Бой против «тренировочного манекена» (нет реального соперника в бракете):
    // враг — ослабленный клон самого игрока. Такой бой НЕ влияет на рейтинг арены
    // и НЕ засчитывается в PvP-лидерборд (Champions/Aphrodites) — иначе в бете
    // манекен = гарант-победы и накрутка топа (см. аудит). Тренировочная награда
    // остаётся.
    const isBot = !opponentId;
    applyBattleDmg(user, heroUids, 1, { won });
    questProgress(user, 'battles');
    const requestId = req.securityContext?.requestId;
    if (won) {
      user.wins = (user.wins || 0) + 1;
      user.heroDust = (user.heroDust || 0) + 3; // 1.4.5: пыль за победу ×1.5 (было +2)
      addLordXpServer(user, LORD_XP_PER_BATTLE);
      awardAllianceActivity?.(user, 'pvp_win');
      if (!isBot) bumpModeWin(user, 'pvp'); // Champions/Aphrodites — только реальные PvP-победы
      recordTokenEvent(user, 'pvp_win', pvpBattleId);
    } else if (!isDraw) user.losses = (user.losses || 0) + 1;

    // Поражение не даёт наград (1.3.3) — только победа.
    //
    // 2.0.21 (решение владельца): арена больше НЕ ПЛАТИТ АЛМАЗАМИ. Плата за
    // победу — золото, рейтинг и слава; алмазы остаются наградой за развитие,
    // а не за то, что соперник подвернулся слабее. Заодно исчезает соблазн
    // крутить рейтинг ради валюты: дневной потолок алмазов держался ровно на
    // этот случай и теперь не нужен.
    const reward = won ? { gold: Math.round(150 * ECON_SCALE * ACTIVE_REWARD_MULTIPLIER * RESOURCE_REWARD_BOOST) } : {};
    if (won) {
      ac.applyResourceChange(user, reward, {
        actionType: 'battle_pvp_win',
        requestId,
        meta: { pvpSessionId, opponentId, opponentName },
      });
    }

    ac.recordPvpBattle(user, {
      battleId: pvpBattleId,
      opponentId,
      opponentName,
      won,
      reward,
      requestId,
    });

    // Слава за победу в PvP (1.9.32) — рейтинговая величина игрока и вклад в
    // рейтинг альянса. Манекен славы не даёт: иначе рейтинг фармился бы ботами.
    let gloryGained = 0;
    if (won && !isBot) {
      const myRating = user.arenaRating ?? 1000;
      const oppRating = oppUser?.arenaRating ?? myRating;
      gloryGained = glory.addPlayerGlory(user, glory.gloryForPvpWin(myRating, oppRating));
    }

    // 1.6.0: базу ELO берём из СВЕЖИХ профилей на момент боя, а не из сессии
    // превью (TTL 45 мин — за это время рейтинги могли уйти, и дельта
    // считалась от устаревших чисел). Сессия — только фолбэк.
    const userRatingAtStart = user.arenaRating ?? sessionResult.session.userRating ?? 1000;
    const oppRatingAtStart = oppUser?.arenaRating ?? sessionResult.session.opponentRating ?? userRatingAtStart;
    // Манекен и ничья не меняют рейтинг/сезонные очки/seasonPvpWins — no-op outcome.
    const pvpOutcome = (isBot || isDraw) ? {
      ratingBefore: userRatingAtStart,
      ratingAfter: user.arenaRating ?? userRatingAtStart,
      ratingDelta: 0,
      seasonPointsBefore: user.seasonPoints || 0,
      seasonPointsAfter: user.seasonPoints || 0,
      seasonPointsDelta: 0,
      tierBefore: null,
      tierAfter: null,
      tierPromoted: false,
      opponentRating: oppRatingAtStart,
      bot: isBot,
      ...(isDraw ? { draw: true } : {}),
    } : applyPvpSeasonOutcome(user, {
      won,
      opponentId,
      opponentRating: oppRatingAtStart,
      userRating: userRatingAtStart,
    });

    let oppOutcome = null;
    if (oppUser && !isDraw) {
      oppOutcome = applyPvpSeasonOutcome(oppUser, {
        won: !won,
        opponentId: userId,
        opponentRating: userRatingAtStart,
        userRating: oppRatingAtStart,
      });
    }

    // История атак: «я напал на X» у атакующего и «X напал на меня» у защитника.
    recordPvpAttack(user, oppUser, {
      attackerWon: won,
      opponentName,
      attackerRatingDelta: pvpOutcome?.ratingDelta ?? 0,
      defenderRatingDelta: oppOutcome?.ratingDelta ?? 0,
      // Составы обеих сторон — их рисует карточка в истории боёв.
      attackerTeam: team,
      defenderTeam: enemyTeam,
    });

    // Серия побед — считается ПОСЛЕ записи в журнал, иначе текущий бой в неё
    // не попадёт и экран покажет отставшую на один бой цифру.
    if (pvpOutcome) pvpOutcome.winStreak = pvpWinStreak(user);

    const battleMeta = {
      battleId: pvpBattleId,
      backgroundTheme: battleBackgroundTheme({ isPvp: true, difficulty: user.wins || 0 }),
      enemies: enemyPreviewFromTeam(enemyTeam),
      isPvp: true,
    };

    finalizeBattleConsumables(user, { won });

    // Атакующий — обычный persist (ошибка = честный 503 ДО ответа через
    // persistMiddleware). Защитник в KV-режиме — best-effort с fresh-reload
    // retry: бой уже сыгран, и ответ атакующему не должен падать из-за
    // CAS-конфликта чужого профиля (1.6.0, частичный коммит). В файловом
    // режиме per-user записи нет — сохраняем обоих одним сейвом, как раньше.
    if (oppUser && storage.useKv) {
      saveDataToDisk(userId);
      await savePvpDefenderBestEffort(oppUser.id, {
        won: !won,
        opponentId: userId,
        opponentRating: userRatingAtStart,
      });
    } else {
      saveDataToDisk(userId, oppUser?.id || opponentId);
    }
    res.json({
      result,
      reward,
      opponentName,
      battleMeta,
      pvpSessionId,
      pvpOutcome,
      // Сколько славы принесла победа — экран боя показывает это отдельной
      // строкой рядом с рейтингом.
      gloryGained,
      battleLogHash: hashBattleLog(result),
      combatReport: buildCombatReport(result),
      teamSnapshot: buildBattleTeamSnapshot(user, { isPvp: true }),
      // Сверка двух чисел мощи (жалоба владельца: «до боя 25К, после боя 28К»).
      //
      // На арене здание арены даёт прибавку, а VIP-бонус наоборот глушится —
      // поэтому боевая мощь и «паспортная» из замка законно расходятся. Раньше
      // экран просто помечал «с бонусом арены», и игрок всё равно видел два
      // разных числа без объяснения. Отдаём составляющие, чтобы разница
      // сходилась на экране.
      // typeof-проверка обязательна: роут собирают и с урезанным набором
      // зависимостей (так делают тесты), и без неё падал весь ответ боя.
      powerBreakdown: typeof heroPower === 'function'
        ? {
          passport: heroPower(user),
          arenaPct: Math.round((user.buildings?.arena?.level || 1) * 4),
        }
        : null,
      user: publicState(user),
    });
  }));

  app.post('/api/tower/fight', guardAsync(async (req, res) => {
    const { userId, floor, focusTargetName, battleId } = req.body;
    const user = req.gameUser || users[userId];
    if (!user) return res.status(404).json({ error: 'not found' });

    if (towerLocked(user)) return res.status(403).json(towerLockPayload);

    const lock = ac.assertActionAllowed(user, 'battles');
    if (!lock.ok) return res.status(403).json(lock);
    if (!battleId) return res.status(400).json({ error: 'battleId required', code: 'BATTLE_ID_REQUIRED' });

    const teamCheck = requireServerBattleTeam(user);
    if (!teamCheck.ok) return res.status(teamCheck.status).json({ error: teamCheck.error, code: teamCheck.code });

    // Энергию башни проверяем ДО consume сессии: при пустом пуле сессия
    // не должна сгорать впустую.
    if (towerEnergy.get(user) <= 0) {
      return res.status(400).json({ error: 'Закончились бои башни', code: 'TOWER_ENERGY_EMPTY', msUntilNext: towerEnergy.msUntilNext(user) });
    }

    const sessionResult = await ac.consumePveBattleSession(user, battleId);
    // Как в /api/battle/pve: деградация хранилища сессий → fail-closed 503.
    if (!sessionResult.ok) {
      return res.status(sessionResult.code === 'BATTLE_SESSION_STORE_UNAVAILABLE' ? 503 : 400).json(sessionResult);
    }

    armBattleSessionRelease(ac, user, battleId);

    // Роут башни принимает только сессии типа 'tower' — иначе бой подземелья
    // через /api/tower/fight обходил бы пул dungeonEnergy.
    if (sessionResult.session.type !== 'tower') {
      return res.status(400).json({ error: 'Неверный тип сессии боя', code: 'BATTLE_TYPE_MISMATCH' });
    }

    applyPassiveIncome(user);
    ac.runAntiAbuseChecks(user, 'battle', req, { route: 'tower', battleId, floor });

    const currentFloor = user.towerFloor || 0;
    if (floor !== currentFloor + 1) return res.status(400).json({ error: 'Этот этаж башни уже пройден или ещё закрыт', code: 'TOWER_FLOOR_COMPLETED' });
    if (sessionResult.session.floor != null && sessionResult.session.floor !== floor) {
      return res.status(400).json({ error: 'Этаж не совпадает с сессией боя', code: 'BATTLE_FLOOR_MISMATCH' });
    }
    // Энергия списывается только после всех 400-проверок (как в PvP).
    towerEnergy.spend(user);

    const built = buildPlayerBattleTeam(user, { isPvp: false });
    if (!built.ok) return res.status(built.status || 400).json({ error: built.error, code: built.code });
    const { team, heroUids } = built;

    const ctx = { type: 'tower', floor, isBoss: floor % 10 === 0 };
    const difficulty = pveDifficulty(user, ctx);
    const avg = team.reduce((s, h) => s + h.level, 0) / team.length;
    const enemies = buildPveEnemies(user, { ...ctx, difficulty }, avg);

    // Темп башни: короткий бой пересчитывается с запасом HP (pve-pace.js).
    const result = simulateTowerBattle(team, enemies, focusTargetName || null,
      battleSimOpts(sessionResult.session), simulateBattle);
    // Бой в башне — такой же бой (2.0.27). Счётчик дневного задания «Проведи N
    // боёв» вызывался только в /api/battle/pve и /api/battle/pvp, а башню
    // пропускал: игрок делал 12 боёв, засчитывалось 9. Жалоба владельца.
    questProgress(user, 'battles');
    applyBattleDmg(user, heroUids, 0.5, { won: result.winner === 'A' });
    const requestId = req.securityContext?.requestId;
    if (result.winner === 'A') {
      user.wins = (user.wins || 0) + 1;
      user.heroDust = (user.heroDust || 0) + 3; // 1.4.5: пыль за победу ×1.5 (было +2)
      addLordXpServer(user, LORD_XP_PER_BATTLE);
      awardAllianceActivity?.(user, 'tower_floor');
      bumpModeWin(user, 'tower');
    } else user.losses = (user.losses || 0) + 1;

    const isNewFloor = result.winner === 'A' && floor === currentFloor + 1;
    // Поражение не даёт наград (1.3.3) — награда строится только при победе.
    let reward = {};
    let bossChestDrop = null;
    let materialDrop = null;
    let bloodRubiesDrop = 0;
    let bossTier = null;
    if (isNewFloor) {
      user.towerFloor = floor;
      if (floor >= 10 && floor % 10 === 0) {
        recordTokenEvent(user, 'tower_milestone', `tower_${floor}`, { floor });
      }
    }

    if (result.winner === 'A') {
      // Множитель ивента («x2 дропа») включается из админ-панели без деплоя.
      const em = eventMult();
      // 1.9.38 (решение владельца): башня даёт ТОЛЬКО ЗОЛОТО — валюту героев.
      // Дерево и железо отсюда убраны и переехали в подземелье; чтобы ценность
      // этажа не упала, золото поднято в 1.4 раза.
      // Каждый десятый этаж — рубеж (2.0.21, заказ владельца): сверх обычной
      // награды идут 5 карт призыва. Только за ПЕРВОЕ прохождение: повтор
      // этажа и так платит вдвое меньше, а карты — валюта героев, и раздавать
      // их за рефарм значило бы обесценить призыв.
      const isMilestoneFloor = isNewFloor && floor > 0 && floor % 10 === 0;
      reward = {
        // 1.9.70: повтор пройденного этажа — вдвое меньше золота и без алмазов.
        gold: Math.round((70 + floor * 15 + Math.round(avg * 4)) * 1.4 * ECON_SCALE * ACTIVE_REWARD_MULTIPLIER * RESOURCE_REWARD_BOOST * em * (isNewFloor ? 1 : 0.5)),
        crystals: isNewFloor ? (ctx.isBoss ? 15 : 5) : 0,
        ...(isMilestoneFloor ? { summonCards: TOWER_MILESTONE_CARDS } : {}),
      };
      ensureAccountExpertise(user);
      // Затухание за гринд: после лимита боёв в день мягкие ресурсы урезаются
      // (кристаллы, пыль и сундуки не трогаем) — см. farm-limits.js.
      const farmFactorApplied = consumeFarmBattle(user);
      const scaledReward = applyFarmFactor(scaleRewardsByAccountTalents(reward, user.expertise), farmFactorApplied);
      ac.applyResourceChange(user, scaledReward, {
        actionType: 'battle_tower_win',
        requestId,
        meta: { battleId, floor, isNewFloor },
      });
      reward = scaledReward;
      const rubyCtx = ctx.isBoss ? 'boss' : 'mob_normal';
      bloodRubiesDrop = rollBloodRubyDrop(rubyCtx, user.expertise);
      if (bloodRubiesDrop > 0) addBloodRubies(user, bloodRubiesDrop, rubyCtx);
      ac.recordClaim(user, 'battle', battleId, { requestId, tower: true, won: true });
      if (ctx.isBoss) {
        ensureUserMaterials(user);
        bossTier = floor % 30 === 0 ? 'world' : 'normal';
        bossChestDrop = grantBossChestDrop(user, bossTier);
      }
    } else {
      ac.recordClaim(user, 'battle', battleId, { requestId, tower: true, won: false });
    }

    materialDrop = finalizeBattleConsumables(user, {
      won: result.winner === 'A',
      isBoss: ctx.isBoss,
      bossTier: bossTier || 'normal',
    });

    appendBattleLog(user, {
      battleId,
      type: 'tower',
      floor,
      won: result.winner === 'A',
      reward: result.winner === 'A' ? reward : null,
      requestId,
    });

    const battleMeta = {
      battleId,
      backgroundTheme: battleBackgroundTheme({ difficulty, floor }),
      difficulty,
      floor,
      isBoss: ctx.isBoss,
      enemies: enemyPreviewFromTeam(enemies),
    };

    // Прогресс этажа и награды персистим сразу (persistMiddleware дождётся
    // записи до ответа): иначе на serverless они висели в памяти инстанса
    // до следующего «сохраняющего» запроса и терялись при cold start.
    saveDataToDisk();
    res.json({
      result,
      reward,
      bloodRubiesDrop,
      isNewFloor,
      isBoss: ctx.isBoss,
      bossChestDrop,
      materialDrop,
      battleMeta,
      battleLogHash: hashBattleLog(result),
      combatReport: buildCombatReport(result),
      teamSnapshot: buildBattleTeamSnapshot(user, { isPvp: false }),
      user: publicState(user),
    });
  }));

}

module.exports = { registerBattleRoutes, dungeonGoldForFloor, DUNGEON_GOLD_TIERS };
