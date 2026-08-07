/**
 * READ-ONLY: масштаб 4-свойственных эпиков в прод KV (экономическая дыра
 * 1.9.71, epic: 3 → 4 свойства; откат — hotfix/epic-stats-rollback).
 *
 * Считает по всем профилям: сколько эпических предметов имеют 4 свойства,
 * у скольких игроков, распределение по игрокам, и по itemUid-времени —
 * когда появились (itemUid = eq_<Date.now()>_<rand>). Предметы с uid
 * СТАРШЕ деплоя 1.9.71 — легаси-эпики, долитые четвёртым свойством при
 * первой нормализации после выката (ensureRarityPropCount только доливает).
 *
 * Ничего не пишет. Запуск: node scripts/epic-4props-audit.js
 */
const path = require('path');

const ROOT = path.join(__dirname, '..');
require(path.join(ROOT, 'backend/load-env')).loadLocalEnv();

const { ownedItems } = require(path.join(ROOT, 'backend/equipment-items'));
const { RECIPE_BY_ID } = require(path.join(ROOT, 'backend/equipment-data'));

const uidTs = (itemUid) => {
  const m = /^eq_(\d{10,})_/.exec(String(itemUid || ''));
  return m ? Number(m[1]) : null;
};

(async () => {
  const storage = require(path.join(ROOT, 'backend/storage'));
  const all = await storage.loadAllUsers();
  const users = all ? Object.values(all) : [];
  console.log(`Профилей: ${users.length}`);

  const DEPLOY_1971 = Date.parse('2026-08-06T21:00:00Z');
  const HOTFIX_PUSH = Date.parse('2026-08-07T05:40:00Z');
  const inWindow = (ts) => ts && ts >= DEPLOY_1971 && ts < HOTFIX_PUSH;

  let epicsTotal = 0;
  let epics4 = 0;
  let epicsGt4 = 0;
  const perPlayer = new Map(); // userId -> { count, minTs, maxTs }
  const windowByPlayer = new Map(); // userId -> { epic4: n, epicAny: n, anyRarity: n }
  const timestamps = [];

  for (const u of users) {
    let items;
    try { items = ownedItems(u); } catch { continue; }
    for (const it of items) {
      const recipe = RECIPE_BY_ID[it.recipeId];
      const rarity = recipe?.rarity || it.roll?.rarity || null;
      const ts = uidTs(it.itemUid);
      if (inWindow(ts)) {
        const w = windowByPlayer.get(u.id) || { epic4: 0, epicAny: 0, anyRarity: 0 };
        w.anyRarity += 1;
        if (rarity === 'epic') w.epicAny += 1;
        windowByPlayer.set(u.id, w);
      }
      if (rarity !== 'epic') continue;
      const propsLen = Array.isArray(it.roll?.props) ? it.roll.props.length : 0;
      epicsTotal += 1;
      if (propsLen === 4) {
        epics4 += 1;
        if (ts) timestamps.push(ts);
        if (inWindow(ts)) windowByPlayer.get(u.id).epic4 += 1;
        const p = perPlayer.get(u.id) || { count: 0, minTs: null, maxTs: null };
        p.count += 1;
        if (ts) { p.minTs = Math.min(p.minTs ?? ts, ts); p.maxTs = Math.max(p.maxTs ?? ts, ts); }
        perPlayer.set(u.id, p);
      } else if (propsLen > 4) {
        epicsGt4 += 1;
      }
    }
  }

  // Распределение: сколько игроков держит 1, 2, 3... таких предметов.
  const hist = new Map();
  for (const p of perPlayer.values()) hist.set(p.count, (hist.get(p.count) || 0) + 1);
  const histRows = [...hist.entries()].sort((a, b) => a[0] - b[0]);

  // Раскол по itemUid-времени: uid СТАРШЕ границы деплоя — легаси-эпик,
  // долитый 4-м свойством при первом входе после выката; uid младше —
  // скрафчен уже под дырой. (Константы границ объявлены выше, до цикла.)
  let legacyToppedUp = 0;
  let craftedUnderHole = 0;
  let craftedAfterHotfix = 0;
  for (const ts of timestamps) {
    if (ts < DEPLOY_1971) legacyToppedUp += 1;
    else if (ts < HOTFIX_PUSH) craftedUnderHole += 1;
    else craftedAfterHotfix += 1;
  }

  const top = [...perPlayer.entries()].sort((a, b) => b[1].count - a[1].count).slice(0, 10);
  timestamps.sort((a, b) => a - b);

  console.log(JSON.stringify({
    epicsTotal,
    epic4props: epics4,
    epicGt4props: epicsGt4,
    playersAffected: perPlayer.size,
    shareOfEpics: epicsTotal ? Number((epics4 / epicsTotal).toFixed(3)) : 0,
    distribution: histRows.map(([items, players]) => ({ items, players })),
    topHolders: top.map(([id, p]) => ({
      userId: id, count: p.count,
      first: p.minTs ? new Date(p.minTs).toISOString() : null,
      last: p.maxTs ? new Date(p.maxTs).toISOString() : null,
    })),
    firstSeen: timestamps.length ? new Date(timestamps[0]).toISOString() : null,
    lastSeen: timestamps.length ? new Date(timestamps[timestamps.length - 1]).toISOString() : null,
    noTimestampItems: epics4 - timestamps.length,
    splitByUidTime: {
      boundaryDeploy1971: '2026-08-06T21:00:00Z (окно деплоя 20:53–01:20 UTC)',
      boundaryHotfixPush: '2026-08-07T05:40:00Z',
      legacyToppedUp,
      craftedUnderHole,
      craftedAfterHotfix,
    },
    // Активность в окне дыры по игрокам: скрафчено эпиков-4, эпиков всего,
    // предметов любой редкости (по itemUid-времени).
    windowByPlayer: [...windowByPlayer.entries()]
      .map(([userId, w]) => ({ userId, ...w }))
      .sort((a, b) => b.epic4 - a.epic4 || b.anyRarity - a.anyRarity),
  }, null, 2));
})().catch((e) => { console.error('Ошибка:', e); process.exit(1); });
