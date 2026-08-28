/**
 * Админ-разделы: альянсы и сегменты игроков.
 *
 * Альянсы: войны запустили, а инструментов модерации не было — нельзя было
 * посмотреть состав, казну и активные войны, распустить мёртвый клан или
 * передать лидерство ушедшему магистру.
 *
 * Сегменты: рассылка умела только «все / активные 30 дней / список ID».
 * Здесь — готовые выборки (киты, спящие, новички, по прогрессу), чтобы писать
 * адресно и не спамить всю базу.
 *
 * Модуль ТОЛЬКО ЧИТАЕТ игровую модель альянсов (backend/alliance.js) и меняет
 * поля напрямую — своей логики боёв/войн здесь нет.
 */
const { displayLordName } = require('./lord-name');
const { loadAdminUsers, loadAdminCards } = require('./admin-users-source');
const alliance = require('./alliance');

// Сегменты работают и на карточках (~800 Б), и на профилях: сумма покупок в
// карточке уже посчитана, а realMoneyUsdOf лезет в purchaseHistory, которой в
// карточке нет — без аксессора «киты» схлопнулись бы в ноль.
const isCardShape = (u) => !!u && u.__card === true;
const moneyOf = (u) => (isCardShape(u) ? Number(u.realMoneyUsd || 0) : realMoneyUsdOf(u));
const nameOf = (u) => (isCardShape(u) ? (u.name || u.firstName || '') : displayLordName(u));

/** Сколько реальных денег занёс игрок (та же формула, что в admin-players). */
function realMoneyUsdOf(user) {
  const history = Array.isArray(user?.purchaseHistory) ? user.purchaseHistory : [];
  const sum = history
    .filter((p) => (p.status || '') === 'fulfilled')
    .reduce((acc, p) => acc + (Number(p.finalPriceUsd ?? p.priceUsd) || 0), 0);
  return Math.round(sum * 100) / 100;
}

const DAY = 24 * 3600 * 1000;

/** Определения сегментов: id → { label, hint, match(user, ctx) }. */
const SEGMENTS = {
  whales: {
    label: 'Киты (платящие)',
    hint: 'Хотя бы одна оплаченная покупка.',
    match: (u) => moneyOf(u) > 0,
  },
  big_whales: {
    label: 'Крупные плательщики ($50+)',
    hint: 'Сумма покупок от $50.',
    match: (u) => moneyOf(u) >= 50,
  },
  active_7d: {
    label: 'Активные (7 дней)',
    hint: 'Заходили за последнюю неделю.',
    match: (u, { now }) => Number(u.lastUpdate || u.updatedAt || 0) >= now - 7 * DAY,
  },
  sleeping_7d: {
    label: 'Спящие (7–30 дней)',
    hint: 'Не заходили неделю, но были в этом месяце — их ещё можно вернуть.',
    match: (u, { now }) => {
      const seen = Number(u.lastUpdate || u.updatedAt || 0);
      return seen > 0 && seen < now - 7 * DAY && seen >= now - 30 * DAY;
    },
  },
  lost_30d: {
    label: 'Потерянные (30+ дней)',
    hint: 'Давно не заходили.',
    match: (u, { now }) => {
      const seen = Number(u.lastUpdate || u.updatedAt || 0);
      return seen > 0 && seen < now - 30 * DAY;
    },
  },
  newcomers_3d: {
    label: 'Новички (3 дня)',
    hint: 'Зарегистрировались недавно.',
    match: (u, { now }) => Number(u.createdAt || 0) >= now - 3 * DAY,
  },
  stuck_early: {
    label: 'Застрявшие в начале',
    hint: 'Лорд ниже 6 и играют больше 3 дней — кандидаты на помощь.',
    match: (u, { now }) => (u.lordLevel || 1) < 6 && Number(u.createdAt || 0) < now - 3 * DAY,
  },
  no_alliance: {
    label: 'Без альянса',
    hint: 'Не состоят в клане — цель для приглашения.',
    match: (u) => !u.guildId,
  },
};

function computeSegments(usersMap, now = Date.now()) {
  const all = Object.values(usersMap || {}).filter((u) => u && u.id);
  return Object.entries(SEGMENTS).map(([id, def]) => {
    const members = all.filter((u) => {
      try { return def.match(u, { now }); } catch { return false; }
    });
    return {
      id,
      label: def.label,
      hint: def.hint,
      count: members.length,
      sample: members.slice(0, 10).map((u) => ({ id: u.id, name: nameOf(u) })),
      userIds: members.map((u) => u.id),
    };
  });
}

/** Сводка по альянсу для админ-списка. */
function allianceRow(guild, usersMap) {
  const members = (guild.members || []).map((id) => usersMap[id]).filter(Boolean);
  const war = guild.activeWar || null;
  return {
    id: guild.id,
    name: guild.name,
    tag: guild.tag || null,
    level: guild.level || 1,
    memberCount: (guild.members || []).length,
    membersLoaded: members.length,
    ownerId: guild.ownerId,
    ownerName: usersMap[guild.ownerId] ? displayLordName(usersMap[guild.ownerId]) : null,
    treasury: guild.treasury || {},
    gloryXp: guild.gloryXp || 0,
    boss: guild.boss ? { level: guild.boss.level, hp: guild.boss.hp, maxHp: guild.boss.maxHp } : null,
    war: war ? { opponentId: war.defenderId === guild.id ? war.attackerId : war.defenderId, phase: war.phase || null, endsAt: war.endsAt || null } : null,
    createdAt: guild.createdAt || null,
    members: members.map((u) => ({
      id: u.id,
      name: displayLordName(u),
      lordLevel: u.lordLevel || 1,
      lastActive: u.lastUpdate || u.updatedAt || null,
      usd: realMoneyUsdOf(u),
    })),
  };
}

function registerAdminAllianceRoutes(app, deps) {
  const {
    adminAuth, getGuilds, users, storage = null, saveDataToDisk,
    gate = () => (_req, _res, next) => next(),
    audit = () => {},
  } = deps;
  // Карта гильдий читается лениво: в server.js она объявлена ниже точки
  // регистрации роутов, а к моменту запроса уже инициализирована.
  const guilds = () => (typeof getGuilds === 'function' ? (getGuilds() || {}) : {});

  // Единый источник: деградация KV-снапшота логируется, а не глотается.
  async function allUsers() {
    const src = await loadAdminUsers(storage, users, 'alliances');
    return src.map;
  }

  app.get('/api/admin/alliances', adminAuth, async (_req, res) => {
    const map = await allUsers();
    const rows = Object.values(guilds())
      .filter((g) => g && g.id)
      .map((g) => allianceRow(g, map))
      .sort((a, b) => b.memberCount - a.memberCount || (b.level - a.level));
    res.json({ total: rows.length, alliances: rows });
  });

  // Read-only выгрузка внутренностей гильдии (диагностика desync ростера):
  // tombstone kicked, memberStats (joinedAt), заявки, лог урона босса.
  app.get('/api/admin/alliances/:id/raw', adminAuth, async (req, res) => {
    const guild = guilds()[req.params.id];
    if (!guild) return res.status(404).json({ error: 'Альянс не найден' });
    res.json({
      id: guild.id,
      name: guild.name,
      ownerId: guild.ownerId,
      // Диагностика сезонного рассинхрона между инстансами (пинг-понг reset'ов).
      allianceSeasonId: guild.allianceSeasonId || null,
      members: guild.members || [],
      kicked: guild.kicked || {},
      memberStats: guild.memberStats || {},
      memberRoles: guild.memberRoles || {},
      applications: guild.applications || [],
      bossDamageLog: guild.boss?.damageLog || {},
    });
  });

  // Возврат невиновно выпавшего участника (desync ростера после clobber blob).
  // { userId, reason } — идемпотентно: уже в составе → ok без изменений.
  // Статистика memberStats сохраняется, tombstone снимается.
  app.post('/api/admin/alliances/:id/restore-member', adminAuth, gate('owner'), async (req, res) => {
    const guild = guilds()[req.params.id];
    if (!guild) return res.status(404).json({ error: 'Альянс не найден' });
    const userId = String(req.body?.userId || '').trim();
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';
    if (!userId) return res.status(400).json({ error: 'Укажите userId' });
    if (!reason) return res.status(400).json({ error: 'reason обязателен' });
    // §18: профиль игрока догружаем из KV, если его нет в памяти инстанса.
    let user = users[userId];
    if (!user && storage?.useKv && typeof storage.loadUser === 'function') {
      try { user = await storage.loadUser(userId); if (user) users[userId] = user; } catch { /* ниже 404 */ }
    }
    if (!user) return res.status(404).json({ error: 'Игрок не найден' });
    const ag = alliance.ensureAllianceGuild(guild);
    if ((guild.members || []).includes(userId)) {
      // В ростере есть, а в профиле guildId потерян — обратный десинк
      // (прод 2026-08-24, guest_10000195): /api/guild/mine для него отдавал
      // { guild: null }, хотя клан его видел. Лечим и эту сторону.
      let healedProfile = false;
      if (!user.guildId) {
        user.guildId = guild.id;
        saveDataToDisk(userId);
        healedProfile = true;
        audit(req, 'alliance.restore_member', guild.id, { userId, healedProfile: true, reason });
      }
      return res.json({ ok: true, alreadyMember: true, guildId: guild.id, userId, healedProfile });
    }
    if (user.guildId && user.guildId !== guild.id) {
      return res.status(409).json({ error: 'Игрок состоит в другом альянсе', code: 'IN_OTHER_GUILD', guildId: user.guildId });
    }
    const hadTombstone = Boolean(ag.kicked?.[userId]);
    if (hadTombstone) delete ag.kicked[userId];
    const prevStats = ag.memberStats?.[userId] || null;
    guild.members = guild.members || [];
    guild.members.push(userId);
    if (!ag.memberRoles[userId]) ag.memberRoles[userId] = alliance.ALLIANCE_ROLES.RECRUIT;
    if (!ag.memberStats[userId]) {
      ag.memberStats[userId] = { gloryDonated: 0, gloryEarned: 0, joinedAt: Date.now() };
    }
    user.guildId = guild.id;
    // 1.9.10: возвращён в этот клан — из остальных вычищаем (призраки).
    alliance.removeFromOtherGuilds(guilds(), userId, guild.id);
    saveDataToDisk(userId);
    audit(req, 'alliance.restore_member', guild.id, { userId, hadTombstone, statsKept: Boolean(prevStats), reason });
    return res.json({
      ok: true,
      guildId: guild.id,
      userId,
      restored: true,
      hadTombstone,
      statsKept: Boolean(prevStats),
      joinedAt: ag.memberStats[userId].joinedAt,
    });
  });

  // Выпустить участника из клана (призрак множественного членства, мусорный
  // id без профиля, модерация). { userId, reason, purgeDamageLog? } —
  // вычищает members/roles/memberStats/kicked/applications; damageLog босса —
  // исторический урон цикла, чистим только по явному флагу (мусорные id).
  // Профиль игрока (guildId) НЕ трогаем: если он реально сидит в этом клане,
  // его текущий guildId — истина, а этот роут для призраков и мусора.
  app.post('/api/admin/alliances/:id/remove-member', adminAuth, gate('owner'), async (req, res) => {
    const guild = guilds()[req.params.id];
    if (!guild) return res.status(404).json({ error: 'Альянс не найден' });
    const userId = String(req.body?.userId || '').trim();
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';
    const purgeDamageLog = req.body?.purgeDamageLog === true;
    if (!userId) return res.status(400).json({ error: 'Укажите userId' });
    if (!reason) return res.status(400).json({ error: 'reason обязателен' });
    const ag = alliance.ensureAllianceGuild(guild);
    const removed = {
      member: (guild.members || []).includes(userId),
      role: Boolean(ag.memberRoles?.[userId]),
      stats: Boolean(ag.memberStats?.[userId]),
      kicked: Boolean(ag.kicked?.[userId]),
      application: (ag.applications || []).some((a) => a?.userId === userId),
      damageLog: purgeDamageLog && guild.boss?.damageLog?.[userId] != null,
    };
    if (!Object.values(removed).some(Boolean)) {
      return res.json({ ok: true, nothingToRemove: true, guildId: guild.id, userId });
    }
    guild.members = (guild.members || []).filter((id) => id !== userId);
    delete ag.memberRoles[userId];
    delete ag.memberStats[userId];
    delete ag.kicked[userId];
    ag.applications = (ag.applications || []).filter((a) => a?.userId !== userId);
    if (purgeDamageLog && guild.boss?.damageLog) delete guild.boss.damageLog[userId];
    saveDataToDisk();
    audit(req, 'alliance.remove_member', guild.id, { userId, removed, reason });
    return res.json({ ok: true, guildId: guild.id, userId, removed });
  });

  // Распустить альянс: снимаем guildId у участников, удаляем запись.
  app.post('/api/admin/alliances/:id/disband', adminAuth, gate('owner'), async (req, res) => {
    const guild = guilds()[req.params.id];
    if (!guild) return res.status(404).json({ error: 'Альянс не найден' });
    const map = await allUsers();
    let cleared = 0;
    for (const uid of guild.members || []) {
      const u = users[uid] || map[uid];
      if (u && u.guildId === guild.id) { u.guildId = null; users[uid] = u; cleared += 1; }
    }
    const name = guild.name;
    delete guilds()[guild.id];
    saveDataToDisk();
    audit(req, 'alliance.disband', req.params.id, { name, members: cleared });
    return res.json({ ok: true, disbanded: req.params.id, membersCleared: cleared });
  });

  // Передать лидерство другому участнику (магистр ушёл/неактивен).
  app.post('/api/admin/alliances/:id/transfer', adminAuth, gate('owner'), async (req, res) => {
    const guild = guilds()[req.params.id];
    if (!guild) return res.status(404).json({ error: 'Альянс не найден' });
    const newOwner = String(req.body?.userId || '').trim();
    if (!newOwner) return res.status(400).json({ error: 'Укажите userId нового магистра' });
    if (!(guild.members || []).includes(newOwner)) {
      return res.status(400).json({ error: 'Игрок не состоит в этом альянсе' });
    }
    const prev = guild.ownerId;
    guild.ownerId = newOwner;
    saveDataToDisk();
    audit(req, 'alliance.transfer', req.params.id, { from: prev, to: newOwner });
    return res.json({ ok: true, ownerId: newOwner, previousOwnerId: prev });
  });

  app.get('/api/admin/segments', adminAuth, async (_req, res) => {
    // Сегментам нужны только сумма покупок и время активности — карточек хватает.
    // Список альянсов остаётся на профилях: он джойнится с гильдиями.
    const map = (await loadAdminCards(storage, users, 'segments')).map;
    const segments = computeSegments(map).map(({ userIds, ...rest }) => ({ ...rest, userIds: userIds.slice(0, 500) }));
    res.json({ totalPlayers: Object.keys(map).length, segments });
  });
}

module.exports = { registerAdminAllianceRoutes, computeSegments, allianceRow, SEGMENTS };
