/** Admin-only economy aggregation and copy-only season reset rehearsal. */

const {
  grantRatingRewards, REWARDED_BOARDS, rewardForPlace, alreadyGranted, prizeDepth,
} = require('./rating-rewards');
const { currentGameSeason, resetUserForGameSeason, restoreSeasonArchive } = require('./game-season');
const { simulateSeasonEconomy } = require('./season-economy-simulator');
const { RECIPE_BY_ID } = require('./equipment-data');
const { buildRetentionReport } = require('./retention-analytics');
const { simulateFirstSession } = require('./first-session-simulator');
const { loadAdminUsers, dataQuality } = require('./admin-users-source');
const { buildPreviousSeasonBoards, boardRows, repin } = require('./season-previous');

const RESOURCE_KEYS = ['gold', 'wood', 'stone', 'iron', 'crystals', 'summonCards', 'heroDust'];

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function median(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return 0;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function pvpTier(points) {
  if (points >= 2500) return 'legend';
  if (points >= 1400) return 'platinum';
  if (points >= 700) return 'gold';
  if (points >= 250) return 'silver';
  return 'bronze';
}

function emptyResources() {
  return Object.fromEntries(RESOURCE_KEYS.map((key) => [key, 0]));
}

function buildEconomyAdminReport(users, now = Date.now()) {
  const rows = Object.values(users || {}).filter((user) => user?.id);
  const balances = emptyResources();
  const sources = emptyResources();
  const sinks = emptyResources();
  const tiers = { bronze: 0, silver: 0, gold: 0, platinum: 0, legend: 0 };
  const anomalies = [];
  let epicEquipmentOwners = 0;
  let legendaryEquipmentOwners = 0;

  for (const user of rows) {
    for (const key of RESOURCE_KEYS) {
      const balance = key === 'heroDust' ? Number(user.heroDust || 0) : Number(user.resources?.[key] || 0);
      balances[key] += Math.max(0, balance);
      if (balance < 0) anomalies.push({ userId: user.id, type: 'negative_balance', resource: key, value: balance });
      sources[key] += Number(user.economyTelemetry?.sources?.[key] || 0);
      sinks[key] += Number(user.economyTelemetry?.sinks?.[key] || 0);
    }
    const totalCrystals = Number(user.resources?.crystals || 0);
    const paidCrystals = Number(user.purchasedCrystalsBalance || 0);
    if (paidCrystals > totalCrystals) anomalies.push({ userId: user.id, type: 'paid_crystals_exceed_total', value: paidCrystals, total: totalCrystals });
    tiers[pvpTier(user.seasonPoints || 0)] += 1;
    const inventory = user.equipmentInventory || [];
    if (inventory.some((id) => RECIPE_BY_ID[id]?.rarity === 'epic')) epicEquipmentOwners += 1;
    if (inventory.some((id) => RECIPE_BY_ID[id]?.rarity === 'legendary')) legendaryEquipmentOwners += 1;
  }

  // 1.5.8: статистика регистраций (всего / за неделю / за день) по createdAt.
  const weekAgo = now - 7 * 86400000;
  const dayAgo = now - 86400000;
  let regWeek = 0;
  let regDay = 0;
  for (const user of rows) {
    const created = Number(user.createdAt || user.lastUpdate || 0);
    if (created >= weekAgo) regWeek += 1;
    if (created >= dayAgo) regDay += 1;
  }
  const registrations = { total: rows.length, week: regWeek, day: regDay };

  const leadLevels = rows.map((user) => Math.max(1, ...(user.heroes || []).map((hero) => hero.level || 1)));
  const rosterSizes = rows.map((user) => (user.heroes || []).length);
  const simulation = simulateSeasonEconomy({ seed: 113 });
  const firstSessionSimulation = simulateFirstSession();
  return {
    generatedAt: now,
    season: currentGameSeason(now),
    players: rows.length,
    registrations,
    progression: {
      medianLeadHeroLevel: median(leadLevels),
      medianRosterSize: median(rosterSizes),
      epicEquipmentOwners,
      legendaryEquipmentOwners,
      pvpTiers: tiers,
    },
    economy: {
      balances,
      sources,
      sinks,
      net: Object.fromEntries(RESOURCE_KEYS.map((key) => [key, sources[key] - sinks[key]])),
      telemetryPlayers: rows.filter((user) => (user.economyTelemetry?.eventCount || 0) > 0).length,
    },
    anomalies: { total: anomalies.length, examples: anomalies.slice(0, 50) },
    syntheticGate: {
      passed: simulation.passed,
      population: simulation.population,
      legendSharePct: simulation.legendSharePct,
      gates: simulation.gates,
    },
    firstSessionGate: {
      passed: firstSessionSimulation.passed,
      summary: firstSessionSimulation.summary,
      gates: firstSessionSimulation.gates,
    },
    retention: buildRetentionReport(users, now),
  };
}

function sampleUsers(users, sampleSize) {
  const rows = Object.values(users || {}).filter((user) => user?.id);
  return rows.slice(0, Math.max(1, Math.min(50, Math.floor(sampleSize || 20))));
}

/**
 * Что обязано пережить сезонный сброс. Звёзд здесь БОЛЬШЕ НЕТ (2.0.22): они
 * сбрасываются вместе с уровнями и навыками — сезон начинается с героев без
 * вложений. Остаётся личность героя (uid/templateId), оплаченное и альянс.
 */
function preservedFingerprint(user) {
  return {
    heroes: (user.heroes || []).map((hero) => ({ uid: hero.uid, templateId: hero.templateId })),
    purchasedCrystalsBalance: Math.max(0, Math.floor(user.purchasedCrystalsBalance || 0)),
    ownedCosmetics: [...(user.ownedCosmetics || [])],
    founderBadge: !!user.founderBadge,
    lifetimeCrystalsPurchased: Math.max(0, Math.floor(user.lifetimeCrystalsPurchased || 0)),
    guildId: user.guildId || null,
  };
}

function runSeasonResetDrill(users, { sampleSize = 20, now = Date.now() } = {}) {
  const season = currentGameSeason(now);
  const future = season.endAt + 1;
  const selected = sampleUsers(users, sampleSize);
  const results = [];

  for (const original of selected) {
    const working = clone(original);
    const beforePreserved = preservedFingerprint(working);
    const beforeSeasonal = clone({
      resources: working.resources,
      heroes: working.heroes,
      materials: working.materials,
      equipmentInventory: working.equipmentInventory,
    });
    const resetResult = resetUserForGameSeason(working, future);
    const checks = {
      preserved: JSON.stringify(preservedFingerprint(working)) === JSON.stringify(beforePreserved),
      paidCrystalsOnly: (working.resources?.crystals || 0) === beforePreserved.purchasedCrystalsBalance,
      equipmentCleared: (working.equipmentInventory || []).length === 0,
      materialsCleared: Object.values(working.materials || {}).every((value) => Number(value || 0) === 0),
      heroProgressReset: (working.heroes || []).every((hero) => (hero.level || 1) === 1 && (hero.skills || []).every((skill) => (skill.level || 0) === 0)),
      // Звёзды сбрасываются с 2.0.22, но репетиция их не смотрела — и показывала
      // PASS, даже если звёзды оставались.
      heroStarsReset: (working.heroes || []).every((hero) => (hero.stars || 1) === 1),
      mythicsGone: !(working.heroes || []).some((h) => String(h?.rarity || '').toLowerCase() === 'mythic'),
      // Главная проверка после 2.0.23: снимок ростера (hero-migration.js) не
      // должен пережить вайп — иначе при следующем заходе игрока
      // recoverHeroRosterIfNeeded вернёт весь прокачанный состав обратно, и
      // «сброс» окажется отменённым. Репетиция обязана ловить именно это.
      rosterSnapshotCleared: !working._heroesSnapshot
        && (working._heroesPeakCount || 0) === (working.heroes || []).length,
      archiveCreated: !!resetResult.archiveId,
    };
    const restored = restoreSeasonArchive(working, resetResult.archiveId);
    checks.restoreSucceeded = restored;
    checks.restoreMatches = restored && JSON.stringify({
      resources: working.resources,
      heroes: working.heroes,
      materials: working.materials,
      equipmentInventory: working.equipmentInventory,
    }) === JSON.stringify(beforeSeasonal);
    results.push({ userId: original.id, passed: Object.values(checks).every(Boolean), checks, archiveId: resetResult.archiveId });
  }

  return {
    mode: 'copy-only',
    liveDataMutated: false,
    fromSeasonId: season.seasonId,
    toSeasonId: currentGameSeason(future).seasonId,
    requested: Math.max(1, Math.min(50, Math.floor(sampleSize || 20))),
    tested: results.length,
    passed: results.length > 0 && results.every((result) => result.passed),
    failures: results.filter((result) => !result.passed),
    results,
    ranAt: now,
  };
}

function registerAdminEconomyRoutes(app, {
  users, adminAuth, storage = null,
  // 1.9.79: выдача наград рейтингов. Хелперы приходят из server.js — там же,
  // где считаются доски и лежит почта.
  topPlayersForBoard = null, deliverRewardMail = null, saveDataToDisk = null,
  currentSeasonId = null, adminAudit = null, requireRole = null, ROLES = null,
  // 1.9.83: мифик/легендарка выдаются НАСТОЯЩИМ героем, а не картой призыва.
  grantHero = null,
}) {
  // Раздача призов — денежное действие: одного adminAuth мало, нужна роль
  // владельца (тот же контракт, что у вайпа и роспуска альянса —
  // tests/admin-routes-guarded.test.js).
  const ownerOnly = requireRole && ROLES ? requireRole(ROLES.OWNER) : (_req, _res, next) => next();
  app.get('/api/admin/economy/report', adminAuth, async (_req, res) => {
    // 1.5.8: на serverless in-memory users неполный — грузим всех из KV, чтобы
    // статистика (в т.ч. регистрации) была по всей базе.
    const src = await loadAdminUsers(storage, users, 'economy.report');
    res.json({ report: buildEconomyAdminReport(src.map), dataQuality: dataQuality(src) });
  });
  /**
   * Раздать награды сезонных рейтингов (постановка владельца: кнопка в
   * админке, жмём после окончания сезона). Повторное нажатие не должно
   * начислять призы дважды — защита живёт в профилях игроков
   * (grantRatingRewards), а не в памяти инстанса: на serverless второе нажатие
   * почти наверняка уедет на другой процесс с чистым флагом.
   *
   * `dryRun` показывает будущую выдачу, ничего не начисляя, — владелец видит
   * список победителей до того, как призы уйдут.
   */
  app.post('/api/admin/rating/grant-rewards', adminAuth, ownerOnly, async (req, res) => {
    const board = String(req.body?.board || '');
    const dryRun = !!req.body?.dryRun;
    if (!REWARDED_BOARDS.includes(board)) {
      return res.status(400).json({
        error: `Награды есть только у досок: ${REWARDED_BOARDS.join(', ')}`,
        code: 'RATING_BOARD_NO_REWARDS',
      });
    }
    if (typeof topPlayersForBoard !== 'function' || typeof deliverRewardMail !== 'function') {
      return res.status(501).json({ error: 'Выдача наград не подключена на сервере', code: 'RATING_GRANT_NOT_WIRED' });
    }
    /**
     * Откуда берём победителей.
     *
     * `source: 'previous'` (постановка владельца 2.0.22: «вернуть рейтинги до
     * 20:50, по ним разошлём награды») — таблицы НА МОМЕНТ ЗАКРЫТИЯ сезона, те
     * же, что показывает панель. Живые доски после сброса показывают уже новый
     * сезон, и раздача по ним увезла бы призы не тем людям.
     *
     * Отметку о выдаче ставим сезоном ЗАКРЫТИЯ, а не текущим: иначе повторная
     * раздача за новый сезон считалась бы уже выполненной.
     */
    const usePrevious = String(req.body?.source || '') === 'previous';
    let seasonId = typeof currentSeasonId === 'function' ? currentSeasonId() : 'current';
    let winners;
    if (usePrevious) {
      const src = await loadAdminUsers(storage, users, 'rating.grant.previous');
      if (src?.complete === false) {
        return res.status(503).json({
          error: 'База игроков прочиталась не полностью — раздача по неполной таблице отменена',
          code: 'RATING_SOURCE_INCOMPLETE',
        });
      }
      // Ручные места владельца обязаны действовать и здесь: панель и раздача
      // читают одну таблицу, иначе призы уехали бы мимо закреплённого игрока.
      const pins = await storage?.loadSeasonPinsBlob?.().catch(() => null);
      // Замороженный снимок приоритетнее пересчёта — ровно как в панели. После
      // сброса пересчёт дал бы уже другой сезон, и призы уехали бы не тем.
      const frozen = await storage?.loadSeasonBoardsBlob?.().catch(() => null);
      let rows;
      if (frozen?.arena || frozen?.building) {
        const frozenRows = board === 'pvp' ? (frozen.arena || []) : (frozen.building || []);
        rows = repin(frozenRows, board === 'pvp' ? pins?.pvp : pins?.prosperity)
          // Профиль в снимке не хранится (он бы устарел) — берём живой по id.
          .map((r) => ({ ...r, user: src?.map?.[r.userId] || users[r.userId] || null }))
          .filter((r) => r.user);
        seasonId = frozen.previousSeasonId || seasonId;
      } else {
        const boards = buildPreviousSeasonBoards(Object.values(src?.map || {}), { pins });
        rows = boardRows(boards, board) || [];
        seasonId = boards.previousSeasonId || seasonId;
      }
      /**
       * Победителя обязательно кладём в общую карту users: saveDataToDisk
       * сохраняет ИМЕННО её объекты (runSaveDataToDisk фильтрует по users[id]).
       * Начисли мы награду в отдельный объект снимка — письмо ушло бы в никуда.
       * Профиль, уже живущий в памяти инстанса, приоритетнее снимка: он свежее.
       */
      winners = rows.slice(0, prizeDepth(board)).map((r) => {
        const live = users[r.userId];
        if (live) return live;
        users[r.userId] = r.user;
        return r.user;
      });
    } else {
      // Призовая зона кончается на 50-м месте — глубже читать профили незачем.
      winners = await topPlayersForBoard(board, prizeDepth(board));
    }
    if (dryRun) {
      const preview = winners.map((user, idx) => {
        const reward = rewardForPlace(board, idx + 1);
        if (!reward) return null;
        // «Дыра» в топе (профиль не загрузился) — показываем как есть: пустое
        // призовое место лучше видеть заранее, чем недосчитаться выдачи потом.
        let skipped;
        if (!user) skipped = 'no_profile';
        else if (alreadyGranted(user, board, seasonId)) skipped = 'already_granted';
        return { userId: user?.id || null, place: idx + 1, ...reward, skipped };
      }).filter(Boolean);
      return res.json({ ok: true, board, seasonId, dryRun: true, source: usePrevious ? 'previous' : 'live', granted: preview });
    }
    const granted = grantRatingRewards(board, winners, deliverRewardMail, { seasonId, grantHero });
    const paid = granted.filter((g) => !g.skipped);
    // Один вызов на всех: saveDataToDisk принимает список id (…explicitUserIds),
    // а поштучные вызовы — это столько же CAS-записей в KV.
    const touched = paid.map((g) => g.userId).filter(Boolean);
    if (touched.length) await saveDataToDisk?.(...touched);
    adminAudit?.record(req, {
      action: 'rating.grant-rewards',
      target: board,
      meta: { seasonId, source: usePrevious ? 'previous' : 'live', paid: paid.length, skipped: granted.length - paid.length },
    });
    return res.json({
      ok: true, board, seasonId, dryRun: false, source: usePrevious ? 'previous' : 'live', granted, paid: paid.length,
    });
  });

  app.post('/api/admin/economy/season-drill', adminAuth, (req, res) => {
    const sampleSize = Math.max(1, Math.min(50, Number(req.body?.sampleSize) || 20));
    const result = runSeasonResetDrill(users, { sampleSize });
    if (!result.tested) return res.status(400).json({ error: 'Нет профилей для репетиции', result });
    return res.status(result.passed ? 200 : 409).json({ result });
  });
}

module.exports = { buildEconomyAdminReport, runSeasonResetDrill, registerAdminEconomyRoutes };
