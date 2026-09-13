/**
 * Откат звёзд, поднятых по заниженной цене 13.09.2026.
 *
 * Правильная цена звезды (решение владельца): N карт этого героя + N карт
 * других героев той же редкости + пыль (N = текущие звёзды). Два окна, когда
 * прод брал меньше:
 *
 *   V1 — с 12:53 МСК (коммит 2dd2576e): только пыль, без карт.
 *        Журнал: hero_star_up, meta { heroUid, stars, dust } — без `cards`.
 *   V2 — с 14:41 МСК (коммит 9dc1fc45): пыль + карты героя, без карт других
 *        героев. Журнал: meta { …, cards } — без `otherCards`.
 *
 * Правильная версия пишет и `cards`, и `otherCards` — её записи не трогаем,
 * как и записи до бага (meta { heroUid } без `stars`). Время — только страховка.
 *
 * Что делаем: снимаем такие звёзды (не ниже 1★) и возвращаем всё, что за них
 * взяли: пыль, а в окне V2 ещё и карты героя. Игрок платил честно, ошибка
 * наша — он может сразу поднять звезду заново по правильной цене. Каждое окно
 * одноразово (свой флаг в профиле).
 *
 * Ограничение: журнал игрока держит последние 200 записей. У очень активного
 * игрока запись могла вытесниться — такие профили planStarUpBugRollback
 * помечает `logMayBeTruncated`, админ-роут выдаёт их списком для ручной проверки.
 */
const { applyResourceChange } = require('./anti-cheat/resource-ledger');
const { MAX_RESOURCE_LOG } = require('./anti-cheat/security-profile');
const { backpackAddItem } = require('./backpack');

// 12:50 МСК 2026-09-13 — за три минуты до выкладки 2dd2576e.
const STAR_UP_BUG_FROM = Date.UTC(2026, 8, 13, 9, 50);
// 14:35 МСК — за шесть минут до выкладки 9dc1fc45.
const STAR_UP_NO_OTHER_CARDS_FROM = Date.UTC(2026, 8, 13, 11, 35);

// Порядок важен: снимаем сначала самые свежие звёзды (V2), потом V1 — так
// каждой снятой звезде соответствует ровно её запись и её цена.
const PASSES = Object.freeze([
  {
    flag: 'starUpBugRollbackV2',
    from: STAR_UP_NO_OTHER_CARDS_FROM,
    match: (m) => m.stars != null && m.cards != null && m.otherCards == null,
    refundCards: true,
  },
  {
    flag: 'starUpBugRollbackV1',
    from: STAR_UP_BUG_FROM,
    match: (m) => m.stars != null && m.cards == null,
    refundCards: false,
  },
]);
const ROLLBACK_FLAG = 'starUpBugRollbackV1';
const ROLLBACK_FLAGS = PASSES.map((p) => p.flag);

function isStarUpRollbackDone(u) {
  return !!u && PASSES.every((p) => u[p.flag]);
}

function matchesPass(entry, pass) {
  return !!entry
    && entry.actionType === 'hero_star_up'
    && !!entry.meta && pass.match(entry.meta)
    && Number(entry.createdAt) >= pass.from;
}

function entryDust(entry) {
  const fromMeta = Number(entry.meta?.dust);
  if (fromMeta > 0) return fromMeta;
  return Math.max(0, -(Number(entry.deltas?.heroDust) || 0));
}

/**
 * Одно окно: что снять у каждого героя. starsNow — текущие звёзды с учётом
 * уже спланированных окон (для dry-run без изменения профиля).
 */
function planPass(u, pass, starsNow) {
  const log = Array.isArray(u?.security?.resourcesLog) ? u.security.resourcesLog : [];
  // Журнал ведётся unshift'ом — свежие записи первыми. Снимаем верхние звёзды,
  // значит и возвращаем за самые свежие записи.
  const byHero = new Map();
  for (const e of log) {
    if (!matchesPass(e, pass)) continue;
    const uid = e.meta.heroUid;
    if (!byHero.has(uid)) byHero.set(uid, []);
    byHero.get(uid).push(e);
  }
  const rows = [];
  for (const [uid, entries] of byHero) {
    const hero = (u.heroes || []).find((h) => h && h.uid === uid);
    if (!hero) continue; // героя нет — снимать нечего, ничего не возвращаем
    const cur = starsNow.has(uid) ? starsNow.get(uid) : (Number(hero.stars) || 1);
    const take = Math.min(entries.length, Math.max(0, cur - 1));
    if (!take) continue;
    const taken = entries.slice(0, take);
    rows.push({
      hero,
      uid,
      templateId: hero.templateId,
      from: cur,
      to: cur - take,
      stars: take,
      dust: taken.reduce((s, e) => s + entryDust(e), 0),
      cards: pass.refundCards ? taken.reduce((s, e) => s + Math.max(0, Number(e.meta.cards) || 0), 0) : 0,
    });
    starsNow.set(uid, cur - take);
  }
  return rows;
}

/**
 * Что снять и сколько вернуть по всем ещё не применённым окнам — без
 * изменений профиля (для dry-run).
 */
function planStarUpBugRollback(u) {
  const pending = PASSES.filter((p) => !u?.[p.flag]);
  const starsNow = new Map();
  const merged = new Map();
  for (const pass of pending) {
    for (const row of planPass(u, pass, starsNow)) {
      const prev = merged.get(row.uid);
      if (!prev) { merged.set(row.uid, { ...row }); continue; }
      prev.to = row.to;
      prev.stars += row.stars;
      prev.dust += row.dust;
      prev.cards += row.cards;
    }
  }
  const heroes = [...merged.values()];
  const log = Array.isArray(u?.security?.resourcesLog) ? u.security.resourcesLog : [];
  const oldest = log[log.length - 1];
  const earliest = pending.length ? Math.min(...pending.map((p) => p.from)) : Infinity;
  return {
    heroes,
    stars: heroes.reduce((s, p) => s + p.stars, 0),
    dust: heroes.reduce((s, p) => s + p.dust, 0),
    cards: heroes.reduce((s, p) => s + p.cards, 0),
    logMayBeTruncated: log.length >= MAX_RESOURCE_LOG && Number(oldest?.createdAt) > earliest,
  };
}

/** Снять заниженные звёзды и вернуть заплаченное. Повторный вызов — no-op (флаги). */
function applyStarUpBugRollbackOnce(u) {
  const total = { applied: false, heroes: 0, stars: 0, dust: 0, cards: 0 };
  if (!u || typeof u !== 'object') return total;
  const touched = new Set();
  for (const pass of PASSES) {
    if (u[pass.flag]) continue;
    const rows = planPass(u, pass, new Map());
    let dust = 0;
    for (const r of rows) {
      r.hero.stars = r.to;
      if (r.cards > 0) backpackAddItem(u, 'card', r.templateId, r.cards);
      dust += r.dust;
      touched.add(r.uid);
      total.stars += r.stars;
      total.cards += r.cards;
    }
    if (dust > 0) {
      applyResourceChange(u, { heroDust: dust }, {
        actionType: 'star_up_bug_rollback',
        meta: { pass: pass.flag, heroes: rows.map((r) => ({ heroUid: r.uid, stars: r.stars, dust: r.dust, cards: r.cards })) },
      });
    }
    total.dust += dust;
    u[pass.flag] = true;
    total.applied = true;
  }
  total.heroes = touched.size;
  return total;
}

module.exports = {
  STAR_UP_BUG_FROM,
  STAR_UP_NO_OTHER_CARDS_FROM,
  ROLLBACK_FLAG,
  ROLLBACK_FLAGS,
  isStarUpRollbackDone,
  planStarUpBugRollback,
  applyStarUpBugRollbackOnce,
};
