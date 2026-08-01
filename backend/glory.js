/**
 * Слава — рейтинговая величина игрока и альянса (1.9.32).
 *
 * Решение владельца:
 *   • игрок получает славу за ПОБЕДУ в PvP;
 *   • рейтинг альянса — сумма славы всех его участников;
 *   • победитель войны альянсов забирает 10% славы проигравшей стороны, и эта
 *     доля делится между участниками-победителями по нанесённому урону: первая
 *     тройка получает чуть больше, последняя — чуть меньше.
 *
 * Почему это ОТДЕЛЬНОЕ поле, а не уже существующая `user.allianceGlory`:
 * ту славу игрок ЖЕРТВУЕТ альянсу на уровень, она тратится. Рейтинг на
 * тратящейся валюте означал бы, что вклад в развитие роняет тебя в таблице —
 * ровно наоборот тому, зачем рейтинг нужен. Поэтому `user.glory` не тратится
 * никогда и меняется только двумя способами: победа в PvP и передача по войне.
 */

const { parseBoundedInt } = require('./validation');

/**
 * Слава за победу в PvP (1.9.37, решение владельца): противник сильнее — 3,
 * ровня — 2, слабее — 1. «Ровня» — разница рейтинга в пределах полосы: без неё
 * любая единица рейтинга делала бы соперника «сильнее» или «слабее».
 */
const GLORY_PVP_WIN_STRONGER = 3;
const GLORY_PVP_WIN_EVEN = 2;
const GLORY_PVP_WIN_WEAKER = 1;
const GLORY_EVEN_BAND = 50;

/** Доля славы проигравшей стороны, которая переходит победителю войны. */
const WAR_GLORY_TRANSFER_PCT = 0.10;

/**
 * Коэффициенты дележа внутри стороны-победителя (решение владельца):
 * первая тройка по урону берёт больше, последняя тройка — меньше.
 * Итог всё равно нормализуется, поэтому сумма выплат равна пулу ровно.
 */
const TOP_SHARE_MULT = 1.15;
const BOTTOM_SHARE_MULT = 0.85;
const TOP_COUNT = 3;
const BOTTOM_COUNT = 3;

/** Сколько славы даёт победа в PvP: 3 за сильного, 2 за ровню, 1 за слабого. */
function gloryForPvpWin(userRating = 0, opponentRating = 0) {
  const diff = (Number(opponentRating) || 0) - (Number(userRating) || 0);
  if (diff > GLORY_EVEN_BAND) return GLORY_PVP_WIN_STRONGER;
  if (diff < -GLORY_EVEN_BAND) return GLORY_PVP_WIN_WEAKER;
  return GLORY_PVP_WIN_EVEN;
}

/** Текущая слава игрока (поле может отсутствовать у старых профилей). */
function playerGlory(user) {
  const n = Number(user?.glory);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** Начислить славу. Возвращает фактически начисленное. */
function addPlayerGlory(user, amount) {
  if (!user) return 0;
  const n = parseBoundedInt(amount, { min: 1, max: 1e7 });
  if (n == null) return 0;
  user.glory = playerGlory(user) + n;
  return n;
}

/** Рейтинг альянса — сумма славы участников. */
function allianceGlory(memberUsers = []) {
  return memberUsers.reduce((sum, u) => sum + playerGlory(u), 0);
}

/**
 * План передачи славы по итогам войны.
 *
 * @param {object} opts
 * @param {Array<{userId: string, glory: number}>} opts.losers   участники проигравшей стороны
 * @param {Array<{userId: string, damage: number}>} opts.winners участники победившей стороны
 * @returns {{pool: number, from: Object<string, number>, to: Object<string, number>}}
 *
 * Правила, которые здесь закреплены:
 *   • пул считается от славы УЧАСТНИКОВ войны, а не всего состава: иначе
 *     страдали бы те, кто в войне не участвовал;
 *   • списание пропорционально славе — у кого её нет, тот ничего не теряет и
 *     никто не уходит в минус;
 *   • выплата — по доле урона с надбавкой первой тройке и скидкой последней;
 *   • тот, кто не нанёс урона, не получает ничего;
 *   • сумма выплат равна пулу ровно: остаток округления добирает первый.
 */
function planWarGloryTransfer({ losers = [], winners = [] } = {}) {
  const loserRows = losers
    .map((r) => ({ userId: r.userId, glory: Math.max(0, Math.floor(r.glory || 0)) }))
    .filter((r) => r.userId && r.glory > 0);
  const totalLoserGlory = loserRows.reduce((s, r) => s + r.glory, 0);
  const pool = Math.floor(totalLoserGlory * WAR_GLORY_TRANSFER_PCT);
  if (pool <= 0) return { pool: 0, from: {}, to: {} };

  // ── Списание: пропорционально славе, с добором остатка на самом «богатом» ──
  const from = {};
  let taken = 0;
  const byGlory = [...loserRows].sort((a, b) => b.glory - a.glory);
  byGlory.forEach((row, i) => {
    const share = i === byGlory.length - 1
      ? pool - taken
      : Math.min(row.glory, Math.round((pool * row.glory) / totalLoserGlory));
    const amount = Math.max(0, Math.min(row.glory, share));
    if (amount > 0) {
      from[row.userId] = amount;
      taken += amount;
    }
  });
  // Если из-за ограничения «не ниже нуля» набрали меньше пула — пул ужимаем до
  // реально снятого: раздать больше, чем отняли, нельзя.
  const realPool = taken;
  if (realPool <= 0) return { pool: 0, from: {}, to: {} };

  // ── Выплата: доля урона × коэффициент места ──
  const winnerRows = winners
    .map((r) => ({ userId: r.userId, damage: Math.max(0, Math.floor(r.damage || 0)) }))
    .filter((r) => r.userId && r.damage > 0)
    .sort((a, b) => b.damage - a.damage);
  if (!winnerRows.length) return { pool: 0, from: {}, to: {} };

  const weights = winnerRows.map((row, i) => {
    const fromEnd = winnerRows.length - 1 - i;
    let mult = 1;
    if (i < TOP_COUNT) mult = TOP_SHARE_MULT;
    // Последняя тройка получает меньше — но только если она не пересекается с
    // первой: в войне из четырёх человек «топ-3» и «низ-3» иначе наложились бы.
    else if (fromEnd < BOTTOM_COUNT) mult = BOTTOM_SHARE_MULT;
    return row.damage * mult;
  });
  const weightSum = weights.reduce((s, w) => s + w, 0) || 1;

  const to = {};
  let paid = 0;
  winnerRows.forEach((row, i) => {
    const amount = i === winnerRows.length - 1
      ? realPool - paid
      : Math.round((realPool * weights[i]) / weightSum);
    if (amount > 0) {
      to[row.userId] = amount;
      paid += amount;
    }
  });

  return { pool: realPool, from, to };
}

/**
 * Записать план в журнал альянса. Журнал общий (лежит в blob гильдии) и
 * применяется каждым игроком САМОСТОЯТЕЛЬНО при следующем заходе — так мы не
 * пишем в чужие профили из одного запроса, что на serverless всегда риск
 * потерять чужой прогресс.
 */
function pushGloryLedger(guild, entry) {
  if (!guild || !entry?.warId) return;
  if (!Array.isArray(guild.gloryLedger)) guild.gloryLedger = [];
  if (guild.gloryLedger.some((row) => row.warId === entry.warId)) return;
  guild.gloryLedger.push(entry);
  // Держим короткий хвост: старые записи уже применены всеми, кто заходил.
  guild.gloryLedger = guild.gloryLedger.slice(-5);
}

/**
 * Применить к игроку всё, что ему причитается по журналу его альянса.
 * Идемпотентно: каждая война отмечается в профиле игрока.
 */
function applyPendingGlory(user, guild) {
  if (!user || !guild || !Array.isArray(guild.gloryLedger)) return 0;
  if (!Array.isArray(user.gloryLedgerApplied)) user.gloryLedgerApplied = [];
  let delta = 0;
  for (const row of guild.gloryLedger) {
    if (!row?.warId || user.gloryLedgerApplied.includes(row.warId)) continue;
    const gain = Math.floor(row.to?.[user.id] || 0);
    const loss = Math.floor(row.from?.[user.id] || 0);
    if (gain || loss) {
      user.glory = Math.max(0, playerGlory(user) + gain - loss);
      delta += gain - loss;
    }
    user.gloryLedgerApplied.push(row.warId);
  }
  // Отметок храним столько же, сколько записей журнала, плюс запас.
  if (user.gloryLedgerApplied.length > 20) {
    user.gloryLedgerApplied = user.gloryLedgerApplied.slice(-20);
  }
  return delta;
}

module.exports = {
  GLORY_PVP_WIN_STRONGER,
  GLORY_PVP_WIN_EVEN,
  GLORY_PVP_WIN_WEAKER,
  GLORY_EVEN_BAND,
  WAR_GLORY_TRANSFER_PCT,
  TOP_SHARE_MULT,
  BOTTOM_SHARE_MULT,
  TOP_COUNT,
  BOTTOM_COUNT,
  gloryForPvpWin,
  playerGlory,
  addPlayerGlory,
  allianceGlory,
  planWarGloryTransfer,
  pushGloryLedger,
  applyPendingGlory,
};
