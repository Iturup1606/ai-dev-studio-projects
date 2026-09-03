/** Admin-only player inspection and audited resource grants. */

const { addBloodRubies } = require('./account-talents');
const { displayLordName } = require('./lord-name');
const { isTestAccount } = require('./guest-auth');
const { resetUserForGameSeason, setGameSeasonEpoch, resetUserForBeta } = require('./game-season');
const { calcProsperity } = require('./buildings-progression');
const { buildPreviousSeasonBoards, toPublicRow, freezeBoards, repin } = require('./season-previous');
const { currentTitle } = require('./titles');
const { completedAchievementsCount } = require('./achievements');
const { setAdminBan, adminBanStatus } = require('./anti-cheat/security-profile');
const { loadAdminUsers, loadAdminCards, dataQuality } = require('./admin-users-source');
const { massResetProfiles } = require('./admin-mass-reset');
const { REWARD_LIMITS } = require('./mail-system');
const { MATERIAL_KEYS } = require('./craft-config');
const { ensureUserMaterials } = require('./materials');
const gearForging = require('./gear-forging');

// Списки админки читают либо карточки (компактный индекс), либо полные профили —
// эти три хелпера принимают обе формы, чтобы фолбэк на профили не менял ответ.
const isCard = (u) => !!u && u.heroesCount !== undefined && u.name !== undefined;
const playerRowName = (u) => (isCard(u) ? u.name : displayLordName(u));
const playerRowLastActive = (u) => (isCard(u) ? (u.lastActive || 0) : (u.lastUpdate || u.updatedAt || 0));

function playerListRow(u) {
  if (isCard(u)) {
    return {
      id: u.id,
      lordName: u.name,
      username: u.username || null,
      email: u.emailLower || null,
      lordLevel: u.lordLevel ?? null,
      lastActive: u.lastActive || null,
      crystals: Number(u.crystals || 0),
      heroesCount: Number(u.heroesCount || 0),
      realMoneyUsd: Number(u.realMoneyUsd || 0),
      // 1.9.10: членство в альянсе — для расследований «призраков» ростера.
      guildId: u.guildId || null,
    };
  }
  return {
    id: u.id,
    lordName: displayLordName(u),
    username: u.username || null,
    email: u.email || null,
    lordLevel: u.lordLevel ?? u.level ?? null,
    lastActive: u.lastUpdate || u.updatedAt || null,
    crystals: Number(u.resources?.crystals || 0),
    heroesCount: Array.isArray(u.heroes) ? u.heroes.length : 0,
    realMoneyUsd: realMoneyUsdOf(u),
    guildId: u.guildId || null,
  };
}

function payerRow(u) {
  if (isCard(u)) {
    return {
      id: u.id,
      lordName: u.name,
      username: u.username || null,
      usd: Number(u.realMoneyUsd || 0),
      purchases: Number(u.purchasesCount || 0),
      lifetimeDiamonds: Number(u.lifetimeDiamonds || 0),
      lastPurchaseAt: u.lastPurchaseAt || null,
    };
  }
  const history = Array.isArray(u.purchaseHistory) ? u.purchaseHistory : [];
  const paid = history.filter((p) => (p.status || '') === 'fulfilled');
  return {
    id: u.id,
    lordName: displayLordName(u),
    username: u.username || null,
    usd: realMoneyUsdOf(u),
    purchases: paid.length,
    lifetimeDiamonds: Number(u.lifetimeCrystalsPurchased || 0),
    lastPurchaseAt: paid.reduce((mx, p) => Math.max(mx, Number(p.at || p.fulfilledAt || 0)), 0) || null,
  };
}

// Keys that map onto user.resources.* (the anti-cheat ledger tracks these).
const RESOURCE_KEYS = ['gold', 'wood', 'stone', 'iron', 'crystals', 'summonCards'];
// Full set of grantable / reportable resource keys (heroDust and bloodRubies live at the top level).
const GRANT_KEYS = ['gold', 'wood', 'stone', 'iron', 'crystals', 'bloodRubies', 'summonCards', 'heroDust'];

/**
 * Материалы выдаются ОТДЕЛЬНЫМ полем (2.0.20, заказ владельца «в отправке
 * игрокам добавь и материалы»).
 *
 * Их нельзя было просто дописать в GRANT_KEYS: ресурсы живут в user.resources и
 * проходят через журнал экономики, а материалы — в user.materials и кладутся
 * через addMaterial. Та же путаница уже стоила игрокам скрафченных камней,
 * которые списывали материалы и не начислялись никуда.
 */
const MATERIAL_MAX_DELTA = 100_000;

// Sanity bound for a single admin delta — reject anything larger in magnitude.
const MAX_DELTA = 10_000_000;

// Сколько писем максимум разрешено породить одной выдачей. Остаток начисляем
// напрямую: почтовый ящик игрока не резиновый (MAX_MAILBOX_SIZE = 100), и
// вывалить туда сотню писем ради одной награды — хуже, чем начислить молча.
const MAX_GRANT_MAILS = 10;

/**
 * Режет награду на письма по лимитам почты (1.9.71).
 *
 * Баг: админка разрешает выдать до 10 млн любого ресурса, а письмо-награда
 * ограничено REWARD_LIMITS (алмазы 10 000, карты призыва 100, пыль 100 000).
 * Всё, что больше, роняло normalizeRewards исключением — роут отвечал 500, и
 * игрок НЕ получал ничего. Именно так «не получалось начислить алмазы».
 *
 * Возвращает { mails, leftover }: mails — награды по письмам в пределах
 * лимитов, leftover — то, что не влезло в MAX_GRANT_MAILS писем.
 */
function splitRewardsIntoMails(rewards) {
  const mails = [];
  const leftover = {};
  for (const [key, amount] of Object.entries(rewards || {})) {
    const limit = REWARD_LIMITS[key];
    if (!limit) { leftover[key] = (leftover[key] || 0) + amount; continue; }
    let rest = amount;
    let index = 0;
    while (rest > 0 && index < MAX_GRANT_MAILS) {
      const part = Math.min(rest, limit);
      if (!mails[index]) mails[index] = {};
      mails[index][key] = part;
      rest -= part;
      index += 1;
    }
    if (rest > 0) leftover[key] = (leftover[key] || 0) + rest;
  }
  return { mails: mails.filter((m) => Object.keys(m).length), leftover };
}
const HERO_CAP = 60;
// Снаряжение режем так же, как героев: у собирателя в рюкзаке бывают сотни
// предметов, и полный список раздул бы ответ до мегабайтов. Счётчик рядом
// (inventoryCount) остаётся точным — по нему видно, что список подрезан.
const GEAR_CAP = 80;

function resourceSnapshot(user) {
  const snap = {};
  for (const key of RESOURCE_KEYS) {
    snap[key] = Number(user.resources?.[key] || 0);
  }
  snap.bloodRubies = Number(user.bloodRubies || 0);
  snap.heroDust = Number(user.heroDust || 0);
  return snap;
}

/** Safe summary of one purchase — no tx signature, order id or other sensitive field. */
function safePurchase(p) {
  return {
    productId: p.productId || p.product || null,
    at: p.at || p.createdAt || null,
    status: p.status || null,
    amount: p.paidAmount ?? p.amount ?? null,
    currency: p.currency || null,
  };
}

/** Сколько реальных денег занёс игрок (сумма оплаченных покупок, USD). */
function realMoneyUsdOf(user) {
  const history = Array.isArray(user?.purchaseHistory) ? user.purchaseHistory : [];
  const sum = history
    .filter((p) => (p.status || '') === 'fulfilled')
    .reduce((acc, p) => acc + (Number(p.finalPriceUsd ?? p.priceUsd) || 0), 0);
  return Math.round(sum * 100) / 100;
}

// getVipProgress lives in server.js; pass it in via `helpers` so VIP shows in the
// report without duplicating the tier thresholds here.
function playerReport(user, helpers = {}) {
  const heroes = Array.isArray(user.heroes) ? user.heroes : [];
  const history = Array.isArray(user.purchaseHistory) ? user.purchaseHistory : [];
  const report = {
    id: user.id,
    lordName: displayLordName(user),
    isTestAccount: isTestAccount(user.id),
    guildId: user.guildId || null,
    // Реферальные связи аккаунта — ТОЛЬКО для админ-выдачи (приватное):
    // кто пригласил этого игрока и скольких пригласил он сам. В публичные
    // роуты (social/players) referredBy не отдаём нарочно.
    referredBy: user.referredBy || null,
    referralCount: user.referralCount || 0,
    // Диагностика реферальных наград (read-only, из профиля): журнал выданных
    // (фикс реф-гонки), учётный счётчик выплат за день, учётный дневной
    // счётчик реф-кристаллов и флаг ожидания квалификации приглашённого.
    rewardedReferralIds: Array.isArray(user.rewardedReferralIds) ? [...user.rewardedReferralIds] : [],
    referralRewardCount: user.referralRewardCount || 0,
    referralCrystalDay: user.referralCrystalDay || null,
    referralPending: !!user.referralPending,
    // Device-развязка «какие приглашённые оплачены» (read-only, приватное):
    // referralDevices — guestDeviceId, по которым settle реально персистировался
    // у ЭТОГО реферера; guestDeviceId — девайс самого игрока (для сопоставления
    // приглашённого с записями в referralDevices его реферера).
    referralDevices: Array.isArray(user.referralDevices) ? [...user.referralDevices] : [],
    guestDeviceId: user.guestDeviceId || null,
    resources: resourceSnapshot(user),
    heroesCount: heroes.length,
    /**
     * ПОЛНЫЙ разбор героя: уровень, звёзды, прокачка характеристик, уровни
     * навыков, экспертиза и что на нём надето.
     *
     * Раньше отчёт отдавал пять полей (имя, редкость, уровень, звёзды), и
     * аномальную мощь по нему проверить было нечем: непонятно, откуда взялась —
     * из уровней, характеристик, навыков или снаряжения. Разбор «от а до я»
     * начинается ровно здесь.
     */
    heroes: heroes.slice(0, HERO_CAP).map((hero) => {
      const equippedBySlot = user.equipped?.[hero.uid] || {};
      /**
       * Разбор мощи по слагаемым — тот же, что видит игрок в карточке героя.
       * Отвечает на вопрос «откуда 200к»: база, уровень, звёзды, редкость,
       * экспертиза героя, таланты аккаунта, прокачка характеристик.
       */
      let powerParts = null;
      if (typeof helpers.heroPowerParts === 'function') {
        try {
          // Считаем на КОПИИ: heroPowerParts дозаполняет герою statLevels
          // (ensureHeroStatLevels), и на живом объекте это была бы тихая запись
          // в чужой профиль из read-only отчёта.
          powerParts = helpers.heroPowerParts(JSON.parse(JSON.stringify(hero)), user);
        } catch { powerParts = null; }
      }
      return {
        powerParts,
        id: hero.uid || hero.templateId,
        templateId: hero.templateId || null,
        name: hero.name,
        rarity: hero.rarity,
        element: hero.element || null,
        level: hero.level,
        stars: hero.stars,
        maxStars: hero.maxStars ?? null,
        base: hero.base || null,
        // Прокачка характеристик — потолок MAX_STAT_LEVEL (hero-stats.js).
        // Уровень выше потолка = след ручной правки или старого бага.
        statLevels: { ...(hero.statLevels || {}) },
        statLevelsSum: Object.values(hero.statLevels || {})
          .reduce((sum, lv) => sum + (Number(lv) || 0), 0),
        expertise: { ...(hero.expertise || {}) },
        skills: (hero.skills || []).map((skill) => ({
          slot: skill.slot ?? null,
          name: skill.name || null,
          level: Number(skill.level || 0),
          unlockLevel: skill.unlockLevel ?? null,
        })),
        equipped: Object.entries(equippedBySlot).map(([slot, itemUid]) => {
          const roll = user.equipmentRolls?.[itemUid] || null;
          return {
            slot,
            itemUid,
            // Заточка и уровень ковки — главный вклад снаряжения в мощь.
            sharpenLevel: Number(roll?.sharpen?.level || 0),
            forgeLevel: Number(user.forgeLevels?.[itemUid] || 0),
            props: (roll?.props || []).map((pr) => ({
              key: pr.key, label: pr.label, value: pr.value, display: pr.display || null, tier: pr.tier || null,
            })),
          };
        }),
      };
    }),
    // Profile cosmetics / progression (read-only).
    avatar: {
      templateId: user.lordAvatarTemplateId || null,
      hasCustomImage: !!user.avatarImage,
    },
    title: currentTitle(user),
    // 1.5.8: прогресс и победы по режимам (для аудита накрутки).
    progress: {
      lordLevel: user.lordLevel ?? user.level ?? 1,
      dungeonFloor: Number(user.pveTier || 0),
      towerFloor: Number(user.towerFloor || 0),
      mapStagesCleared: Object.values(user.mapProgress || {}).reduce((s, v) => s + Math.max(0, (Number(v) ?? -1) + 1), 0),
      totalWins: Number(user.wins || 0),
      totalLosses: Number(user.losses || 0),
      winsByMode: {
        dungeon: Number(user.winsByMode?.dungeon || 0),
        tower: Number(user.winsByMode?.tower || 0),
        map: Number(user.winsByMode?.map || 0),
        waves: Number(user.winsByMode?.waves || 0),
        pvp: Number(user.winsByMode?.pvp || 0),
      },
      arenaRating: Number(user.arenaRating || 0),
    },
    achievements: {
      completed: completedAchievementsCount(user),
      claimedIds: Object.keys(user.achievementsClaimed || {}),
    },
    purchases: {
      count: history.length,
      lifetimeDiamonds: Number(user.lifetimeCrystalsPurchased || 0),
      recent: history.slice(-10).reverse().map(safePurchase),
    },
    // Кошелёк: игровые алмазы + премиум-валюты + on-chain адрес/баланс.
    wallet: {
      crystals: Number(user.resources?.crystals || 0),
      purchasedCrystals: Number(user.purchasedCrystalsBalance || 0),
      lifetimeDiamonds: Number(user.lifetimeCrystalsPurchased || 0),
      bloodRubies: Number(user.bloodRubies || 0),
      heroDust: Number(user.heroDust || 0),
      address: user.solana?.walletAddress || user.boundWallet?.address || null,
      tokenBalance: user.solana?.tokenBalanceCached ?? null,
    },
    // Сколько реальных денег занёс игрок (сумма оплаченных покупок, USD).
    realMoneyUsd: realMoneyUsdOf(user),
    ban: adminBanStatus(user),
    // 1.9.67. Разбор жалоб «списало, а не выдало» упирался в то, что отчёт этого
    // просто не показывал: печати, материалы и журнал трат приходилось смотреть
    // в сыром KV. Всё три блока — только чтение.
    //
    // Экспертиза АККАУНТА (не героя): общие проценты к мощи, живучести, добыче.
    // При разборе аномальной мощи смотреть надо обе — они складываются.
    expertise: { ...(user.expertise || {}) },
    // Город: уровни зданий и очки процветания — та же формула, что в рейтинге
    // застройки. Резкий скачок при пустом кошельке виден только здесь.
    buildings: {
      castleLevel: Number(user.castleLevel || 1),
      levels: Object.fromEntries(
        Object.entries(user.buildings || {}).map(([id, b]) => [id, Number(b?.level ?? b ?? 0)]),
      ),
      prosperity: (() => {
        try { return calcProsperity(user); } catch { return 0; }
      })(),
      queue: user.constructionQueue || null,
      queue2: user.constructionQueue2 || null,
    },
    // Снаряжение целиком: сколько предметов лежит, что заточено и на каком
    // уровне ковки. Считаем по всему инвентарю, а не только по надетому.
    equipment: {
      inventoryCount: (user.equipmentInventory || []).length,
      instances: Object.keys(user.equipmentInstances || {}).length,
      forgeLevels: { ...(user.forgeLevels || {}) },
      items: (user.equipmentInventory || []).slice(0, GEAR_CAP).map((itemUid) => {
        const roll = user.equipmentRolls?.[itemUid] || null;
        return {
          itemUid,
          sharpenLevel: Number(roll?.sharpen?.level || 0),
          sharpenStat: roll?.sharpen?.label || null,
          sharpenValue: Number(roll?.sharpen?.value || 0),
          forgeLevel: Number(user.forgeLevels?.[itemUid] || 0),
          props: (roll?.props || []).map((pr) => `${pr.label} ${pr.display || pr.value}`),
        };
      }),
    },
    // amulets: уровни печатей кузницы (жалоба «купил печать, золото ушло,
    // осталось Lv.0/10»). Пустой объект при списанном золоте = покупка не
    // сохранилась.
    amulets: { ...(user.amulets || {}) },
    // materials: награды порогов активности падают сюда, а НЕ в сундуки —
    // отсюда жалобы «коробки не появляются».
    materials: { ...(user.materials || {}) },
    // Журнал трат: последние операции с ресурсами. По нему видно, было ли
    // списание за конкретное действие и на какую сумму.
    resourceLog: (user.security?.resourcesLog || []).slice(0, 25).map((e) => ({
      at: e.createdAt,
      action: e.actionType,
      deltas: e.deltas,
      meta: e.meta || null,
      requestId: e.requestId,
    })),
  };
  // Include identity/progression fields only when they actually exist on the profile.
  if (user.lordLevel !== undefined) report.lordLevel = user.lordLevel;
  else if (user.level !== undefined) report.level = user.level;
  if (user.createdAt !== undefined) report.createdAt = user.createdAt;
  if (user.lastUpdate !== undefined) report.lastActive = user.lastUpdate;
  else if (user.updatedAt !== undefined) report.lastActive = user.updatedAt;
  if (user.lifetimeCrystalsPurchased !== undefined) {
    report.purchasedDiamonds = Number(user.lifetimeCrystalsPurchased || 0);
  }
  if (typeof helpers.getVipProgress === 'function') {
    try { report.vip = helpers.getVipProgress(user); } catch { /* leave vip off */ }
  }
  return report;
}

// KV-aware lookup: in serverless the in-memory `users` map is NOT fully populated
// (accounts live in KV, loaded on demand), so `users[id]` alone returns undefined
// for anyone not recently active — which is why the panel "can't find players by id".
async function resolvePlayer(users, storage, rawId) {
  // Trim surrounding whitespace so " guest_100001 " resolves like "guest_100001".
  const id = typeof rawId === 'string' ? rawId.trim() : rawId;
  if (!id) return null;
  if (users[id]) return users[id];
  if (storage && storage.useKv && storage.loadUser) {
    try {
      const fresh = await storage.loadUser(id);
      if (fresh) { users[id] = fresh; return fresh; }
    } catch { /* fall through to not-found */ }
  }
  return null;
}

function registerAdminPlayerRoutes(app, { users, adminAuth, requireRole = null, ROLES = null, adminAudit = null,
  ac, saveDataToDisk, storage, getVipProgress, addHeroToUser, heroTemplates = [], deliverRewardMail = null,
  getWorld = null, persistWorld = null,
  // Разбор мощи героя — приходит из server.js, где живёт боевая математика.
  heroPowerParts = null, heroPower = null,
  // Снимок состояния в том виде, в каком его получает клиент игрока.
  publicState = null }) {
  // Гейт роли: без переданного requireRole ведём себя как раньше (всё владельцу).
  const gate = (role) => (requireRole && ROLES ? requireRole(role) : (_req, _res, next) => next());
  const audit = (req, action, target, meta) => { if (adminAudit) adminAudit.record(req, { action, target, meta }); };
  // List / search players so the admin can discover ids (name/email/id substring).
  // Reads the KV user index in production, falls back to the in-memory map locally.
  /**
   * Таблицы ЗАКРЫВШЕГОСЯ сезона (2.0.21).
   *
   * После сброса живые показатели обнулены, и рейтинги показывают уже новый
   * сезон — узнать, кто победил, стало неоткуда. Но у каждого игрока при сбросе
   * создаётся архив со всем прогрессом: рейтингом арены, очками сезона,
   * зданиями и замком. Этот роут собирает из архивов обе доски на момент
   * закрытия — по ним и раздаются награды.
   *
   * Берём САМЫЙ СВЕЖИЙ архив каждого игрока: их хранится два, и второй — это
   * позапрошлый сезон.
   */
  app.get('/api/admin/season/previous', adminAuth, gate('support'), async (req, res) => {
    // Сборщик общий с раздачей наград (season-previous.js): панель обязана
    // показывать ровно те места, по которым потом уедут призы.
    const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 30));
    const pins = await storage?.loadSeasonPinsBlob?.().catch(() => null);
    /**
     * Замороженный снимок приоритетнее живого пересчёта: после старта беты
     * (и любого массового сброса) архивы игроков переписываются, и пересчёт
     * показал бы уже не тот сезон. Снимок — то, по чему раздаются награды.
     */
    const frozen = await storage?.loadSeasonBoardsBlob?.().catch(() => null);
    if (frozen?.arena || frozen?.building) {
      return res.json({
        source: 'frozen',
        complete: true,
        frozen: true,
        frozenAt: frozen.frozenAt || frozen._savedAt || null,
        frozenReason: frozen.reason || '',
        playersScanned: frozen.playersScanned || 0,
        withArchive: frozen.withArchive || 0,
        fromLiveProfile: frozen.fromLiveProfile || 0,
        previousSeasonId: frozen.previousSeasonId || null,
        pins: { pvp: pins?.pvp || [], prosperity: pins?.prosperity || [] },
        arena: repin(frozen.arena || [], pins?.pvp).slice(0, limit),
        building: repin(frozen.building || [], pins?.prosperity).slice(0, limit),
      });
    }

    const src = await loadAdminUsers(storage, users, 'season.previous');
    const list = Object.values(src?.map || {});
    const boards = buildPreviousSeasonBoards(list, { pins });

    return res.json({
      source: src?.source || 'memory',
      complete: src?.complete !== false,
      frozen: false,
      playersScanned: boards.playersScanned,
      withArchive: boards.withArchive,
      fromLiveProfile: boards.fromLiveProfile,
      previousSeasonId: boards.previousSeasonId,
      pins: { pvp: pins?.pvp || [], prosperity: pins?.prosperity || [] },
      arena: boards.arena.slice(0, limit).map(toPublicRow),
      building: boards.building.slice(0, limit).map(toPublicRow),
    });
  });

  /**
   * Закрепить игрока за местом в таблице закрытия сезона. Порядок мест — то,
   * по чему уходят призы, поэтому ручная правка живёт отдельным списком, а не
   * подкруткой рейтинга в профиле: исторические цифры остаются нетронутыми, а
   * закрепление всегда видно и снимается одним нажатием.
   */
  app.post('/api/admin/season/previous/pin', adminAuth, gate('owner'), async (req, res) => {
    const board = String(req.body?.board || '');
    const userId = String(req.body?.userId || '').trim();
    const remove = !!req.body?.remove;
    if (board !== 'pvp' && board !== 'prosperity') {
      return res.status(400).json({ error: 'Доска только pvp или prosperity', code: 'PIN_BAD_BOARD' });
    }
    if (!userId) return res.status(400).json({ error: 'Не указан игрок', code: 'PIN_NO_USER' });
    if (typeof storage?.saveSeasonPinsBlob !== 'function') {
      return res.status(501).json({ error: 'Хранилище закреплений недоступно', code: 'PIN_NOT_WIRED' });
    }
    // Место, на которое сажаем игрока (2.0.22): не только первое. Пусто/0 —
    // ставим первым, как раньше.
    const place = Math.max(1, Number(req.body?.place) || 1);
    const prev = (await storage.loadSeasonPinsBlob().catch(() => null)) || {};
    // Хранение уже в формате { userId, place }; старые записи-строки нормализуем.
    const existing = (prev[board] || []).map((p) => (typeof p === 'string' ? { userId: p, place: 1 } : p))
      .filter((p) => p && p.userId !== userId);
    const next = { ...prev, [board]: remove ? existing : [...existing, { userId, place }] };
    await storage.saveSeasonPinsBlob(next);
    return res.json({ ok: true, board, userId, place, removed: remove, pins: next[board] });
  });

  app.get('/api/admin/players', adminAuth, async (req, res) => {
    const q = String(req.query.q || '').toLowerCase().trim();
    // Фильтр «все приглашённые конкретного реферера»: поле referredBy есть и в
    // карточке (player-cards.js), и в профиле — скан read-only, пагинация та же.
    const refBy = String(req.query.referredBy || '').trim();
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    const offset = Math.max(0, Number(req.query.offset) || 0);
    // Списку и поиску нужны только id/ник/почта/уровень/мощь/деньги — читаем
    // индекс карточек (~350 Б на игрока) вместо полных профилей (~85 КБ).
    const src = await loadAdminCards(storage, users, 'players.list');
    const all = Object.values(src.map);
    const matches = all.filter((u) => {
      if (refBy) return String(u.referredBy || '') === refBy;
      if (!q) return true;
      const id = String(u.id || '').toLowerCase();
      const name = String(playerRowName(u) || '').toLowerCase();
      const first = String(u.firstName || '').toLowerCase();
      const email = String(u.email || u.emailLower || '').toLowerCase();
      // Также ищем по Telegram-нику (username) — админ часто знает игрока по нему,
      // а в игре firstName может отличаться (напр. «Maksimus» — это username).
      const username = String(u.username || u.usernameLower || '').toLowerCase();
      return id.includes(q) || name.includes(q) || first.includes(q) || email.includes(q) || username.includes(q);
    });
    matches.sort((a, b) => playerRowLastActive(b) - playerRowLastActive(a));
    // Пагинация: страница берётся окном offset..offset+limit по отсортированному
    // совпадению, чтобы панель могла листать базу, а не упираться в первые 200.
    const page = matches.slice(offset, offset + limit);
    const players = page.map((u) => playerListRow(u));
    return res.json({
      total: matches.length,
      shown: players.length,
      offset,
      limit,
      nextOffset: offset + players.length < matches.length ? offset + players.length : null,
      // Сколько всего игроков видит сервер — чтобы сразу было заметно, если
      // индекс KV неполный (раньше админка молча показывала 6 из 100+).
      totalPlayers: all.length,
      source: src.source,
      dataQuality: dataQuality(src),
      players,
    });
  });

  // Кто сколько вложил реальных денег — сводка по никам (топ плательщиков).
  app.get('/api/admin/deposits', adminAuth, async (req, res) => {
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
    const offset = Math.max(0, Number(req.query.offset) || 0);
    // Сводке нужны только суммы и счётчики покупок — они есть в карточке.
    const src = await loadAdminCards(storage, users, 'players.deposits');
    const all = Object.values(src.map);
    const payers = all
      .map((u) => payerRow(u))
      .filter((p) => p.usd > 0 || p.purchases > 0)
      .sort((a, b) => b.usd - a.usd);
    const totalUsd = Math.round(payers.reduce((s, p) => s + p.usd, 0) * 100) / 100;
    const page = payers.slice(offset, offset + limit);
    return res.json({
      totalUsd,
      payersCount: payers.length,
      totalPlayers: all.length,
      offset,
      limit,
      nextOffset: offset + page.length < payers.length ? offset + page.length : null,
      source: src.source,
      dataQuality: dataQuality(src),
      payers: page,
    });
  });

  // Read-only player inspection (KV-aware).
  app.get('/api/admin/players/:userId', adminAuth, async (req, res) => {
    const user = await resolvePlayer(users, storage, req.params.userId);
    if (!user) return res.status(404).json({ error: 'Игрок не найден' });
    return res.json(playerReport(user, { getVipProgress, heroPowerParts, heroPower }));
  });

  /**
   * ПРОСМОТР ГЛАЗАМИ ИГРОКА — только чтение.
   *
   * Отдаёт ровно тот снимок, который клиент получает у себя (publicState), но
   * добытый по админ-сессии и без единой мутации: ни энергии, ни пассивного
   * дохода, ни автосбора стройки. Поэтому «посмотреть аккаунт» не может ни
   * сломать чужой профиль, ни оставить в его журнале действий чужой след.
   *
   * Полноценного входа в аккаунт здесь НЕТ намеренно: любое действие уходило бы
   * в профиль игрока и выглядело бы в аудите как его собственное.
   */
  app.get('/api/admin/players/:userId/view', adminAuth, gate('support'), async (req, res) => {
    if (typeof publicState !== 'function') {
      return res.status(501).json({ error: 'Просмотр не подключён на сервере', code: 'VIEW_NOT_WIRED' });
    }
    const user = await resolvePlayer(users, storage, req.params.userId);
    if (!user) return res.status(404).json({ error: 'Игрок не найден' });
    let snapshot;
    try {
      // Снимок делаем с КОПИИ: publicState умеет дозаполнять поля профиля
      // (нормализация экипировки, дефолты), и на живом объекте это была бы
      // тихая запись в чужой аккаунт из read-only ручки.
      snapshot = publicState(JSON.parse(JSON.stringify(user)));
    } catch (e) {
      return res.status(500).json({ error: `Снимок не собрался: ${e.message}`, code: 'VIEW_SNAPSHOT_FAILED' });
    }
    /**
     * Почта в снимок входит отдельно: она живёт своей ручкой (/api/mail/<id>),
     * а в режиме просмотра личные запросы в сеть не уходят — без этого раздел
     * «Вестник» оставался пустым, и переписку игрока посмотреть было нельзя.
     */
    let mail = null;
    try {
      const { publicMailbox, publicMailSummary } = require('./mail-system');
      mail = { messages: publicMailbox(user), summary: publicMailSummary(user) };
    } catch { mail = null; }
    audit(req, 'player.view', req.params.userId, {});
    return res.json({
      ok: true, readOnly: true, userId: user.id, lordName: displayLordName(user),
      state: snapshot, mail,
    });
  });

  /**
   * Снять дубли призов конкурса «Кровавый Призыв».
   *
   * Из-за двух ошибок (см. contest-prize-once.test.js) победителям приходило по
   * письму на каждый холодный старт. Здесь оставляем САМОЕ СТАРОЕ письмо
   * конкурса на игрока, лишние НЕЗАБРАННЫЕ удаляем. Уже забранные не трогаем:
   * кристаллы по ним начислены, и снос письма ничего не вернёт — такие случаи
   * попадают в отчёт, чтобы решение принимал владелец, а не скрипт.
   *
   * `dryRun` (по умолчанию) ничего не меняет — только считает.
   */
  app.post('/api/admin/contest/dedupe', adminAuth, gate('owner'), async (req, res) => {
    const dryRun = req.body?.dryRun !== false;
    const src = await loadAdminUsers(storage, users, 'contest.dedupe');
    if (src?.complete === false) {
      return res.status(503).json({
        error: 'База прочиталась не полностью — чистка отменена',
        code: 'DEDUPE_SOURCE_INCOMPLETE',
      });
    }
    const list = Object.values(src?.map || {});
    const touched = [];
    let removed = 0;
    let claimedExtra = 0;
    let claimedCrystals = 0;

    for (const u of list) {
      if (!u?.id || !Array.isArray(u.mailbox)) continue;
      const prizes = u.mailbox.filter((m) => m?.source === 'contest');
      if (prizes.length < 2) continue;
      // Старейшее письмо — то, что игрок и должен был получить.
      const sorted = [...prizes].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      const keep = sorted[0];
      const extras = sorted.slice(1);
      const claimed = extras.filter((m) => m.claimedAt);
      const unclaimed = extras.filter((m) => !m.claimedAt);
      claimedExtra += claimed.length;
      claimedCrystals += claimed.reduce((sum, m) => sum + (Number(m.rewards?.crystals) || 0), 0);
      touched.push({
        userId: u.id,
        lordName: displayLordName(u),
        prizes: prizes.length,
        removing: unclaimed.length,
        alreadyClaimed: claimed.length,
        claimedCrystals: claimed.reduce((sum, m) => sum + (Number(m.rewards?.crystals) || 0), 0),
      });
      if (dryRun) continue;
      const drop = new Set(unclaimed.map((m) => m.id));
      u.mailbox = u.mailbox.filter((m) => !drop.has(m.id));
      removed += unclaimed.length;
      users[u.id] = u; // saveDataToDisk сохраняет объекты из общей карты
      void keep;
    }

    if (!dryRun && touched.length) {
      await saveDataToDisk(...touched.map((t) => t.userId));
      audit(req, 'contest.dedupe', null, { players: touched.length, removed });
    }
    return res.json({
      ok: true, dryRun, players: touched.length, removed,
      claimedExtra, claimedCrystals,
      details: touched.slice(0, 50),
    });
  });

  // Delete ONE account by id (KV keys + index + username index + in-memory).
  app.delete('/api/admin/players/:userId', adminAuth, gate('owner'), async (req, res) => {
    const id = req.params.userId;
    const user = await resolvePlayer(users, storage, id);
    const usernameLower = user && user.usernameLower;
    if (users[id]) delete users[id];
    try {
      if (storage && storage.deleteUser) await storage.deleteUser(id, { usernameLower });
    } catch (e) {
      return res.status(500).json({ error: e.message });
    }
    saveDataToDisk();
    audit(req, 'player.delete', id, {});
    return res.json({ ok: true, deleted: id });
  });

  // Wipe ALL accounts — guarded by an explicit confirmation phrase.
  app.post('/api/admin/players/wipe-all', adminAuth, gate('owner'), async (req, res) => {
    if ((req.body && req.body.confirm) !== 'WIPE ALL ACCOUNTS') {
      return res.status(400).json({
        error: 'confirm required',
        hint: 'send { "confirm": "WIPE ALL ACCOUNTS" }',
      });
    }
    const count = Object.keys(users).length;
    for (const k of Object.keys(users)) delete users[k];
    try {
      if (storage && storage.deleteAllUsers) await storage.deleteAllUsers();
    } catch (e) {
      return res.status(500).json({ error: e.message });
    }
    saveDataToDisk();
    audit(req, 'players.wipe_all', null, { wiped: count });
    return res.json({ ok: true, wiped: count });
  });

  // LIVE season reset for ALL players — irreversible mass op (per-user archive is
  // created by resetUserForGameSeason so progress is restorable). Guarded by an
  // explicit confirm phrase like wipe-all. Heavy in serverless; fine for a small base.
  /**
   * Повторить раздачу призов «Кровавого Призыва» (2.0.21).
   *
   * Нужен, когда раздача уже помечена выполненной, а призы игрокам не дошли —
   * например, если она отработала на инстансе с недогруженной базой и нашла
   * ноль победителей. Сбрасываем отметку цикла: следующий запуск сервера
   * раздаст заново. Повторной выдачи не будет — у каждого игрока стоит своя
   * отметка contestPrizeCycle, и уже получившие приз пропускаются.
   */
  app.post('/api/admin/contest/redistribute', adminAuth, gate('owner'), async (req, res) => {
    if (!storage?.loadMaintenanceBlob || !storage?.saveMaintenanceBlob) {
      return res.status(500).json({ error: 'Хранилище недоступно' });
    }
    const blob = (await storage.loadMaintenanceBlob().catch(() => null)) || {};
    const before = Number.isFinite(blob.contestLastMonth) ? blob.contestLastMonth : null;
    delete blob.contestLastMonth;
    await storage.saveMaintenanceBlob(blob);
    audit(req, 'contest.redistribute', null, { clearedCycle: before });
    return res.json({
      ok: true,
      clearedCycle: before,
      note: 'Отметка снята. Раздача повторится при следующем запуске сервера; уже получившие приз пропускаются.',
    });
  });


  app.post('/api/admin/season/reset', adminAuth, gate('owner'), async (req, res) => {
    if ((req.body && req.body.confirm) !== 'RESET SEASON FULL WIPE') {
      return res.status(400).json({ error: 'confirm required', hint: 'send { "confirm": "RESET SEASON FULL WIPE" }' });
    }
    const r = await massResetProfiles(storage, users, resetUserForGameSeason, 'players.massOp');
    // Локальный режим пишет одним файлом — в KV профили уже сохранены поштучно.
    if (!storage?.useKv) await saveDataToDisk(...r.done);
    audit(req, 'season.reset', null, {
      reset: r.done.length, failed: r.failed.length, snapshotComplete: r.snapshotComplete,
    });
    return res.json({
      ok: true,
      reset: r.done.length,
      failed: r.failed.length,
      // Честно показываем, кого не удалось сбросить и почему: раньше ответ был
      // бодрым «ok» независимо от того, дошла запись до хранилища или нет.
      failures: r.failed.slice(0, 20),
      loaded: r.loaded,
      snapshotComplete: r.snapshotComplete,
    });
  });

  // ── СТАРТ БЕТА-ТЕСТА ──────────────────────────────────────────────────────
  // Кнопка в админке: начинает 30-дневную бету «сейчас» (сезон gs с этой даты,
  // Season Pass → День 1/30) и сбрасывает ВСЕМ игрокам рейтинг + мягкие ресурсы,
  // сохраняя всё остальное (герои, здания, прокачка, кристаллы, покупки).
  // Старт персистится в maintenance-блоб (betaStartAt) и подхватывается на бусте.
  app.post('/api/admin/beta/start', adminAuth, gate('owner'), async (req, res) => {
    if ((req.body && req.body.confirm) !== 'START BETA TEST') {
      return res.status(400).json({ error: 'confirm required', hint: 'send { "confirm": "START BETA TEST" }' });
    }
    const now = Date.now();
    /**
     * СНАЧАЛА замораживаем таблицы закрытившегося сезона, потом сбрасываем.
     *
     * Полный вайп кладёт свежий архив поверх старого, а профили ещё не
     * тронутых игроков обнуляет — оба источника таблицы «до» исчезают
     * безвозвратно. Заморозка до сброса и есть ответ на вопрос владельца
     * «старые рейтинги не пропадут?»: они переезжают в отдельный ключ KV.
     * Уже замороженный снимок не перезаписываем — он старше и ценнее.
     */
    try {
      if (typeof storage?.saveSeasonBoardsBlob === 'function') {
        const already = await storage.loadSeasonBoardsBlob?.().catch(() => null);
        if (!already?.arena && !already?.building) {
          const snapSrc = await loadAdminUsers(storage, users, 'season.freeze');
          const snapshot = buildPreviousSeasonBoards(Object.values(snapSrc?.map || {}));
          await storage.saveSeasonBoardsBlob(freezeBoards(snapshot, { frozenAt: now, reason: 'beta.start' }));
          console.log(`🧊 Таблицы сезона заморожены: арена ${snapshot.arena.length}, стройка ${snapshot.building.length}`);
        }
      }
    } catch (e) {
      console.error('⚠️  freeze season boards:', e.message);
    }
    setGameSeasonEpoch(now);
    // Персист старта беты в maintenance-блоб.
    try {
      if (storage && storage.loadMaintenanceBlob && storage.saveMaintenanceBlob) {
        const blob = (await storage.loadMaintenanceBlob().catch(() => null)) || {};
        blob.betaStartAt = now;
        await storage.saveMaintenanceBlob(blob);
      }
    } catch (e) {
      console.error('⚠️  beta/start persist:', e.message);
    }
    // Сброс всех профилей — ПОЛНЫЙ (resetUserForBeta зовёт вайп сезона):
    // здания, герои, навыки, экспертиза, снаряжение, ковка, башня и данж.
    const r = await massResetProfiles(storage, users, resetUserForBeta, 'players.massOp');
    if (!storage?.useKv) await saveDataToDisk(...r.done);
    audit(req, 'beta.start', null, {
      reset: r.done.length, failed: r.failed.length, snapshotComplete: r.snapshotComplete,
    });
    return res.json({
      ok: true,
      betaStartAt: now,
      reset: r.done.length,
      failed: r.failed.length,
      failures: r.failed.slice(0, 20),
      loaded: r.loaded,
      snapshotComplete: r.snapshotComplete,
    });
  });

  /**
   * Заморозить таблицы закрытия вручную — на случай, когда сброс делают не
   * кнопкой беты. `release: true` снимает заморозку и возвращает живой пересчёт.
   */
  app.post('/api/admin/season/previous/freeze', adminAuth, gate('owner'), async (req, res) => {
    if (typeof storage?.saveSeasonBoardsBlob !== 'function') {
      return res.status(501).json({ error: 'Хранилище снимков недоступно', code: 'FREEZE_NOT_WIRED' });
    }
    if (req.body?.release) {
      await storage.saveSeasonBoardsBlob({});
      return res.json({ ok: true, frozen: false });
    }
    const src = await loadAdminUsers(storage, users, 'season.freeze');
    if (src?.complete === false) {
      return res.status(503).json({
        error: 'База прочиталась не полностью — заморозка отменена, иначе снимок будет с дырами',
        code: 'FREEZE_SOURCE_INCOMPLETE',
      });
    }
    const boards = buildPreviousSeasonBoards(Object.values(src?.map || {}));
    const now = Date.now();
    await storage.saveSeasonBoardsBlob(freezeBoards(boards, { frozenAt: now, reason: 'manual' }));
    audit(req, 'season.freeze', null, { arena: boards.arena.length, building: boards.building.length });
    return res.json({
      ok: true, frozen: true, frozenAt: now,
      arena: boards.arena.length, building: boards.building.length,
      previousSeasonId: boards.previousSeasonId,
    });
  });

  // Grant / adjust resources through the audited resource ledger.
  app.post('/api/admin/players/:userId/grant', adminAuth, gate('support'), async (req, res) => {
    const user = await resolvePlayer(users, storage, req.params.userId);
    if (!user) return res.status(404).json({ error: 'Игрок не найден' });

    const body = req.body || {};
    const resources = body.resources;
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';

    if (!reason) return res.status(400).json({ error: 'reason обязателен' });
    // 2.0.20: выдача может состоять из ОДНИХ материалов — тогда resources
    // законно отсутствует. Проверка «хоть что-то указано» ниже, после разбора
    // обоих блоков; иначе роут отвергал бы корректный запрос с материалами.
    const hasResources = resources && typeof resources === 'object' && !Array.isArray(resources);
    if (!hasResources && !(body.materials && typeof body.materials === 'object')) {
      return res.status(400).json({ error: 'Укажите resources или materials' });
    }

    const deltas = {};
    for (const key of (hasResources ? GRANT_KEYS : [])) {
      if (!(key in resources)) continue; // ignore keys not provided
      const value = Number(resources[key]);
      if (!Number.isFinite(value)) {
        return res.status(400).json({ error: `Некорректное значение для ${key}` });
      }
      if (Math.abs(value) > MAX_DELTA) {
        return res.status(400).json({ error: `Значение ${key} превышает допустимый предел` });
      }
      deltas[key] = value;
    }
    // Материалы: свой список ключей и свой предел, начисление — через addMaterial.
    const materials = (body.materials && typeof body.materials === 'object' && !Array.isArray(body.materials))
      ? body.materials : {};
    const materialDeltas = {};
    for (const [key, raw] of Object.entries(materials)) {
      if (!MATERIAL_KEYS.includes(key)) continue;      // неизвестные молча игнорируем, как и ресурсы
      const value = Number(raw);
      if (!Number.isFinite(value)) {
        return res.status(400).json({ error: `Некорректное значение для материала ${key}` });
      }
      if (Math.abs(value) > MATERIAL_MAX_DELTA) {
        return res.status(400).json({ error: `Значение ${key} превышает допустимый предел` });
      }
      if (value !== 0) materialDeltas[key] = value;
    }

    // Unknown keys are silently ignored; require at least one recognized delta.
    if (Object.keys(deltas).length === 0 && Object.keys(materialDeltas).length === 0) {
      return res.status(400).json({ error: 'Не указано ни одного допустимого ресурса или материала' });
    }

    // bloodRubies is NOT tracked by the resource ledger — it lives at the top
    // level and is mutated via addBloodRubies. Split it out so the grant actually
    // applies, while still routing the ledger-tracked keys through applyResourceChange.
    const { bloodRubies, ...ledgerDeltas } = deltas;
    // 1.5.8: ПОЛОЖИТЕЛЬНЫЕ награды администрации приходят игроку письмом с кнопкой
    // «Забрать» (причина = источник, чтобы игрок понимал, откуда награда). Списания
    // (отрицательные дельты) и рубины применяются напрямую.
    const mailRewards = {};
    const directDeltas = {};
    for (const [k, v] of Object.entries(ledgerDeltas)) {
      if (v > 0 && deliverRewardMail) mailRewards[k] = v;
      else directDeltas[k] = v;
    }
    if (Object.keys(directDeltas).length > 0) {
      ac.applyResourceChange(user, directDeltas, {
        actionType: 'admin_grant',
        requestId: ac.makeRequestId(),
        meta: { adminReason: reason },
      });
    }
    if (typeof bloodRubies === 'number' && bloodRubies !== 0) {
      addBloodRubies(user, bloodRubies, `admin_grant:${reason}`);
      user.bloodRubies = Math.max(0, Number(user.bloodRubies) || 0);
    }
    // 1.9.71: письмо-награда ограничено REWARD_LIMITS (алмазы 10 000, карты
    // призыва 100), а выдать админка разрешает до 10 млн. Раньше превышение
    // роняло deliverRewardMail исключением — роут отвечал 500, и игрок не
    // получал НИЧЕГО. Теперь крупная награда режется на письма, а остаток и
    // любой сбой доставки начисляются напрямую: выдача не теряется никогда.
    let mailed = 0;
    const fallbackDeltas = {};
    if (Object.keys(mailRewards).length > 0) {
      const { mails, leftover } = splitRewardsIntoMails(mailRewards);
      for (const [k, v] of Object.entries(leftover)) fallbackDeltas[k] = (fallbackDeltas[k] || 0) + v;
      for (const rewards of mails) {
        try {
          if (deliverRewardMail(user, {
            title: 'Награда от администрации',
            body: reason || 'Вам начислена награда.',
            rewards,
            source: 'admin',
          })) mailed += 1;
          else for (const [k, v] of Object.entries(rewards)) fallbackDeltas[k] = (fallbackDeltas[k] || 0) + v;
        } catch {
          for (const [k, v] of Object.entries(rewards)) fallbackDeltas[k] = (fallbackDeltas[k] || 0) + v;
        }
      }
    }
    if (Object.keys(fallbackDeltas).length > 0) {
      ac.applyResourceChange(user, fallbackDeltas, {
        actionType: 'admin_grant',
        requestId: ac.makeRequestId(),
        meta: { adminReason: reason, viaMailFallback: true },
      });
    }
    // Материалы (2.0.21, заказ владельца «отправленные материалы должны быть
    // отправлены через почту»): выдача приходит письмом с кнопкой «Забрать» —
    // тем же путём, что и ресурсы. Раньше они падали в профиль молча, и игрок не
    // узнавал о выдаче вовсе: ни уведомления, ни причины, ни следа.
    //
    // Списания (отрицательные значения) применяются напрямую — письмом ничего
    // отнять нельзя. Прямо начисляется и то, что не удалось доставить письмом:
    // выдача не должна теряться из-за сбоя почты.
    const materialsApplied = {};
    const materialsMailed = {};
    const materialsDirect = {};
    for (const [key, value] of Object.entries(materialDeltas)) {
      if (value > 0 && deliverRewardMail) materialsMailed[key] = value;
      else materialsDirect[key] = value;
    }
    let materialMails = 0;
    if (Object.keys(materialsMailed).length > 0) {
      try {
        if (deliverRewardMail(user, {
          title: 'Материалы от администрации',
          body: reason || 'Вам отправлены материалы.',
          materials: materialsMailed,
          source: 'admin',
        })) materialMails += 1;
        else Object.assign(materialsDirect, materialsMailed);
      } catch {
        Object.assign(materialsDirect, materialsMailed);
      }
    }
    if (Object.keys(materialsDirect).length > 0) {
      ensureUserMaterials(user);
      for (const [key, value] of Object.entries(materialsDirect)) {
        const before = Number(user.materials[key]) || 0;
        user.materials[key] = Math.max(0, before + value);
        materialsApplied[key] = user.materials[key] - before;
      }
    }

    saveDataToDisk(user.id);

    audit(req, 'player.grant', user.id, {
      applied: deltas,
      materials: { mailed: materialsMailed, direct: materialsApplied },
      reason,
      mailed: mailed + materialMails,
      direct: fallbackDeltas,
    });
    return res.json({
      ok: true,
      resources: resourceSnapshot(user),
      applied: deltas,
      mailed: mailed + materialMails > 0,
      mailCount: mailed + materialMails,
      grantedDirectly: fallbackDeltas,
      // Что ушло письмом, а что легло напрямую — админ должен видеть разницу:
      // письмо игрок ещё должен забрать, прямое начисление уже в профиле.
      materialsMailed,
      materialsGrantedDirectly: materialsApplied,
    });
  });

  // Правка email игрока (опечатка при регистрации / потерянный доступ).
  // { email, reason } — индекс обновляется сразу: старый ключ удаляем, новый
  // ставим только если он свободен (чужой аккаунт не отбираем). Новый адрес
  // помечается неверифицированным — игрок подтверждает его кодом.
  app.post('/api/admin/players/:userId/email', adminAuth, gate('support'), async (req, res) => {
    const user = await resolvePlayer(users, storage, req.params.userId);
    if (!user) return res.status(404).json({ error: 'Игрок не найден' });
    const body = req.body || {};
    const email = String(body.email || '').trim().toLowerCase();
    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 300) : '';
    if (!reason) return res.status(400).json({ error: 'reason обязателен' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return res.status(400).json({ error: 'Некорректный email' });
    }
    // Уникальность: KV-индекс + скан памяти — email чужого аккаунта не отдаём.
    if (storage?.useKv && typeof storage.getUserIdByEmail === 'function') {
      try {
        const ownerId = await storage.getUserIdByEmail(email);
        if (ownerId && ownerId !== user.id) {
          return res.status(409).json({ error: 'Email занят другим аккаунтом', code: 'EMAIL_TAKEN', ownerId });
        }
      } catch { /* индекс недоступен — добираем сканом памяти */ }
    }
    for (const [id, u] of Object.entries(users)) {
      if (u && u.emailLower === email && id !== user.id) {
        return res.status(409).json({ error: 'Email занят другим аккаунтом', code: 'EMAIL_TAKEN', ownerId: id });
      }
    }
    const oldEmail = user.emailLower || user.email || null;
    if (oldEmail === email) {
      return res.json({ ok: true, unchanged: true, userId: user.id, email });
    }
    user.email = email;
    user.emailLower = email;
    // Новый адрес ещё не подтверждён — игрок верифицирует его кодом
    // (request-reset/verify). Иначе админская правка обходила бы подтверждение
    // владения ящиком.
    user.emailVerified = false;
    if (storage?.useKv) {
      if (oldEmail && typeof storage.deleteEmailIndex === 'function') {
        try { await storage.deleteEmailIndex(oldEmail); } catch (e) { console.error('⚠️  deleteEmailIndex:', e.message); }
      }
      if (typeof storage.setEmailIndex === 'function') {
        try { await storage.setEmailIndex(email, user.id); } catch (e) { console.error('⚠️  setEmailIndex:', e.message); }
      }
    }
    saveDataToDisk(user.id);
    audit(req, 'player.email', user.id, { oldEmail, newEmail: email, reason });
    return res.json({ ok: true, userId: user.id, oldEmail, email, emailVerified: false });
  });

  // Заблокировать / разблокировать аккаунт. { banned, hours?, reason }
  // hours отсутствует / 0 → перманентная блокировка; hours>0 → временная.
  // Полный бан рубит ВСЕ действия игрока (через isSoftLocked).
  app.post('/api/admin/players/:userId/ban', adminAuth, gate('support'), async (req, res) => {
    const user = await resolvePlayer(users, storage, req.params.userId);
    if (!user) return res.status(404).json({ error: 'Игрок не найден' });
    const body = req.body || {};
    const banned = !!body.banned;
    const hours = body.hours != null ? Math.max(0, Math.min(24 * 3650, Number(body.hours) || 0)) : null;
    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 300) : '';
    if (banned && !reason) return res.status(400).json({ error: 'reason обязателен при блокировке' });
    const status = setAdminBan(user, { banned, hours, reason });
    saveDataToDisk(user.id);
    audit(req, 'player.ban', req.params.userId, { ban: status });
    return res.json({ ok: true, ban: status });
  });

  /**
   * Выдать героев игроку. { rarity?, heroIds?: [...], copies?, allowDuplicates? }
   *
   * По умолчанию — все легендарки, уже имеющихся пропускаем.
   *
   * 2.0.20 (заказ владельца: «возможность отправить героев различных, а не всех
   * сразу, и возможность дублировать их»):
   *   heroIds        — выдать поимённо выбранных, а не всю редкость целиком;
   *   allowDuplicates — не пропускать уже имеющихся (нужно для проверки звёзд:
   *                     второй экземпляр героя идёт в прокачку звёзд);
   *   copies         — сколько экземпляров каждого выдать (1…10).
   */
  /**
   * Что игрок сделал по мировому боссу сегодня (2.0.20).
   *
   * Повод: Estelar (10000253) сообщил, что утренняя атака около 6:00 UTC не
   * появилась. Отличить «атака не дошла» от «дошла, но экран показал старый
   * снимок» на глаз нельзя — нужен взгляд в хранилище. Роут показывает по
   * игроку: потраченные попытки в каждом окне, записанный урон и место в
   * рейтинге за текущие и прошлые сутки.
   */
  app.get('/api/admin/players/:userId/world-boss', adminAuth, gate('support'), async (req, res) => {
    const user = await resolvePlayer(users, storage, req.params.userId);
    if (!user) return res.status(404).json({ error: 'Игрок не найден' });

    const wb = require('./world-boss');
    const world = (typeof getWorld === 'function' ? getWorld() : null) || {};
    const now = Date.now();
    const win = wb.windowState(now);

    const sliceOf = (state) => (state ? {
      date: state.date,
      closed: !!state.closed,
      attacksByWindow: state.attacks?.[user.id] || {},
      damage: state.damage?.[user.id] || 0,
      best: state.best?.[user.id] || 0,
      rank: wb.rankOf(state, user.id) || null,
      rankClaimed: !!state.rankClaimed?.[user.id],
    } : null);

    return res.json({
      userId: user.id,
      now,
      window: { activeIndex: win.activeIndex, msLeft: win.msLeft, msUntilNext: win.msUntilNext },
      attacksLeft: wb.attacksLeft ? wb.attacksLeft(world.current, user.id, now) : null,
      today: sliceOf(world.current),
      yesterday: sliceOf(world.previous),
    });
  });

  /**
   * Дописать игроку урон по мировому боссу (2.0.20).
   *
   * Повод: Estelar (10000253) потерял утреннюю атаку — урон не попал ни в его
   * счёт, ни в рейтинг. Руками это не поправить: урон лежит в состоянии мира,
   * а не в профиле игрока, и рядом с ним живут «лучший удар» и место в
   * рейтинге, которые обязаны сойтись между собой.
   *
   * Роут добавляет урон к текущим суткам тем же путём, что и обычная атака
   * (applyDamage), поэтому рейтинг и личный рекорд пересчитываются сами.
   * Попытку по желанию тоже возвращаем — если игрок потерял и её.
   */
  app.post('/api/admin/players/:userId/world-boss/damage', adminAuth, gate('support'), async (req, res) => {
    const user = await resolvePlayer(users, storage, req.params.userId);
    if (!user) return res.status(404).json({ error: 'Игрок не найден' });
    if (typeof getWorld !== 'function') {
      return res.status(500).json({ error: 'Состояние мира недоступно', code: 'WORLD_UNAVAILABLE' });
    }

    const body = req.body || {};
    const damage = Math.max(0, Math.floor(Number(body.damage) || 0));
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (!reason) return res.status(400).json({ error: 'reason обязателен' });
    if (!damage) return res.status(400).json({ error: 'damage должен быть больше нуля' });

    const wb = require('./world-boss');
    const world = getWorld() || {};
    const state = world.current;
    if (!state) return res.status(400).json({ error: 'Босса сейчас нет', code: 'NO_BOSS' });
    if (state.closed) {
      return res.status(400).json({ error: 'Сутки уже закрыты — урон в них не дописать', code: 'DAY_CLOSED' });
    }

    const before = state.damage?.[user.id] || 0;
    const dealt = wb.applyDamage(state, user.id, damage, Date.now());

    // Возврат попытки: только если админ попросил и в текущем окне что-то
    // потрачено — иначе счётчик уйдёт в минус.
    let attackRestored = false;
    if (body.restoreAttack === true) {
      const { activeIndex } = wb.windowState(Date.now());
      const spent = state.attacks?.[user.id]?.[activeIndex] || 0;
      if (activeIndex >= 0 && spent > 0) {
        state.attacks[user.id][activeIndex] = spent - 1;
        attackRestored = true;
      }
    }

    if (typeof persistWorld === 'function') await persistWorld();
    audit(req, 'player.world_boss_damage', user.id, { damage, dealt, before, attackRestored, reason });
    return res.json({
      ok: true,
      before,
      added: dealt,
      total: state.damage?.[user.id] || 0,
      rank: wb.rankOf(state, user.id) || null,
      attackRestored,
    });
  });

  /**
   * Восстановить уровень заточки предмета (2.0.20).
   *
   * Повод: игрок @nobrakes потерял уровни ковки вместе с потраченными ядрами —
   * профиль читался из памяти инстанса и отдавал снимок ДО заточки (починено в
   * той же версии). Материалы админка выдаёт, а уровень ковки вернуть было
   * нечем: он живёт в user.forgeLevels по uid ЭКЗЕМПЛЯРА, руками туда не влезть.
   *
   * Роут ставит уровень напрямую и, если попросят, доначисляет закалочные ядра
   * за потраченные попытки — по той же таблице цен, что и сама заточка, чтобы
   * компенсация считалась не на глаз.
   */
  app.post('/api/admin/players/:userId/forge-level', adminAuth, gate('support'), async (req, res) => {
    const user = await resolvePlayer(users, storage, req.params.userId);
    if (!user) return res.status(404).json({ error: 'Игрок не найден' });

    const body = req.body || {};
    const itemId = String(body.itemId || '');
    const level = Math.max(0, Math.min(gearForging.MAX_FORGE_LEVEL, Math.floor(Number(body.level) || 0)));
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (!reason) return res.status(400).json({ error: 'reason обязателен' });
    if (!itemId) return res.status(400).json({ error: 'itemId обязателен' });
    if (!(user.equipmentInventory || []).includes(itemId)) {
      return res.status(400).json({ error: 'Этого предмета у игрока нет', code: 'ITEM_NOT_OWNED' });
    }

    user.forgeLevels = user.forgeLevels || {};
    const before = Math.max(0, Math.floor(user.forgeLevels[itemId] || 0));
    user.forgeLevels[itemId] = level;

    // Компенсация ядер за путь от before до level — ровно те же цены, что берёт
    // сама заточка. Считаем только если админ попросил: иногда уровень
    // восстанавливают без возврата, потому что материалы уже вернули.
    let coresGranted = 0;
    if (body.refundCores === true && level > before) {
      ensureUserMaterials(user);
      const rarity = String(body.rarity || 'rare');
      for (let lvl = before; lvl < level; lvl += 1) {
        coresGranted += gearForging.forgeCost(lvl, rarity).materials[gearForging.TEMPER_MATERIAL] || 0;
      }
      user.materials[gearForging.TEMPER_MATERIAL] =
        (user.materials[gearForging.TEMPER_MATERIAL] || 0) + coresGranted;
    }

    saveDataToDisk(user.id);
    audit(req, 'player.forge_level', user.id, { itemId, before, level, coresGranted, reason });
    return res.json({ ok: true, itemId, before, level, coresGranted });
  });

  app.post('/api/admin/players/:userId/grant-heroes', adminAuth, gate('support'), async (req, res) => {
    if (typeof addHeroToUser !== 'function') {
      return res.status(500).json({ error: 'grant-heroes недоступен' });
    }
    const user = await resolvePlayer(users, storage, req.params.userId);
    if (!user) return res.status(404).json({ error: 'Игрок не найден' });
    if (!Array.isArray(user.heroes)) user.heroes = [];

    const body = req.body || {};
    const rarity = typeof body.rarity === 'string' ? body.rarity : 'legendary';
    const wantIds = Array.isArray(body.heroIds) && body.heroIds.length
      ? body.heroIds.map(String) : null;
    const allowDuplicates = body.allowDuplicates === true;
    // Потолок в десять экземпляров — не формальность: каждый герой это запись в
    // профиле, и «выдать 500 копий» превратило бы отладочную кнопку в способ
    // раздуть сохранение до неподъёмного.
    const copies = Math.max(1, Math.min(10, Math.floor(Number(body.copies) || 1)));

    let pool = heroTemplates;
    if (wantIds) {
      // Порядок задаёт админ, а не каталог: выдаём ровно в том порядке, как выбрали.
      pool = wantIds.map((id) => heroTemplates.find((x) => String(x.id) === id)).filter(Boolean);
    } else {
      pool = pool.filter((x) => (x.rarity || 'common') === rarity);
    }
    if (!pool.length) {
      return res.status(400).json({ error: 'Не нашлось ни одного героя по запросу', code: 'HEROES_EMPTY' });
    }

    const owned = new Set(user.heroes.map((h) => h.templateId));
    const granted = [];
    const skipped = [];
    for (const tpl of pool) {
      for (let i = 0; i < copies; i += 1) {
        if (owned.has(tpl.id) && !allowDuplicates) { skipped.push(tpl.id); break; }
        try {
          addHeroToUser(user, tpl);
          owned.add(tpl.id);
          granted.push({ id: tpl.id, name: tpl.name });
        } catch (e) {
          skipped.push(tpl.id);
          break;
        }
      }
    }
    saveDataToDisk(user.id);
    audit(req, 'player.grant_heroes', user.id, {
      count: granted.length,
      rarity: wantIds ? null : rarity,
      heroIds: wantIds,
      copies,
      allowDuplicates,
    });
    return res.json({
      ok: true,
      rarity: wantIds ? null : rarity,
      copies,
      allowDuplicates,
      grantedCount: granted.length,
      granted,
      skipped,
      heroesTotal: user.heroes.length,
    });
  });

  app.get('/api/admin/hero-snapshot', adminAuth, gate('owner'), async (_req, res) => {
    const src = await loadAdminUsers(storage, users, 'hero-snapshot');
    const map = src.map || src;
    const snapshot = {};
    let totalHeroes = 0;
    for (const [userId, user] of Object.entries(map)) {
      const heroes = Array.isArray(user.heroes) ? user.heroes : [];
      if (!heroes.length) continue;
      snapshot[userId] = {
        lordName: displayLordName(user),
        battleTeam: Array.isArray(user.battleTeam) ? [...user.battleTeam] : [],
        activeSquad: Array.isArray(user.activeSquad) ? [...user.activeSquad] : [],
        squads: Array.isArray(user.squads) ? JSON.parse(JSON.stringify(user.squads)) : [],
        activeHeroId: user.activeHeroId || null,
        lordAvatarTemplateId: user.lordAvatarTemplateId || null,
        heroShards: { ...(user.heroShards || {}) },
        heroDust: Number(user.heroDust || 0),
        equipped: user.equipped ? JSON.parse(JSON.stringify(user.equipped)) : {},
        heroes: heroes.map((h) => ({
          uid: h.uid,
          templateId: h.templateId,
          name: h.name,
          rarity: h.rarity,
          tier: h.tier,
          element: h.element || null,
          level: h.level,
          stars: h.stars,
          maxStars: h.maxStars,
          hp: h.hp,
          base: h.base ? { ...h.base } : null,
          expertise: h.expertise ? { ...h.expertise } : {},
          statLevels: h.statLevels ? { ...h.statLevels } : {},
          skills: (h.skills || []).map((s) => ({
            slot: s.slot,
            name: s.name,
            level: Number(s.level || 0),
            unlockLevel: s.unlockLevel,
            damagePct: s.damagePct,
            healPct: s.healPct,
            cooldown: s.cooldown,
            durationTurns: s.durationTurns,
            behavior: s.behavior ? { ...s.behavior } : {},
          })),
          gear: h.gear ? { ...h.gear } : {},
          skillCrystalsSpent: Number(h.skillCrystalsSpent || 0),
        })),
      };
      totalHeroes += heroes.length;
    }
    res.json({
      ok: true,
      snapshotAt: new Date().toISOString(),
      playersWithHeroes: Object.keys(snapshot).length,
      totalHeroes,
      source: src.source || 'memory',
      snapshot,
    });
  });
}

module.exports = { registerAdminPlayerRoutes, playerReport, resourceSnapshot };
