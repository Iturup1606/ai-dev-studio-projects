/**
 * Автоматическая выдача наград суточного рейтинга мирового босса (2.0.22).
 *
 * ПОЧЕМУ ПОНАДОБИЛАСЬ. Награда за место выдавалась только вручную — кнопкой,
 * которая звала /api/world-boss/claim-rank. Кнопка была заперта навсегда:
 * клиент включал её по `ranking.closed`, а это флаг ТЕКУЩИХ суток
 * (publicWorldBoss читает world.current). Сутки же закрываются ровно в тот
 * миг, когда календарная дата уже сменилась, и ensureWorldBossState тем же
 * вызовом уводит закрытое состояние в `previous`, а на его место кладёт новое
 * с closed:false. То есть `current.closed` не бывает истиной НИ В ОДНУ
 * секунду — окно нулевой ширины.
 *
 * Замер до правки (прогон суток через ensureWorldBossState): в 12:00, 23:00,
 * 23:59:59, 00:00:00, 00:00:01 и 06:00 следующего дня current.closed === false
 * во всех шести точках, при том что в previous лежит готовый рейтинг с
 * местами. Награды были посчитаны и никому не доставались.
 *
 * КАК УСТРОЕНО ТЕПЕРЬ. Награды не ждут нажатия: закрытый рейтинг разбирается
 * сам и уезжает ПОЧТОЙ — единственный способ вручить приз тому, кто сейчас не
 * в игре. Письмо ждёт 30 дней, тогда как прежний «previous» жил ровно до
 * следующей полуночи.
 *
 * ЗАЩИТА ОТ ПОВТОРНОЙ ВЫДАЧИ — в профиле игрока (user.worldBossRankClaims), а
 * не только в состоянии события. Состояние события общее и переживает слияния
 * нескольких инстансов; профиль же сохраняется вместе с самим письмом, одной
 * записью. Поэтому «уже выдано» не может разъехаться с «письмо доставлено».
 * Отметка в state.rankClaimed тоже ставится — её читает экран игрока и старый
 * ручной роут, — но решающая проверка идёт по профилю.
 *
 * ПОРЯДОК ШАГОВ: письмо → сохранение профиля → отметка. Обратный порядок
 * (отметить заранее) здесь опаснее: упавшее сохранение оставило бы игрока с
 * пометкой «выдано» и без награды, а сама выдача бывает раз в сутки и
 * повторить её некому.
 */

const { rankRewardFor, WORLD_BOSSES } = require('./world-boss');

/** Сколько игроков разбираем за один заход. Остальные уедут следующим. */
const PAYOUT_BATCH = 300;

function claimKey(date) {
  return `wb:${date}`;
}

/** Уже выдавали этому игроку награду за эти сутки? Истина живёт в профиле. */
function alreadyPaid(user, date) {
  const list = user?.worldBossRankClaims;
  return Array.isArray(list) && list.includes(claimKey(date));
}

/**
 * Игрок забрал награду этих суток ВРУЧНУЮ через claim-rank?
 * Ручной клейм идёт через леджер (ac.applyResourceChange с actionType
 * 'world_boss_rank' и meta.date) — запись живёт в user.security.resourcesLog
 * (кольцо на 200 записей, персистится с профилем). По ней отличаем «оплачен
 * вручную» от сироты (state.rankClaimed без доставки): сироте платим,
 * ручному клейму — нет (иначе двойная награда).
 */
function manuallyClaimed(user, date) {
  const log = user?.security?.resourcesLog || [];
  return log.some((e) => e && e.actionType === 'world_boss_rank' && e.meta && e.meta.date === date);
}

function markPaid(user, date) {
  if (!Array.isArray(user.worldBossRankClaims)) user.worldBossRankClaims = [];
  if (!user.worldBossRankClaims.includes(claimKey(date))) {
    user.worldBossRankClaims.push(claimKey(date));
  }
  // Список не должен расти бесконечно: сутки уходят, ключи копятся. Держим
  // хвост в два месяца — дольше письма всё равно не живут (30 дней).
  if (user.worldBossRankClaims.length > 60) {
    user.worldBossRankClaims = user.worldBossRankClaims.slice(-60);
  }
}

/** Награда одного места в том виде, в каком её принимает почта. */
function mailPayload(reward, { bossName, rank, date }) {
  const res = Number(reward.res) || 0;
  const rewards = {};
  if (reward.crystals) rewards.crystals = reward.crystals;
  if (res) { rewards.gold = res; rewards.wood = res; rewards.stone = res; rewards.iron = res; }
  const materials = reward.shards ? { world_boss_shard: reward.shards } : {};
  return {
    title: `Мировой босс · ${rank} место`,
    body: `Рейтинг за ${date} закрыт. ${bossName ? bossName + ': в' : 'В'}аше место — ${rank}.`,
    rewards,
    materials,
    source: 'world_boss_rank',
    expiresDays: 30,
  };
}

/** Есть ли что раздавать — дешёвая проверка перед каждым заходом. */
function payoutPending(world) {
  for (const state of [world?.previous, world?.current]) {
    if (!state?.closed || !Array.isArray(state.ranking) || !state.ranking.length) continue;
    // Разовый добор сирот (state.rankClaimed без профильной отметки): пока
    // sweep не пройден, заход обязан состояться — иначе сироты не видны гейту.
    if (!state.orphanSweepDone) return true;
    if (state.ranking.some((row) => !state.rankClaimed?.[row.userId])) return true;
  }
  return false;
}

/**
 * Разобрать закрытые рейтинги и разослать награды.
 *
 * @param {object} world состояние события (current/previous)
 * @param {object} deps
 * @param {(id:string)=>Promise<object|null>} deps.loadUser профиль в свежем виде
 * @param {(id:string)=>Promise<any>} deps.saveUser сохранение профиля
 * @param {Function} deps.deliverRewardMail почта
 * @returns {Promise<{paid:Array,failed:Array,skipped:Array,truncated:number}>}
 */
async function payoutClosedRankings(world, {
  loadUser, saveUser, deliverRewardMail, now = Date.now(), log = null,
} = {}) {
  const out = { paid: [], failed: [], skipped: [], truncated: 0, orphanRepaid: [] };
  if (!world || typeof loadUser !== 'function' || typeof saveUser !== 'function'
      || typeof deliverRewardMail !== 'function') {
    return out;
  }

  for (const state of [world.previous, world.current]) {
    if (!state?.closed || !Array.isArray(state.ranking) || !state.ranking.length) continue;
    const bossName = (WORLD_BOSSES.find((b) => b.id === state.bossId) || {}).name || '';
    state.rankClaimed = state.rankClaimed || {};

    for (const row of state.ranking) {
      // Стадия после разового добора — дешёвый пропуск по state-флагу.
      if (state.rankClaimed[row.userId] && state.orphanSweepDone) continue;
      if (out.paid.length + out.failed.length >= PAYOUT_BATCH) { out.truncated += 1; continue; }

      let user = null;
      try {
        user = await loadUser(row.userId);
      } catch (e) {
        out.failed.push({ userId: row.userId, date: state.date, reason: 'load_failed', error: e.message });
        continue;
      }
      if (!user) {
        // Профиля больше нет — отмечаем в событии, иначе каждый заход будет
        // спотыкаться об эту строку и никогда не дойдёт до живых игроков.
        state.rankClaimed[row.userId] = true;
        out.skipped.push({ userId: row.userId, date: state.date, reason: 'user_gone' });
        continue;
      }
      // РЕШАЮЩАЯ проверка — профиль игрока (шапка модуля), а не state-флаг:
      // он только для экрана и старого ручного роута.
      if (alreadyPaid(user, state.date)) {
        state.rankClaimed[row.userId] = true;
        out.skipped.push({ userId: row.userId, date: state.date, reason: 'already_paid' });
        continue;
      }
      // state.rankClaimed=true БЕЗ профильной отметки: либо игрок забрал
      // награду вручную (claim-rank → запись в леджере), либо сирота бага —
      // раньше таких пропускали навсегда, и награда умирала.
      const orphan = Boolean(state.rankClaimed[row.userId]);
      if (orphan && manuallyClaimed(user, state.date)) {
        out.skipped.push({ userId: row.userId, date: state.date, reason: 'manual_claim' });
        continue;
      }

      const reward = rankRewardFor(row.rank);
      if (!reward) { out.skipped.push({ userId: row.userId, date: state.date, reason: 'no_reward' }); continue; }

      try {
        const mailId = deliverRewardMail(user, { ...mailPayload(reward, { bossName, rank: row.rank, date: state.date }), now });
        // empty_reward: state.rankClaimed НЕ ставим — строка остаётся на
        // следующий заход (с профиль-первой логикой повтор безопасен).
        if (!mailId) { out.skipped.push({ userId: row.userId, date: state.date, reason: 'empty_reward' }); continue; }
        markPaid(user, state.date);
        await saveUser(row.userId);
        state.rankClaimed[row.userId] = true;
        const rec = { userId: row.userId, date: state.date, rank: row.rank, mailId };
        out.paid.push(rec);
        if (orphan) out.orphanRepaid.push(rec);
      } catch (e) {
        // Награда НЕ отмечена выданной: следующий заход попробует снова.
        out.failed.push({ userId: row.userId, date: state.date, rank: row.rank, reason: 'deliver_failed', error: e.message });
      }
    }

    // Sweep пройден целиком (без обрезки по батчу) — дальше дешёвый пропуск.
    if (out.truncated === 0) state.orphanSweepDone = true;
  }

  if (log && (out.paid.length || out.failed.length || out.truncated)) {
    log('[world-boss][rank-payout]', JSON.stringify({
      paid: out.paid.length, failed: out.failed.length,
      skipped: out.skipped.length, deferred: out.truncated,
      orphanRepaid: out.orphanRepaid.length,
    }));
  }
  return out;
}

module.exports = { payoutClosedRankings, payoutPending, alreadyPaid, markPaid, manuallyClaimed, claimKey, PAYOUT_BATCH };
