/**
 * Аналитика денег + обращения игроков (поддержка).
 *
 * Деньги: панель показывала только суммарные значения — не было видно динамики
 * по дням, ARPU/ARPPU, конверсии в платящих и доли повторных покупок. Без этого
 * нельзя понять, растёт монетизация или падает.
 *
 * Обращения: игроку было некуда написать, кроме внешних каналов. Тикет живёт в
 * профиле (user.supportTickets), ответ уходит обычным игровым письмом — отдельной
 * инфраструктуры переписки не заводим.
 */
const { displayLordName } = require('./lord-name');

const DAY = 24 * 3600 * 1000;
const MAX_TICKETS_PER_USER = 20;
const TICKET_COOLDOWN_MS = 60 * 1000;

function dayKey(ts) {
  return new Date(ts).toISOString().slice(0, 10);
}

/** Все оплаченные покупки всех игроков в плоском виде. */
function paidPurchases(usersMap) {
  const rows = [];
  for (const u of Object.values(usersMap || {})) {
    for (const p of u?.purchaseHistory || []) {
      if ((p?.status || '') !== 'fulfilled') continue;
      const usd = Number(p.finalPriceUsd ?? p.priceUsd) || 0;
      if (usd <= 0) continue;
      rows.push({ userId: u.id, usd, at: Number(p.at || p.fulfilledAt || p.confirmedAt || 0), productId: p.productId || null });
    }
  }
  return rows;
}

/**
 * Оплаченные, но НЕ ВЫДАННЫЕ заказы (1.9.39).
 *
 * Жалоба: «кошелёк снимает деньги, но не отправляет, и в админ-панели не
 * указывается, сколько купил». Второе — прямое следствие первого: запись в
 * user.purchaseHistory создаётся ТОЛЬКО в момент успешной выдачи и сразу со
 * статусом fulfilled, а paidPurchases его же и фильтрует. Значит заказ,
 * деньги по которому пришли on-chain, но выдача сорвалась, не оставлял в
 * панели денег вообще никакого следа: владелец не видел ни платежа, ни
 * проблемы, и узнавал о ней только от игрока.
 *
 * Считаем такими заказы, по которым ЕСТЬ подпись транзакции (то есть деньги
 * ушли), но статус не fulfilled. Это ровно те случаи, где нужно вмешательство.
 */
function undeliveredOrders(orders, { now = Date.now(), days = 30 } = {}) {
  const since = now - days * DAY;
  const rows = [];
  for (const o of orders || []) {
    if (!o) continue;
    if (o.status === 'fulfilled') continue;
    const paid = !!(o.txSignature || o.transactionSignature);
    // Второй случай, ради которого этот блок и нужен поддержке: игрок
    // утверждает, что заплатил, сервер искал платёж on-chain несколько раз и не
    // нашёл (recoveryStatus = needs_review).
    //
    // 1.9.41: одного needs_review НЕДОСТАТОЧНО. Заказ заводится в момент
    // нажатия «купить», ещё ДО оплаты, а фоновое восстановление перебирает все
    // pending-заказы при каждом открытии магазина. Поэтому игрок, который
    // просто передумал на экране кошелька, через три пустых поиска попадал в
    // ту же красную плашку, что и реальная потеря денег: панель показывала
    // «19 требуют разбора» при нулевых потерях. Спор — только когда игрок сам
    // нажал «проверить платёж» (playerClaimedAt), иначе это брошенная корзина.
    const needsReview = String(o.recoveryStatus || '') === 'needs_review';
    const disputed = needsReview && !!o.playerClaimedAt;
    if (!paid && !disputed) continue;
    const at = Number(o.confirmedAt || o.createdAt || 0);
    if (at && at < since) continue;
    rows.push({
      orderId: o.orderId,
      userId: o.userId || null,
      productId: o.productId || null,
      status: o.status || 'unknown',
      // paid — деньги в казне, товар не доехал (чинится восстановлением).
      // disputed — платежа в казне нет, игрок настаивает (нужен хеш от игрока).
      kind: paid ? 'paid' : 'disputed',
      attempts: Number(o.reconcileAttempts) || 0,
      usd: Number(o.finalPriceUsd ?? o.priceUsd) || 0,
      currency: o.currency || null,
      at,
    });
  }
  rows.sort((a, b) => (b.at || 0) - (a.at || 0));
  return rows;
}

/**
 * Сводка по деньгам: выручка по дням, ARPU/ARPPU, конверсия, повторные покупки,
 * топ товаров. `days` — глубина окна.
 *
 * `orders` (необязательно) — снимок заказов из KV. С ним панель дополнительно
 * показывает ОПЛАЧЕННЫЕ, НО НЕ ВЫДАННЫЕ покупки: без этого блока деньги,
 * которые пришли, но не превратились в товар, нигде не видны.
 */
function buildRevenue(usersMap, { days = 30, now = Date.now(), orders = null } = {}) {
  const players = Object.values(usersMap || {}).filter((u) => u && u.id);
  const purchases = paidPurchases(usersMap);
  const since = now - days * DAY;

  const byDay = new Map();
  for (let i = days - 1; i >= 0; i -= 1) byDay.set(dayKey(now - i * DAY), { date: dayKey(now - i * DAY), usd: 0, count: 0, payers: new Set() });
  for (const p of purchases) {
    if (!p.at || p.at < since) continue;
    const bucket = byDay.get(dayKey(p.at));
    if (!bucket) continue;
    bucket.usd += p.usd;
    bucket.count += 1;
    bucket.payers.add(p.userId);
  }

  const perPayer = new Map();
  for (const p of purchases) {
    const cur = perPayer.get(p.userId) || { usd: 0, count: 0 };
    cur.usd += p.usd;
    cur.count += 1;
    perPayer.set(p.userId, cur);
  }

  const totalUsd = purchases.reduce((s, p) => s + p.usd, 0);
  const payers = perPayer.size;
  const repeatPayers = [...perPayer.values()].filter((v) => v.count > 1).length;

  const byProduct = new Map();
  for (const p of purchases) {
    const key = p.productId || 'неизвестно';
    const cur = byProduct.get(key) || { productId: key, usd: 0, count: 0 };
    cur.usd += p.usd;
    cur.count += 1;
    byProduct.set(key, cur);
  }

  const round2 = (n) => Math.round(n * 100) / 100;
  const undelivered = undeliveredOrders(orders, { now, days });
  // В деньги идут ТОЛЬКО заказы с подтверждённым платежом: спорные — это
  // обращения, а не поступления, и раздувать ими выручку нельзя.
  const undeliveredUsd = undelivered.filter((r) => r.kind === 'paid').reduce((s, r) => s + r.usd, 0);
  return {
    totalUsd: round2(totalUsd),
    // Деньги, которые РЕАЛЬНО пришли: выданное плюс оплаченное без выдачи.
    // totalUsd остаётся «выручкой по выданному», чтобы прежние графики не
    // поехали, а расхождение двух чисел прямо показывает проблему.
    paidTotalUsd: round2(totalUsd + undeliveredUsd),
    undelivered: {
      count: undelivered.length,
      paidCount: undelivered.filter((r) => r.kind === 'paid').length,
      disputedCount: undelivered.filter((r) => r.kind === 'disputed').length,
      usd: round2(undeliveredUsd),
      // Полный userId нужен: по нему поддержка ищет игрока и добивает выдачу.
      orders: undelivered.slice(0, 100).map((r) => ({ ...r, usd: round2(r.usd) })),
    },
    players: players.length,
    payers,
    // Конверсия в платящих и средний чек — ключевые метрики монетизации.
    conversionPct: players.length ? round2((payers / players.length) * 100) : 0,
    arpu: players.length ? round2(totalUsd / players.length) : 0,
    arppu: payers ? round2(totalUsd / payers) : 0,
    repeatPayers,
    repeatSharePct: payers ? round2((repeatPayers / payers) * 100) : 0,
    daily: [...byDay.values()].map((d) => ({ date: d.date, usd: round2(d.usd), count: d.count, payers: d.payers.size })),
    topProducts: [...byProduct.values()].sort((a, b) => b.usd - a.usd).slice(0, 10).map((p) => ({ ...p, usd: round2(p.usd) })),
  };
}

/** Обращение игрока: пишется в его профиль. */
function addTicket(user, { subject, body, now = Date.now() }) {
  if (!user) return { ok: false, error: 'not found' };
  const text = String(body || '').trim().slice(0, 1000);
  if (text.length < 5) return { ok: false, error: 'Опишите проблему подробнее' };
  if (!Array.isArray(user.supportTickets)) user.supportTickets = [];
  const last = user.supportTickets[user.supportTickets.length - 1];
  // Антиспам: не чаще одного обращения в минуту.
  if (last && now - Number(last.at || 0) < TICKET_COOLDOWN_MS) {
    return { ok: false, error: 'Слишком часто — подождите минуту' };
  }
  const ticket = {
    id: `t_${now.toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`,
    subject: String(subject || 'Обращение').trim().slice(0, 80) || 'Обращение',
    body: text,
    at: now,
    status: 'open',
    answeredAt: null,
  };
  user.supportTickets.push(ticket);
  if (user.supportTickets.length > MAX_TICKETS_PER_USER) user.supportTickets.shift();
  return { ok: true, ticket };
}

/** Все обращения всех игроков (свежие сверху) для панели. */
function listTickets(usersMap, { status = '', limit = 200 } = {}) {
  const rows = [];
  for (const u of Object.values(usersMap || {})) {
    for (const t of u?.supportTickets || []) {
      if (status && (t.status || 'open') !== status) continue;
      rows.push({
        ...t,
        userId: u.id,
        userName: displayLordName(u),
        lordLevel: u.lordLevel || 1,
      });
    }
  }
  rows.sort((a, b) => (b.at || 0) - (a.at || 0));
  return { total: rows.length, open: rows.filter((r) => (r.status || 'open') === 'open').length, tickets: rows.slice(0, limit) };
}

/** Пометить обращение отвеченным (ответ уходит игровым письмом отдельно). */
function closeTicket(user, ticketId, now = Date.now()) {
  const ticket = (user?.supportTickets || []).find((t) => t.id === ticketId);
  if (!ticket) return { ok: false, error: 'Обращение не найдено' };
  ticket.status = 'answered';
  ticket.answeredAt = now;
  return { ok: true, ticket };
}

module.exports = {
  buildRevenue, addTicket, listTickets, closeTicket, paidPurchases, undeliveredOrders,
  TICKET_COOLDOWN_MS, MAX_TICKETS_PER_USER,
};
