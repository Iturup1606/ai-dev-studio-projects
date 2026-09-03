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
 *
 * МАСШТАБ (N+1, таймаут-бомба). Раньше каждый участник рейтинга читался и
 * сохранялся по одному: 300 мест = 300 round-trip'ов на чтение + 300 на
 * запись, последовательно. На serverless это не влезало в таймаут функции,
 * заход умирал посередине, а следующий начинал с нуля. Теперь в KV-режиме:
 *
 *  • ЧТЕНИЕ — одним батчем (mget по aob:user:<id>, чанкуется внутри
 *    storage.loadUsersByIds). Промах батча (дыра упавшего чанка) добирается
 *    одиночным loadUser — иначе живого игрока записали бы в user_gone по
 *    дыре mget.
 *  • ЗАПИСЬ — пачками по SAVE_CHUNK параллельно, через CAS с идемпотентным
 *    reapply (§18 AGENTS.md): конфликт версии → свежая копия → если на ней
 *    уже есть профильная отметка, награду выдал параллельный инстанс и мы
 *    ничего не делаем; иначе письмо+отметка накладываются заново. Отметка и
 *    письмо пишутся одной записью профиля, поэтому «отметка есть, письма
 *    нет» на свежей копии невозможно — reapply не дублирует письмо.
 *  • ЧЕКПОИНТ — отдельный ключ aob:world-boss:payout-checkpoint:<date>
 *    (TTL 14 дней), пишется после КАЖДОЙ пачки сохранений. Обрыв (таймаут
 *    лямбды) теряет не больше одной пачки: повторный запуск продолжает с
 *    места обрыва, а не с нуля. Чекпоинт — ОПТИМИЗАЦИЯ, а не истина: истина
 *    остаётся в профильных отметках, поэтому потерянный/протухший чекпоинт
 *    безопасен, а запись чужой версии читается как «записи нет» (§17).
 *    Ключ живёт ОТДЕЛЬНО от игровых сущностей — per-run прогрессу не место
 *    в блобе события (§19).
 *
 * Вне KV (локальный file-mode, тесты с моковыми deps) всё работает по-прежнему
 * построчно: там loadUser/saveUser и так читают память процесса.
 */

const { rankRewardFor, WORLD_BOSSES } = require('./world-boss');
const storage = require('./storage');

/** Сколько игроков разбираем за один заход. Остальные уедут следующим. */
const PAYOUT_BATCH = 300;
/** Сколько профилей сохраняем параллельно одной пачкой. */
const SAVE_CHUNK = 25;
/** Версия записи чекпоинта (§17: чужая версия = записи нет). */
const CHECKPOINT_VERSION = 2;
/** Чекпоинт нужен, пока идёт добор рейтинга; две недели — с запасом. */
const CHECKPOINT_TTL_SEC = 14 * 86400;
const CHECKPOINT_PREFIX = 'aob:world-boss:payout-checkpoint:';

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
 * Чекпоинт в KV: прогресс разбора одних суток. Отдельный ключ с TTL —
 * per-run состояние не живёт в блобе события (§19) и не мусорит вечно.
 */
const kvCheckpointStore = {
  async load(date) {
    const redis = storage.getRedis();
    if (!redis) return null;
    const raw = await redis.get(CHECKPOINT_PREFIX + date);
    const cp = typeof raw === 'string' ? JSON.parse(raw) : raw;
    // Запись чужой версии = записи нет (§17.2): заход начнётся заново,
    // это безопасно — решающая проверка всё равно по профилю.
    if (!cp || cp.version !== CHECKPOINT_VERSION) return null;
    return cp;
  },
  async save(date, cp) {
    const redis = storage.getRedis();
    if (!redis) return;
    await redis.set(CHECKPOINT_PREFIX + date, JSON.stringify(cp), { ex: CHECKPOINT_TTL_SEC });
  },
};

async function checkpointLoad(store, date) {
  if (!store) return null;
  try {
    const cp = await store.load(date);
    if (cp && cp.version === CHECKPOINT_VERSION && Array.isArray(cp.processed)) return cp;
  } catch { /* ошибка чтения чекпоинта = полный заход, это безопасно */ }
  return null;
}

async function checkpointSave(store, date, processed, now, frozenRanking = null) {
  if (!store) return;
  try {
    await store.save(date, {
      version: CHECKPOINT_VERSION, date, processed: [...processed], updatedAt: now,
      // Замороженный снапшот рейтинга: все заходы и пачки суток платят СТРОГО
      // по нему. Без заморозки rebuild рейтинга merge'ом между пачками давал
      // разные места разным игрокам за один и тот же день (аудит 03.09).
      ...(frozenRanking ? { frozenRanking } : {}),
    });
  } catch { /* потеря чекпоинта безопасна: истина — профильные отметки */ }
}

/**
 * CAS-сохранение чужого профиля с идемпотентным reapply (§18 AGENTS.md,
 * образец — saveSecondaryUser в server.js; локальная копия нужна, чтобы не
 * тянуть server.js). Конфликт версии → свежая копия из KV → reapply:
 * вернул false (профильная отметка уже есть — выдал параллельный инстанс),
 * значит записывать нечего, отвечаем parallel:true.
 */
async function saveProfileCasDefault(userId, user, reapply) {
  try {
    await storage.saveUser(userId, user);
    return { ok: true };
  } catch (e) {
    if (e?.code !== 'STORAGE_CONFLICT') throw e;
    const fresh = await storage.loadUser(userId);
    if (!fresh) throw e; // профиль удалился между чтением и записью — честный fail
    if (!reapply(fresh)) return { ok: true, parallel: true };
    // Повторный конфликт уже не пережёвываем — честный fail, следующий заход
    // попробует снова (награда не отмечена выданной).
    await storage.saveUser(userId, fresh);
    return { ok: true, retried: true };
  }
}

/**
 * Пачечное сохранение выдач: SAVE_CHUNK профилей параллельно, результат
 * применяется в порядке рейтинга — отчёт и rankClaimed детерминированы даже
 * при разном времени ответа KV. Чекпоинт пишется после КАЖДОЙ пачки: обрыв
 * теряет не больше одной пачки прогресса.
 */
async function flushSaveTasks(tasks, { casSave, cpStore, out, processed, now, frozenRanking = null }) {
  const date = tasks[0].state.date;
  for (let i = 0; i < tasks.length; i += SAVE_CHUNK) {
    const chunk = tasks.slice(i, i + SAVE_CHUNK);
    const results = await Promise.all(chunk.map(async (t) => {
      try {
        const res = await casSave(t.row.userId, t.user, t.reapply);
        return { t, ok: true, parallel: Boolean(res && res.parallel) };
      } catch (e) {
        return { t, ok: false, error: (e && e.message) || String(e) };
      }
    }));
    for (const r of results) {
      const { t } = r;
      if (!r.ok) {
        // Награда НЕ отмечена выданной: следующий заход попробует снова.
        // Письмо жило только на батч-копии и не сохранилось — дубля не будет.
        out.failed.push({ userId: t.row.userId, date, rank: t.row.rank, reason: 'deliver_failed', error: r.error });
        continue;
      }
      t.state.rankClaimed[t.row.userId] = true;
      processed.add(t.row.userId);
      if (r.parallel) {
        // CAS-повтор увидел профильную отметку: выдал параллельный инстанс.
        out.skipped.push({ userId: t.row.userId, date, reason: 'already_paid' });
        continue;
      }
      const rec = { userId: t.row.userId, date, rank: t.row.rank, mailId: t.mailId };
      out.paid.push(rec);
      if (t.orphan) out.orphanRepaid.push(rec);
    }
    await checkpointSave(cpStore, date, processed, now, frozenRanking);
  }
}

/**
 * Разобрать закрытые рейтинги и разослать награды.
 *
 * @param {object} world состояние события (current/previous)
 * @param {object} deps
 * @param {(id:string)=>Promise<object|null>} deps.loadUser профиль в свежем виде
 * @param {(id:string)=>Promise<any>} deps.saveUser сохранение профиля
 * @param {Function} deps.deliverRewardMail почта
 * @param {(ids:string[])=>Promise<Map<string,object>|object>} [deps.loadUsersBatch]
 *   батч-загрузка профилей (KV: mget). Без неё в KV-режиме берётся
 *   storage.loadUsersByIds, вне KV — построчный loadUser.
 * @param {(id:string, user:object, reapply:Function)=>Promise<object>} [deps.saveUserCas]
 *   CAS-сохранение с идемпотентным reapply. Без него в KV-режиме — локальный
 *   saveProfileCasDefault, вне KV — прежний построчный saveUser.
 * @param {{load:(date:string)=>Promise<object|null>, save:(date:string, cp:object)=>Promise<any>}} [deps.checkpoint]
 *   хранилище чекпоинта прогресса (резюме после обрыва). Без него в
 *   KV-режиме — ключ aob:world-boss:payout-checkpoint:<date>.
 * @returns {Promise<{paid:Array,failed:Array,skipped:Array,truncated:number}>}
 */
async function payoutClosedRankings(world, {
  loadUser, saveUser, deliverRewardMail, now = Date.now(), log = null,
  loadUsersBatch = null, saveUserCas = null, checkpoint = null,
} = {}) {
  const out = { paid: [], failed: [], skipped: [], truncated: 0, orphanRepaid: [] };
  if (!world || typeof loadUser !== 'function' || typeof saveUser !== 'function'
      || typeof deliverRewardMail !== 'function') {
    return out;
  }

  const batchLoad = typeof loadUsersBatch === 'function'
    ? loadUsersBatch
    : (storage.useKv ? (ids) => storage.loadUsersByIds(ids) : null);
  const casSave = typeof saveUserCas === 'function'
    ? saveUserCas
    : (storage.useKv ? saveProfileCasDefault : null);
  const cpStore = checkpoint || (storage.useKv ? kvCheckpointStore : null);

  for (const state of [world.previous, world.current]) {
    if (!state?.closed || !Array.isArray(state.ranking) || !state.ranking.length) continue;
    const bossName = (WORLD_BOSSES.find((b) => b.id === state.bossId) || {}).name || '';
    state.rankClaimed = state.rankClaimed || {};

    // Прогресс прошлых заходов: разобранных пропускаем, не читая профиль.
    const cp = await checkpointLoad(cpStore, state.date);
    const processed = new Set(cp?.processed || []);
    // Снапшот рейтинга для ВСЕХ выплат суток: первый заход замораживает
    // список в чекпоинте, дальше платим строго по нему — поздний merge,
    // пересобравший state.ranking, не должен менять места между пачками.
    const frozenRanking = (Array.isArray(cp?.frozenRanking) && cp.frozenRanking.length)
      ? cp.frozenRanking
      : state.ranking;
    const rows = frozenRanking.filter((row) => {
      // Стадия после разового добора — дешёвый пропуск по state-флагу.
      if (state.rankClaimed[row.userId] && state.orphanSweepDone) return false;
      return !processed.has(row.userId);
    });

    // Батч-загрузка кандидатов одним mget. Берём не больше бюджета захода —
    // дальше PAYOUT_BATCH строки всё равно не дойдут.
    let prefetched = null;
    if (batchLoad && rows.length) {
      try {
        const loaded = await batchLoad(rows.slice(0, PAYOUT_BATCH).map((row) => row.userId));
        prefetched = loaded instanceof Map ? loaded : new Map(Object.entries(loaded || {}));
      } catch (e) {
        // Батч недоступен — построчный фолбэк ниже, заход не роняем.
        if (log) log('[world-boss][rank-payout][batch-load-failed]', e.message);
      }
    }

    const tasks = []; // выдачи к пачечному сохранению (KV-путь)
    // Бюджет захода: оплаченные + сломанные + уже стоящие в очереди на
    // сохранение. На построчном пути tasks пуст — формула совпадает с прежней.
    const attempted = () => out.paid.length + out.failed.length + tasks.length;

    for (const row of rows) {
      if (attempted() >= PAYOUT_BATCH) { out.truncated += 1; continue; }

      let user = null;
      if (prefetched && prefetched.has(row.userId) && prefetched.get(row.userId)) {
        user = prefetched.get(row.userId);
      } else {
        // Промах батча (дыра упавшего чанка, строка за пределами префетча) —
        // одиночное чтение, чтобы не записать живого игрока в user_gone по
        // дыре mget.
        try {
          user = await loadUser(row.userId);
        } catch (e) {
          out.failed.push({ userId: row.userId, date: state.date, reason: 'load_failed', error: e.message });
          continue;
        }
      }
      if (!user) {
        // Профиля больше нет — отмечаем в событии, иначе каждый заход будет
        // спотыкаться об эту строку и никогда не дойдёт до живых игроков.
        state.rankClaimed[row.userId] = true;
        processed.add(row.userId);
        out.skipped.push({ userId: row.userId, date: state.date, reason: 'user_gone' });
        continue;
      }
      // РЕШАЮЩАЯ проверка — профиль игрока (шапка модуля), а не state-флаг:
      // он только для экрана и старого ручного роута.
      if (alreadyPaid(user, state.date)) {
        state.rankClaimed[row.userId] = true;
        processed.add(row.userId);
        out.skipped.push({ userId: row.userId, date: state.date, reason: 'already_paid' });
        continue;
      }
      // state.rankClaimed=true БЕЗ профильной отметки: либо игрок забрал
      // награду вручную (claim-rank → запись в леджере), либо сирота бага —
      // раньше таких пропускали навсегда, и награда умирала.
      const orphan = Boolean(state.rankClaimed[row.userId]);
      if (orphan && manuallyClaimed(user, state.date)) {
        processed.add(row.userId);
        out.skipped.push({ userId: row.userId, date: state.date, reason: 'manual_claim' });
        continue;
      }

      const reward = rankRewardFor(row.rank);
      if (!reward) {
        processed.add(row.userId);
        out.skipped.push({ userId: row.userId, date: state.date, reason: 'no_reward' });
        continue;
      }

      const payload = { ...mailPayload(reward, { bossName, rank: row.rank, date: state.date }), now };

      if (!casSave) {
        // Построчный путь (file-mode, тесты): письмо → сохранение → отметка.
        try {
          const mailId = deliverRewardMail(user, payload);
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
        continue;
      }

      // KV-путь: письмо и отметка — на батч-копии профиля, сохранение уедет
      // пачкой после цикла. Промах сохранения не оставляет следов в KV, поэтому
      // повторный заход не создаст дубль письма.
      const mailId = deliverRewardMail(user, payload);
      if (!mailId) { out.skipped.push({ userId: row.userId, date: state.date, reason: 'empty_reward' }); continue; }
      markPaid(user, state.date);
      const task = { row, state, user, mailId, orphan, reapply: null };
      // Идемпотентный reapply для CAS-повтора (§18.3): свежая копия уже с
      // профильной отметкой = награду выдал параллельный инстанс — не дублируем.
      task.reapply = (fresh) => {
        if (alreadyPaid(fresh, state.date)) return false;
        const mid = deliverRewardMail(fresh, payload);
        if (!mid) return false;
        markPaid(fresh, state.date);
        task.mailId = mid;
        return true;
      };
      tasks.push(task);
    }

    if (tasks.length) await flushSaveTasks(tasks, { casSave, cpStore, out, processed, now, frozenRanking });
    // Финальный снимок: фиксируем и пропущенные строки (user_gone, manual_claim
    // и т.п.) — без этого следующий заход перечитывал бы их профили заново.
    await checkpointSave(cpStore, state.date, processed, now, frozenRanking);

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

module.exports = {
  payoutClosedRankings, payoutPending, alreadyPaid, markPaid, manuallyClaimed, claimKey,
  PAYOUT_BATCH, SAVE_CHUNK, CHECKPOINT_VERSION, CHECKPOINT_PREFIX,
};
