/**
 * READ-ONLY аудит потерянных призывов (гонка подмены users[id], прод 1.9.69+).
 *
 * Идея: глобальный журнал ресурсов (Redis LIST aob:security:resource-log) —
 * append-only и переживает откат профиля. Per-user журнал
 * (user.security.resourcesLog) живёт ВНУТРИ профиля и откатывается вместе с
 * ним. Запись призыва, которая есть в глобальном журнале, но отсутствует в
 * per-user (по requestId), — призыв, чья мутация профиля потеряна.
 *
 * Ничего не пишет в KV. Запуск: node scripts/lost-summons-audit.js
 */
const path = require('path');

const { loadLocalEnv } = require('../backend/load-env');
loadLocalEnv();

const { Redis } = require(path.join(__dirname, '..', 'backend', 'node_modules', '@upstash', 'redis'));

const RESOURCE_LOG_KEY = 'aob:security:resource-log';
const SUMMON_ACTIONS = new Set([
  'summon_gold_pay',       // золотой алтарь (пити /40)
  'summon_pay_crystals',   // кристальный призыв
  'summon_pay_cards',      // призыв за карты
  'summon_buy_card_gold',  // докупка карты призыва за золото
]);
const PER_USER_LOG_CAP = 200; // MAX_RESOURCE_LOG в anti-cheat/security-profile.js

async function main() {
  const url = process.env.KV_REST_API_URL;
  const token = process.env.KV_REST_API_TOKEN;
  if (!url || !token) {
    console.error('Нет KV_REST_API_URL/KV_REST_API_TOKEN — проверь backend/.env');
    process.exit(1);
  }
  const redis = new Redis({ url, token });

  // ── 1. Глобальный журнал целиком (кап 2000, ~1,2 МБ) ──
  const raw = await redis.lrange(RESOURCE_LOG_KEY, 0, -1);
  const entries = raw
    .map((r) => { try { return typeof r === 'string' ? JSON.parse(r) : r; } catch { return null; } })
    .filter((e) => e && e.userId && e.actionType);

  if (!entries.length) {
    console.log('Журнал пуст — окно наблюдения отсутствует.');
    return;
  }
  const ts = entries.map((e) => e.createdAt || 0).filter(Boolean);
  const oldest = new Date(Math.min(...ts)).toISOString();
  const newest = new Date(Math.max(...ts)).toISOString();
  const windowH = ((Math.max(...ts) - Math.min(...ts)) / 3600000).toFixed(1);
  console.log(`Журнал: ${entries.length} записей, окно ${oldest} .. ${newest} (${windowH} ч)`);

  // ── 2. Призывы по игрокам ──
  const summonByUser = new Map();
  for (const e of entries) {
    if (!SUMMON_ACTIONS.has(e.actionType)) continue;
    if (!summonByUser.has(e.userId)) summonByUser.set(e.userId, []);
    summonByUser.get(e.userId).push(e);
  }
  console.log(`Записей призывов: ${[...summonByUser.values()].reduce((n, a) => n + a.length, 0)}, игроков: ${summonByUser.size}\n`);

  // ── 3. Сверка с per-user журналом внутри профиля ──
  const victims = [];
  for (const [userId, userEntries] of summonByUser) {
    const profile = await redis.get(`aob:user:${userId}`);
    if (!profile) { console.log(`! ${userId}: профиль не найден в KV (записей призывов: ${userEntries.length})`); continue; }
    const user = typeof profile === 'string' ? JSON.parse(profile) : profile;
    const perUserLog = user?.security?.resourcesLog || [];
    const perUserReqIds = new Set(perUserLog.map((e) => e && e.requestId).filter(Boolean));

    const lost = userEntries.filter((e) => e.requestId && !perUserReqIds.has(e.requestId));
    if (!lost.length) continue;

    const atCap = perUserLog.length >= PER_USER_LOG_CAP;
    victims.push({
      userId,
      nick: user.firstName || null,
      lostCount: lost.length,
      lost: lost.map((e) => ({
        at: new Date(e.createdAt).toISOString(),
        actionType: e.actionType,
        deltas: e.deltas,
        requestId: e.requestId,
        meta: e.meta || null,
      })),
      summonEntriesTotal: userEntries.length,
      perUserLogLen: perUserLog.length,
      uncertain: atCap, // журнал на капе — пропуск мог быть легитимным вытеснением
      goldSummonPity: user.goldSummonPity ?? null,
      summonStats: user.summonStats || null,
    });
  }

  // ── 4. Отчёт ──
  if (!victims.length) {
    console.log('Пострадавших не найдено: все записи призывов из глобального журнала присутствуют в per-user журналах.');
    return;
  }
  console.log(`ПОСТРАДАВШИЕ (призыв есть в глобальном журнале, отсутствует в профиле): ${victims.length}\n`);
  for (const v of victims) {
    console.log(`— ${v.userId}${v.nick ? ` (${v.nick})` : ''}: потеряно записей: ${v.lostCount} из ${v.summonEntriesTotal}` +
      `${v.uncertain ? ' [НЕТОЧНО: per-user журнал на капе 200, возможно вытеснение]' : ''}`);
    console.log(`  goldSummonPity сейчас: ${v.goldSummonPity}, summonStats: ${JSON.stringify(v.summonStats)}`);
    for (const l of v.lost) {
      console.log(`  • ${l.at} ${l.actionType} deltas=${JSON.stringify(l.deltas)} req=${l.requestId}${l.meta ? ` meta=${JSON.stringify(l.meta)}` : ''}`);
    }
    console.log('');
  }
}

main().catch((e) => { console.error('Аудит упал:', e); process.exit(1); });
