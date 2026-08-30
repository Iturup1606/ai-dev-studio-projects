/**
 * Войны Альянсов v2 (1.8.0) — state-machine поверх guild.activeWar.
 *
 * Модель (спека владельца):
 *  1. Объявление: оба клана ≥ WAR_MIN_MEMBERS членов, стоимость
 *     WAR_DECLARE_COST_GOLD из казны инициатора (возврат при победе),
 *     нельзя при своей активной войне и если цель уже воюет.
 *  2. Фазы: preparing (WAR_PREP_MS, рейды запрещены) → active
 *     (WAR_ACTIVE_MS) → resolved (ленивый резолв при чтении).
 *  3. Победа по суммарному УРОНУ стороны: урон по стороне B боя
 *     (как fortAttackOp) копится в war.damage[allianceId].
 *     Ничья (включая 0:0) = поражение ОБЕИХ сторон.
 *  4. Цели — враги по убыванию мощи; per-user ротация
 *     war.warProgress[userId] = { beatenIds, cycle }: побил всех из списка →
 *     cycle+1 и список заново; побитую цель бить нельзя до сброса цикла.
 *     «Побитая» цель = выигранный у неё бой (поражение атакующего цель
 *     не закрывает, но урон всё равно идёт в war.damage).
 *  5. HP героев не тратится — applyBattleDmg восстанавливает полное HP
 *     (как в остальных режимах, см. server.js).
 *  6. Лимит WAR_BATTLES_PER_HOUR боёв/час на игрока — скользящее окно
 *     war.battleLimits[userId] = { windowStart, count }.
 *  7. Групповой бонус: окно WAR_GROUP_WINDOW_MS — каждый уникальный
 *     атакующий стороны (включая текущего) даёт +WAR_GROUP_BONUS_PER_ATTACKER
 *     к урону, кап WAR_GROUP_BONUS_CAP. Хранится war.recentAttackers.
 *  8. Союзники: до WAR_ALLIES_PER_SIDE игроков из ДРУГИХ кланов на сторону
 *     (war.allies = [{ userId, side, at }]); бьют по тем же правилам, их
 *     урон идёт в war.damage стороны, лимит 10/час у них свой.
 * 10. Резолв: победитель — сундук war_victory + слава WAR_WIN_GLORY +
 *     возврат стоимости объявления (если победитель — инициатор);
 *     проигравший — war_defeat. Награды масштабируются от суммарного урона
 *     стороны: +10% к ресурсам сундука за каждые полные
 *     WAR_REWARD_DAMAGE_STEP урона, максимум ×2 (см. warRewardScale).
 *
 * Война живёт в ОБОИХ guild blob как один shared-объект (как и раньше).
 * На serverless после cold start / JSON-загрузки shared-объект рвётся на
 * две независимые копии — каждая точка чтения/записи войны сначала мержит
 * копии обеих сторон через syncWarCopies (1.8.2, поверх mergeWarState 1.8.1).
 * Идемпотентность CAS-retry — через маркеры guild.processedRequests
 * (роуты помечают blob воюющей стороны, см. routes/alliance-war.js).
 */
const {
  WAR_PREP_MS,
  WAR_ACTIVE_MS,
  WAR_MIN_MEMBERS,
  WAR_DECLARE_COST_GOLD,
  WAR_BATTLES_PER_HOUR,
  WAR_BATTLE_WINDOW_MS,
  WAR_GROUP_WINDOW_MS,
  WAR_GROUP_BONUS_PER_ATTACKER,
  WAR_GROUP_BONUS_CAP,
  WAR_ALLIES_PER_SIDE,
  WAR_REWARD_DAMAGE_STEP,
  WAR_WIN_GLORY,
  WAR_WIN_CHEST,
  WAR_LOSE_CHEST,
} = require('./alliance-config');
const { ECON_SCALE } = require('./economy');
const glory = require('./glory');

// Ленивый require: alliance.js подключает этот модуль на верхнем уровне,
// прямой require наверху дал бы неполные exports (циклическая зависимость).
function allianceMod() {
  return require('./alliance');
}

// ── Фазы ──
// Легаси-войны (до 1.8.0) не имеют prepEndsAt — считаются сразу active.
function warPhase(war, now = Date.now()) {
  if (!war) return 'none';
  if (now >= war.endsAt) return 'ended';
  if (war.prepEndsAt && now < war.prepEndsAt) return 'preparing';
  return 'active';
}

function isWarLive(war, now = Date.now()) {
  return warPhase(war, now) !== 'ended';
}

// Счёт стороны: урон v2; для легаси-войн — fallback на старые points.
function warScore(war, allianceId) {
  return war.damage?.[allianceId] ?? war.points?.[allianceId] ?? 0;
}

function enemySideId(war, sideAllianceId) {
  if (sideAllianceId === war.attackerId) return war.defenderId;
  if (sideAllianceId === war.defenderId) return war.attackerId;
  return null;
}

// Сторона игрока в войне: член воюющего клана или записанный союзник.
function sideForUser(war, userId, userGuildId) {
  if (!war) return null;
  if (userGuildId === war.attackerId || userGuildId === war.defenderId) return userGuildId;
  const ally = (war.allies || []).find((a) => a.userId === userId);
  return ally ? ally.side : null;
}

// Найти войну игрока: по его клану, иначе по списку союзников всех войн.
function findWarForUser(guilds, user) {
  const gid = user?.guildId;
  if (gid && guilds[gid]?.activeWar) {
    const war = guilds[gid].activeWar;
    if (war.attackerId === gid || war.defenderId === gid) {
      return { war, side: gid, via: 'member' };
    }
  }
  for (const g of Object.values(guilds || {})) {
    const war = g?.activeWar;
    if (!war || !Array.isArray(war.allies)) continue;
    const ally = war.allies.find((a) => a.userId === user?.id);
    if (ally) return { war, side: ally.side, via: 'ally' };
  }
  return null;
}

// ── Объявление ──
function declareWar(guild, targetGuildId, guilds, { now = Date.now() } = {}) {
  const target = guilds[targetGuildId];
  if (!target) return { ok: false, error: 'Противник не найден', code: 'WAR_TARGET_NOT_FOUND' };
  if (target.id === guild.id) return { ok: false, error: 'Нельзя объявить войну себе', code: 'WAR_SELF' };
  // Ленивый резолв протухших войн обеих сторон ДО проверок занятости.
  resolveWarIfEnded(guild, guilds, now);
  resolveWarIfEnded(target, guilds, now);
  if (guild.activeWar) return { ok: false, error: 'Уже идёт война', code: 'WAR_ALREADY_ACTIVE' };
  if (target.activeWar) return { ok: false, error: 'Противник уже воюет', code: 'WAR_TARGET_BUSY' };
  if ((guild.members || []).length < WAR_MIN_MEMBERS) {
    return { ok: false, error: `Для войны нужно минимум ${WAR_MIN_MEMBERS} членов клана`, code: 'WAR_NOT_ENOUGH_MEMBERS' };
  }
  if ((target.members || []).length < WAR_MIN_MEMBERS) {
    return { ok: false, error: `У противника меньше ${WAR_MIN_MEMBERS} членов — война невозможна`, code: 'WAR_TARGET_TOO_SMALL' };
  }
  guild.treasury = guild.treasury || { gold: 0, wood: 0, stone: 0, iron: 0 };
  if ((guild.treasury.gold || 0) < WAR_DECLARE_COST_GOLD) {
    return { ok: false, error: 'Недостаточно золота в казне для объявления войны', code: 'WAR_NO_GOLD', missingResource: 'gold' };
  }
  guild.treasury.gold -= WAR_DECLARE_COST_GOLD;
  const war = {
    id: `w_${now}_${Math.random().toString(36).slice(2, 6)}`,
    attackerId: guild.id,
    defenderId: target.id,
    declaredAt: now,
    startedAt: now,
    prepEndsAt: now + WAR_PREP_MS,
    endsAt: now + WAR_PREP_MS + WAR_ACTIVE_MS,
    declaredCost: WAR_DECLARE_COST_GOLD,
    damage: { [guild.id]: 0, [target.id]: 0 },
    warProgress: {},
    battleLimits: {},
    recentAttackers: { [guild.id]: {}, [target.id]: {} },
    allies: [],
    battles: [],
  };
  guild.activeWar = war;
  target.activeWar = war;
  return { ok: true, war };
}

// ── Ротация целей ──
function progressFor(war, userId) {
  if (!war.warProgress || typeof war.warProgress !== 'object') war.warProgress = {};
  if (!war.warProgress[userId]) war.warProgress[userId] = { beatenIds: [], cycle: 0 };
  return war.warProgress[userId];
}

// Если все текущие цели побиты — сброс цикла: cycle+1, список заново.
function ensureCycle(war, userId, enemyIds) {
  const progress = progressFor(war, userId);
  const ids = enemyIds || [];
  if (ids.length > 0 && ids.every((id) => progress.beatenIds.includes(id))) {
    progress.beatenIds = [];
    progress.cycle += 1;
  }
  return progress;
}

// Эффективный прогресс без мутации (для read-only state).
function effectiveProgress(war, userId, enemyIds) {
  const raw = war.warProgress?.[userId] || { beatenIds: [], cycle: 0 };
  const ids = enemyIds || [];
  const allBeaten = ids.length > 0 && ids.every((id) => raw.beatenIds.includes(id));
  return {
    beatenIds: allBeaten ? [] : raw.beatenIds,
    cycle: raw.cycle + (allBeaten ? 1 : 0),
  };
}

// ── Лимит боёв: скользящее окно 10/час ──
function battleBudget(war, userId, now = Date.now()) {
  const rec = war.battleLimits?.[userId];
  if (!rec || now - rec.windowStart >= WAR_BATTLE_WINDOW_MS) {
    return { left: WAR_BATTLES_PER_HOUR, resetsAt: null };
  }
  return {
    left: Math.max(0, WAR_BATTLES_PER_HOUR - (rec.count || 0)),
    resetsAt: rec.windowStart + WAR_BATTLE_WINDOW_MS,
  };
}

function consumeBattle(war, userId, now = Date.now()) {
  if (!war.battleLimits || typeof war.battleLimits !== 'object') war.battleLimits = {};
  const budget = battleBudget(war, userId, now);
  if (budget.left <= 0) return false;
  if (budget.resetsAt == null) {
    war.battleLimits[userId] = { windowStart: now, count: 1 };
  } else {
    war.battleLimits[userId].count += 1;
  }
  return true;
}

// ── Групповой бонус ──
// Текущий атакующий тоже считается (touchAttacker вызывается до подсчёта):
// соло-удар даёт +5%, пятеро и более в окне — кап +25%.
function touchAttacker(war, side, userId, now = Date.now()) {
  if (!war.recentAttackers || typeof war.recentAttackers !== 'object') war.recentAttackers = {};
  if (!war.recentAttackers[side]) war.recentAttackers[side] = {};
  war.recentAttackers[side][userId] = now;
}

function groupBonusInfo(war, side, now = Date.now()) {
  const attackers = war.recentAttackers?.[side] || {};
  const fresh = Object.values(attackers).filter((at) => now - at < WAR_GROUP_WINDOW_MS);
  const count = fresh.length;
  const mult = Math.min(WAR_GROUP_BONUS_CAP, count * WAR_GROUP_BONUS_PER_ATTACKER);
  const oldest = fresh.length ? Math.min(...fresh) : null;
  return {
    attackers: count,
    mult,
    expiresAt: oldest != null ? oldest + WAR_GROUP_WINDOW_MS : null,
  };
}

// ── Запись боя ──
function recordWarBattle(war, { side, userId, targetUserId, damage, won, now = Date.now() }) {
  if (!war.damage || typeof war.damage !== 'object') war.damage = {};
  war.damage[side] = (war.damage[side] || 0) + Math.max(0, Math.round(damage));
  // Урон по игрокам (1.8.1) — вклад каждого участника войны (members + allies);
  // отдаётся в GET /api/alliance/war/state как war.contributors.
  if (userId) {
    if (!war.damageByUser || typeof war.damageByUser !== 'object') war.damageByUser = {};
    war.damageByUser[userId] = (war.damageByUser[userId] || 0) + Math.max(0, Math.round(damage));
  }
  if (won && targetUserId) {
    const progress = progressFor(war, userId);
    if (!progress.beatenIds.includes(targetUserId)) progress.beatenIds.push(targetUserId);
  }
  if (!Array.isArray(war.battles)) war.battles = [];
  war.battles.push({ userId, side, targetUserId, damage: Math.max(0, Math.round(damage)), won: Boolean(won), at: now });
  war.battles = war.battles.slice(-50);
}

// ── Deep-merge activeWar при CAS-merge guild blob (1.8.1) ──
// Война — shared-объект в blob ОБЕИХ гильдий; по-гильдейный last-write-wins
// затирал свежий урон старой in-memory копией другого serverless-инстанса.
// Правила (спека владельца):
//   war.damage       — при наличии synced-снапшота ТОЙ ЖЕ войны — трёхсторонняя
//                      дельта (base + Δa + Δb, как deltaCounter в storage.js);
//                      без снапшота — прежний max на сторону;
//   war.damageByUser — то же по игроку (консистентно с damage);
//   warProgress      — union по игроку: beatenIds объединяются, cycle — max;
//   battleLimits     — union по игроку: запись с бОльшим count, при равном —
//                      более поздний windowStart (консервативно, лимит не сбрасывается);
//   recentAttackers  — union по стороне/игроку, timestamp — max;
//   allies           — union по userId (при дубле — запись с max at);
//   battles          — union по ключу (userId+targetUserId+at), сортировка по at,
//                      те же последние 50;
//   timestamps       — max (declaredAt/startedAt/prepEndsAt/endsAt).
// Разные войны (id не совпал) — свежая (позже объявленная) важнее.

// Трёхсторонняя дельта для монотонных счётчиков (как deltaCounter в storage.js):
// merged = remote + (local − synced) = base + Δlocal + Δremote. Урон войны —
// чистый инкремент (recordWarBattle только добавляет), поэтому дельта корректна,
// а max() терял чужой бой: base 10000, A→15000, B→13000 давали 15000 вместо
// 18000 — урон B (3000) исчезал, хотя бой и слава были списаны.
function deltaNum(lv, rv, sv) {
  return Math.max(0, (Number(rv) || 0) + ((Number(lv) || 0) - (Number(sv) || 0)));
}

// Семантика mergeMapThreeWay из storage.js: ключ, удалённый любой стороной,
// выпадает; «ключа нет» ≠ «0» (§20 AGENTS.md). Дубликат здесь, а не require
// из storage.js — alliance-war.js тянется из storage.js лениво, прямой require
// дал бы циклическую зависимость.
function deltaNumMapThreeWay(ma, mb, ms) {
  const a = ma || {};
  const b = mb || {};
  const s = ms || {};
  const out = {};
  const keys = new Set([...Object.keys(s), ...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    const inA = Object.prototype.hasOwnProperty.call(a, k);
    const inB = Object.prototype.hasOwnProperty.call(b, k);
    const inS = Object.prototype.hasOwnProperty.call(s, k);
    if (inA && inB) out[k] = deltaNum(a[k], b[k], s[k]);
    else if (inA && !inS) out[k] = a[k]; // добавлен локально
    else if (inB && !inS) out[k] = b[k]; // добавлен remote
    // inS && (!inA || !inB) — удалён одной из сторон: уважаем удаление
  }
  return out;
}

function mergeWarState(a, b, synced = null) {
  if (!a) return b || null;
  if (!b) return a;
  if (a.id !== b.id) {
    const aTs = a.declaredAt || a.startedAt || 0;
    const bTs = b.declaredAt || b.startedAt || 0;
    return bTs > aTs ? b : a;
  }
  const out = { ...a };
  for (const k of ['declaredAt', 'startedAt', 'prepEndsAt', 'endsAt']) {
    const ts = Math.max(Number(a[k]) || 0, Number(b[k]) || 0);
    if (ts) out[k] = ts;
  }

  const maxNumMap = (ma, mb) => {
    const res = { ...(ma || {}) };
    for (const [k, v] of Object.entries(mb || {})) {
      res[k] = Math.max(Number(res[k]) || 0, Number(v) || 0);
    }
    return res;
  };
  // synced-снапшот ТОЙ ЖЕ войны (копия blob на старт CAS-записи) — трёхсторонняя
  // дельта урона: параллельные бои двух инстансов складываются, а не max'ятся.
  // synced есть, но война в нём ДРУГАЯ — обе копии выросли из нуля новой войны,
  // база пустая. synced нет вовсе (syncWarCopies — снапшота нет по построению) —
  // прежний консервативный max.
  const s = synced ? (synced.id === a.id ? synced : {}) : null;
  if (s) {
    out.damage = deltaNumMapThreeWay(a.damage, b.damage, s.damage);
    if (a.damageByUser || b.damageByUser) {
      out.damageByUser = deltaNumMapThreeWay(a.damageByUser, b.damageByUser, s.damageByUser);
    }
  } else {
    out.damage = maxNumMap(a.damage, b.damage);
    if (a.damageByUser || b.damageByUser) out.damageByUser = maxNumMap(a.damageByUser, b.damageByUser);
  }

  // warProgress: union beatenIds, max cycle.
  const progress = { ...(a.warProgress || {}) };
  for (const [uid, pb] of Object.entries(b.warProgress || {})) {
    const pa = progress[uid];
    if (!pa) { progress[uid] = pb; continue; }
    progress[uid] = {
      beatenIds: [...new Set([...(pa.beatenIds || []), ...(pb.beatenIds || [])])],
      cycle: Math.max(pa.cycle || 0, pb.cycle || 0),
    };
  }
  out.warProgress = progress;

  // battleLimits: union; для одного игрока — бОльший count (окно с max
  // windowStart при равенстве): retry на другом инстансе не обнуляет лимит.
  const limits = { ...(a.battleLimits || {}) };
  for (const [uid, lb] of Object.entries(b.battleLimits || {})) {
    const la = limits[uid];
    if (!la || (lb.count || 0) > (la.count || 0)
      || ((lb.count || 0) === (la.count || 0) && (lb.windowStart || 0) > (la.windowStart || 0))) {
      limits[uid] = lb;
    }
  }
  out.battleLimits = limits;

  // recentAttackers: union по стороне/игроку, max timestamp.
  const attackers = { ...(a.recentAttackers || {}) };
  for (const [side, rec] of Object.entries(b.recentAttackers || {})) {
    const base = { ...(attackers[side] || {}) };
    for (const [uid, at] of Object.entries(rec || {})) {
      base[uid] = Math.max(Number(base[uid]) || 0, Number(at) || 0);
    }
    attackers[side] = base;
  }
  out.recentAttackers = attackers;

  // allies: union по userId.
  const allies = [...(a.allies || [])];
  for (const ab of b.allies || []) {
    const idx = allies.findIndex((x) => x.userId === ab.userId);
    if (idx === -1) allies.push(ab);
    else if ((ab.at || 0) > (allies[idx].at || 0)) allies[idx] = ab;
  }
  out.allies = allies;

  // battles: union по ключу, хронология, последние 50 (как recordWarBattle).
  const battleKey = (e) => `${e.userId}|${e.targetUserId || ''}|${e.at}|${e.damage}`;
  const seen = new Set();
  const battles = [];
  for (const e of [...(a.battles || []), ...(b.battles || [])]) {
    const k = battleKey(e);
    if (seen.has(k)) continue;
    seen.add(k);
    battles.push(e);
  }
  battles.sort((x, y) => (x.at || 0) - (y.at || 0));
  out.battles = battles.slice(-50);

  return out;
}

// ── Синхронизация копий войны в blob ОБЕИХ сторон (1.8.2) ──
// После cold start / JSON-загрузки shared-объект войны рвётся на две
// независимые копии (по одной в blob каждой воюющей гильдии): мутация с одной
// стороны невидима другой, а ленивый резолв со stale-копии стирал чужой урон
// (сторона с 8× уроном проигрывала). Мержим activeWar обеих гильдий через
// mergeWarState и присваиваем ОБЕИМ общий результат.
// ВАЖНО: вызывать ДО мутаций и до резолва — merge после записи откатил бы
// свежую мутацию текущего запроса.
function syncWarCopies(guilds, war) {
  if (!war || !guilds) return war || null;
  const attacker = guilds[war.attackerId];
  const defender = guilds[war.defenderId];
  // Мержим только копии ЭТОЙ войны: если на стороне уже другая война
  // (прежняя резолвлена, объявлена новая) — её не трогаем.
  const aWar = attacker?.activeWar?.id === war.id ? attacker.activeWar : null;
  const dWar = defender?.activeWar?.id === war.id ? defender.activeWar : null;
  if (!aWar && !dWar) return war;
  // Shared-объект жив (тот же процесс) — merge не нужен, ссылку не ломаем.
  if (aWar === dWar) return aWar;
  const merged = mergeWarState(aWar, dWar);
  if (aWar) attacker.activeWar = merged;
  if (dWar) defender.activeWar = merged;
  return merged;
}

// ── Союзники ──
function joinWarAssist(war, user, side, { now = Date.now() } = {}) {
  if (warPhase(war, now) === 'ended') {
    return { ok: false, error: 'Война завершена', code: 'WAR_ENDED' };
  }
  if (side !== war.attackerId && side !== war.defenderId) {
    return { ok: false, error: 'Неверная сторона войны', code: 'WAR_BAD_SIDE' };
  }
  // Союзник — член ДРУГОГО клана (не одной из воюющих сторон).
  if (!user?.guildId) {
    return { ok: false, error: 'Союзником может стать только член клана', code: 'WAR_ASSIST_NO_GUILD' };
  }
  if (user.guildId === war.attackerId || user.guildId === war.defenderId) {
    return { ok: false, error: 'Ваш клан уже участвует в этой войне', code: 'WAR_ASSIST_OWN_WAR' };
  }
  if (!Array.isArray(war.allies)) war.allies = [];
  if (war.allies.some((a) => a.userId === user.id)) {
    return { ok: false, error: 'Вы уже присоединились к этой войне', code: 'WAR_ASSIST_DUP' };
  }
  const sideCount = war.allies.filter((a) => a.side === side).length;
  if (sideCount >= WAR_ALLIES_PER_SIDE) {
    return { ok: false, error: 'Лимит союзников на этой стороне исчерпан', code: 'WAR_ASSIST_FULL' };
  }
  war.allies.push({ userId: user.id, side, at: now });
  return { ok: true };
}

// ── Награды и резолв ──
// Коэффициент масштаба награды: 1 + 0.1 × floor(damage / WAR_REWARD_DAMAGE_STEP),
// кап ×2 (при 500К+ суммарного урона стороны).
function warRewardScale(damage) {
  const steps = Math.floor(Math.max(0, damage) / WAR_REWARD_DAMAGE_STEP);
  return 1 + Math.min(10, steps) * 0.1;
}

// Масштабируются только ресурсы; алмазы/карты — плоско (дневной кап при клейме).
function scaleChestRewards(base, mult) {
  const out = {};
  for (const [key, val] of Object.entries(base || {})) {
    out[key] = ['gold', 'wood', 'stone', 'iron'].includes(key) ? Math.round(val * mult) : val;
  }
  return out;
}

// Идемпотентно: флаг warRewardsResolved в blob гильдии, повторный резолв
// (stale-копия activeWar на другом serverless-инстансе) наград не дублирует.
function grantWarRewards(g, war, winnerId) {
  const { spawnAllianceChest, addAllianceXp } = allianceMod();
  if (!g || g.warRewardsResolved === war.id) return;
  g.warRewardsResolved = war.id;
  const score = warScore(war, g.id);
  if (winnerId && g.id === winnerId) {
    addAllianceXp(g, WAR_WIN_GLORY);
    spawnAllianceChest(g, 'war_victory', scaleChestRewards(WAR_WIN_CHEST, warRewardScale(score)));
    // Возврат стоимости объявления — только инициатору и только при победе.
    if (war.attackerId === g.id && war.declaredCost) {
      // ×ECON_SCALE: без масштаба кап 65 000 схлопывал казну при возврате.
      const cap = require('./alliance').treasuryCapacity(g);
      g.treasury = g.treasury || { gold: 0, wood: 0, stone: 0, iron: 0 };
      g.treasury.gold = Math.min(cap, (g.treasury.gold || 0) + war.declaredCost);
    }
  } else {
    spawnAllianceChest(g, 'war_defeat', scaleChestRewards(WAR_LOSE_CHEST, warRewardScale(score)));
  }
}

/**
 * Сторона игрока в войне: по гильдии, а союзники — по записи в war.allies.
 */
function sideOfUser(war, user) {
  if (!user) return null;
  if (user.guildId === war.attackerId || user.guildId === war.defenderId) return user.guildId;
  const ally = (war.allies || []).find((a) => a.userId === user.id);
  return ally ? ally.side : null;
}

/**
 * Передача славы по итогам войны (1.9.32, решение владельца): победитель
 * забирает 10% славы проигравшей стороны, и она делится между теми, кто бил, по
 * урону — первой тройке чуть больше, последней чуть меньше.
 *
 * Списываем со ВСЕГО состава проигравшего альянса, а не только с воевавших:
 * войну проигрывает альянс целиком, иначе отсидеться в стороне было бы выгодно.
 * Начисляем только тем, кто нанёс урон.
 *
 * План кладём в журнал ОБЕИХ гильдий; каждый игрок применит своё сам при
 * следующем заходе (см. glory.applyPendingGlory) — так мы не пишем в чужие
 * профили из одного запроса.
 */
function transferWarGlory(war, winnerId, loserId, guilds, users) {
  if (!winnerId || !loserId || !users) return null;
  const winner = guilds?.[winnerId];
  const loser = guilds?.[loserId];
  if (!winner || !loser) return null;

  const losers = (loser.members || [])
    .map((uid) => users[uid])
    .filter(Boolean)
    .map((u) => ({ userId: u.id, glory: glory.playerGlory(u) }));

  const winners = Object.entries(war.damageByUser || {})
    .map(([uid, damage]) => ({ userId: uid, damage, user: users[uid] }))
    .filter((row) => row.user && sideOfUser(war, row.user) === winnerId)
    .map(({ userId, damage }) => ({ userId, damage }));

  const plan = glory.planWarGloryTransfer({ losers, winners });
  if (!plan.pool) return null;
  const entry = { warId: war.id, at: Date.now(), winnerId, loserId, pool: plan.pool, from: plan.from, to: plan.to };
  glory.pushGloryLedger(winner, entry);
  glory.pushGloryLedger(loser, entry);
  return entry;
}

// Ленивый резолв при чтении. Ничья (включая 0:0) — поражение обеих:
// winnerId = null, обе стороны получают war_defeat, стоимость сгорает.
function resolveWarIfEnded(guild, guilds, now = Date.now(), users = null) {
  let war = guild?.activeWar;
  if (!war || now < war.endsAt) return null;
  // 1.8.2: до резолва мержим копии обеих сторон — иначе резолв со stale-копии
  // одной стороны стирал урон, нанесённый другой (побеждал проигравший).
  war = syncWarCopies(guilds, war);
  const attacker = guilds[war.attackerId];
  const defender = guilds[war.defenderId];
  const dmgA = warScore(war, war.attackerId);
  const dmgD = warScore(war, war.defenderId);
  const winnerId = dmgA > dmgD ? war.attackerId : (dmgD > dmgA ? war.defenderId : null);
  const loserId = winnerId ? (winnerId === war.attackerId ? war.defenderId : war.attackerId) : null;
  const gloryTransfer = transferWarGlory(war, winnerId, loserId, guilds, users);
  const result = {
    id: war.id,
    attackerId: war.attackerId,
    defenderId: war.defenderId,
    declaredAt: war.declaredAt || war.startedAt || null,
    startedAt: war.startedAt || war.declaredAt || null,
    prepEndsAt: war.prepEndsAt || null,
    endsAt: war.endsAt,
    damage: { [war.attackerId]: dmgA, [war.defenderId]: dmgD },
    winnerId,
    // Сколько славы перешло победителю — фронт показывает это в истории войн.
    gloryPool: gloryTransfer?.pool || 0,
    resolvedAt: now,
    phase: 'resolved',
  };
  // Резолвим ОБЕ стороны: иначе противник навсегда оставался с activeWar.
  for (const g of [attacker, defender]) {
    if (!g) continue;
    grantWarRewards(g, war, winnerId);
    g.activeWar = null;
    // Повторный резолв со stale-копии не дублирует запись в истории.
    if (!(g.warHistory || []).some((w) => w.id === war.id)) {
      g.warHistory = [...(g.warHistory || []), result].slice(-10);
    }
  }
  return result;
}

// ── Лидерборд войн: одна строка на войну (обе стороны), по суммарному урону ──
function buildWarLeaderboard(guildsMap, now = Date.now()) {
  const seen = new Set();
  const rows = [];
  for (const g of Object.values(guildsMap || {})) {
    let war = g?.activeWar;
    if (!war || seen.has(war.id)) continue;
    if (warPhase(war, now) === 'ended') continue;
    seen.add(war.id);
    // 1.8.2: merge копий обеих сторон — лидерборд видит суммарный урон.
    war = syncWarCopies(guildsMap, war);
    const attacker = guildsMap[war.attackerId];
    const defender = guildsMap[war.defenderId];
    const sideRow = (side, sideGuild) => ({
      allianceId: side,
      tag: sideGuild?.tag || null,
      name: sideGuild?.name || null,
      damage: warScore(war, side),
    });
    rows.push({
      warId: war.id,
      phase: warPhase(war, now),
      attacker: sideRow(war.attackerId, attacker),
      defender: sideRow(war.defenderId, defender),
      prepEndsAt: war.prepEndsAt || null,
      endsAt: war.endsAt,
    });
  }
  return rows.sort((a, b) => (b.attacker.damage + b.defender.damage) - (a.attacker.damage + a.defender.damage));
}

module.exports = {
  warPhase,
  isWarLive,
  warScore,
  enemySideId,
  sideForUser,
  findWarForUser,
  declareWar,
  progressFor,
  ensureCycle,
  effectiveProgress,
  battleBudget,
  consumeBattle,
  touchAttacker,
  groupBonusInfo,
  recordWarBattle,
  mergeWarState,
  syncWarCopies,
  joinWarAssist,
  warRewardScale,
  scaleChestRewards,
  grantWarRewards,
  resolveWarIfEnded,
  transferWarGlory,
  buildWarLeaderboard,
};
