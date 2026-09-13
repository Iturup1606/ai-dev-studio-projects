/**
 * Откат звёзд, поднятых на баге «звезда только за пыль» (2026-09-13).
 *
 * Коммит 2dd2576e (ушёл на прод 2026-09-13 12:53 МСК) перевёл
 * /api/hero/star-up на одну пыль и забыл карты героя — эпик/легенду/мифик
 * можно было поднять до максимума без единой карты. Решение владельца: «убрать
 * у них звёзды последние 2 часа».
 *
 * Как находим баговые звёзды — по журналу ресурсов игрока
 * (user.security.resourcesLog, запись hero_star_up):
 *   • баговая версия писала meta { heroUid, stars, dust } — поле `stars` есть;
 *   • версия до бага писала meta { heroUid } — `stars` нет;
 *   • исправленная версия пишет ещё и `cards`.
 * Значит баговая звезда = hero_star_up с meta.stars и без meta.cards. Время —
 * только страховка (не раньше выкладки).
 *
 * Что делаем: снимаем эти звёзды (не ниже 1★) и возвращаем пыль, заплаченную
 * именно за снятые звёзды, — игрок платил честно, ошибка наша. Одноразово:
 * флаг starUpBugRollbackV1 в профиле.
 *
 * Ограничение: журнал игрока держит последние 200 записей. У очень активного
 * игрока баговая запись могла вытесниться — такие профили planStarUpBugRollback
 * помечает `logMayBeTruncated`, админ-роут выдаёт их списком для ручной проверки.
 */
const { applyResourceChange } = require('./anti-cheat/resource-ledger');
const { MAX_RESOURCE_LOG } = require('./anti-cheat/security-profile');

// 12:50 МСК 2026-09-13 — за три минуты до выкладки 2dd2576e.
const STAR_UP_BUG_FROM = Date.UTC(2026, 8, 13, 9, 50);
const ROLLBACK_FLAG = 'starUpBugRollbackV1';

function isBugStarUp(entry) {
  return !!entry
    && entry.actionType === 'hero_star_up'
    && entry.meta && entry.meta.stars != null && entry.meta.cards == null
    && Number(entry.createdAt) >= STAR_UP_BUG_FROM;
}

function entryDust(entry) {
  const fromMeta = Number(entry.meta?.dust);
  if (fromMeta > 0) return fromMeta;
  return Math.max(0, -(Number(entry.deltas?.heroDust) || 0));
}

/**
 * Что снять и сколько вернуть — без изменений профиля (для dry-run).
 * @returns {{ heroes: Array<{ hero, uid, stars, dust }>, stars: number, dust: number, logMayBeTruncated: boolean }}
 */
function planStarUpBugRollback(u) {
  const log = Array.isArray(u?.security?.resourcesLog) ? u.security.resourcesLog : [];
  // Журнал ведётся unshift'ом — свежие записи первыми. Снимаем верхние звёзды,
  // значит и пыль возвращаем за самые свежие (самые дорогие) записи.
  const byHero = new Map();
  for (const e of log) {
    if (!isBugStarUp(e)) continue;
    const uid = e.meta.heroUid;
    if (!byHero.has(uid)) byHero.set(uid, []);
    byHero.get(uid).push(e);
  }
  const heroes = [];
  let stars = 0;
  let dust = 0;
  for (const [uid, entries] of byHero) {
    const hero = (u.heroes || []).find((h) => h && h.uid === uid);
    if (!hero) continue; // героя нет — снимать нечего, пыль не возвращаем
    const take = Math.min(entries.length, Math.max(0, (Number(hero.stars) || 1) - 1));
    if (!take) continue;
    const refund = entries.slice(0, take).reduce((s, e) => s + entryDust(e), 0);
    heroes.push({ hero, uid, templateId: hero.templateId, from: hero.stars, stars: take, dust: refund });
    stars += take;
    dust += refund;
  }
  const oldest = log[log.length - 1];
  const logMayBeTruncated = log.length >= MAX_RESOURCE_LOG
    && Number(oldest?.createdAt) > STAR_UP_BUG_FROM;
  return { heroes, stars, dust, logMayBeTruncated };
}

/** Снять баговые звёзды и вернуть пыль. Повторный вызов — no-op (флаг). */
function applyStarUpBugRollbackOnce(u) {
  if (!u || typeof u !== 'object' || u[ROLLBACK_FLAG]) {
    return { applied: false, heroes: 0, stars: 0, dust: 0 };
  }
  const plan = planStarUpBugRollback(u);
  for (const p of plan.heroes) p.hero.stars = p.from - p.stars;
  if (plan.dust > 0) {
    applyResourceChange(u, { heroDust: plan.dust }, {
      actionType: 'star_up_bug_rollback',
      meta: { heroes: plan.heroes.map((p) => ({ heroUid: p.uid, stars: p.stars, dust: p.dust })) },
    });
  }
  u[ROLLBACK_FLAG] = true;
  return { applied: true, heroes: plan.heroes.length, stars: plan.stars, dust: plan.dust };
}

module.exports = {
  STAR_UP_BUG_FROM,
  ROLLBACK_FLAG,
  isBugStarUp,
  planStarUpBugRollback,
  applyStarUpBugRollbackOnce,
};
