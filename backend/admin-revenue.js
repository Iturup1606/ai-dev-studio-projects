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
const { dayKey } = require('./utils/date-key');

const DAY = 24 * 3600 * 1000;
const MAX_TICKETS_PER_USER = 20;
const TICKET_COOLDOWN_MS = 60 * 1000;

/**
 * Способ оплаты покупки.
 *
 * По полю `provider` определять НЕЛЬЗЯ: recordFulfilledPurchase писал его
 * жёстко как 'solana' независимо от того, чем платили, поэтому у всех старых
 * записей о Stars там стоит крипто-провайдер. Единственный надёжный признак —
 * валюта: XTR есть только у Telegram Stars.
 */
function emptyMethod() {
  return {
    count: 0, usd: 0, stars: 0, payerSet: new Set(),
    windowCount: 0, windowUsd: 0, windowStars: 0,
  };
}

/** Set платящих наружу не отдаём — панели нужно число. */
function methodOut(m, round2) {
  return {
    count: m.count,
    usd: round2(m.usd),
    stars: m.stars,
    payers: m.payerSet.size,
    windowCount: m.windowCount,
    windowUsd: round2(m.windowUsd),
    windowStars: m.windowStars,
  };
}

function payMethod(row) {
  const cur = String(row?.currency || '').toUpperCase();
  if (cur === 'XTR') return 'stars';
  if (String(row?.provider || '') === 'telegram_stars') return 'stars';
  return 'crypto';
}

/** Все оплаченные покупки всех игроков в плоском виде. */
function paidPurchases(usersMap, orders = null) {
  const rows = [];
  const seenOrderIds = new Set();
  for (const u of Object.values(usersMap || {})) {
    for (const p of u?.purchaseHistory || []) {
      if ((p?.status || '') !== 'fulfilled') continue;
      const usd = Number(p.finalPriceUsd ?? p.priceUsd) || 0;
      const method = payMethod(p);
      // 2.0.20 (жалоба владельца: «положили звёзды, но в панели не видно и
      // неизвестно, кто вложил»). Раньше строка отбрасывалась при нулевой цене
      // в долларах — а у платежей через Telegram доллары хранятся только «для
      // аудита» и у части товаров не проставлены вовсе. Покупка выпадала из
      // отчёта целиком: ни в кассе, ни в списке плательщиков. Деньги при этом
      // списаны, товар выдан — не видно было только администрации.
      //
      // Теперь ноль в долларах отсекает лишь КРИПТУ (там доллар — сама сумма
      // платежа, и нулевая строка означала бы порченую запись). Оплата
      // звёздами живёт по своей валюте и остаётся в отчёте всегда.
      const stars = method === 'stars' ? Math.round(Number(p.paidAmount ?? p.amount) || 0) : 0;
      if (usd <= 0 && !(method === 'stars' && stars > 0)) continue;
      rows.push({
        userId: u.id,
        userName: displayLordName(u),
        usd,
        at: Number(p.at || p.fulfilledAt || p.confirmedAt || 0),
        productId: p.productId || null,
        productName: p.productName || null,
        currency: p.currency || null,
        method,
        // Списанные звёзды. XTR без дробной части, поэтому paidAmount/amount —
        // это целое число Stars, а не «сумма в валюте» как у крипты.
        stars,
      });
      if (p.orderId) seenOrderIds.add(p.orderId);
    }
  }

  /**
   * ДОБОР ИЗ ЗАКАЗОВ (2.0.22).
   *
   * Жалоба владельца: «панель не показывает купленные Stars, хотя игроки
   * покупают». Формально то же, что чинили в 2.0.20, — но тогда вылечили
   * симптом: в панель вывели только заказы, оплаченные и НЕ выданные.
   * Выданные так и остались невидимыми, а их большинство.
   *
   * Корень: recordPermanentPurchase отбраковывал всё, кроме Solana, поэтому
   * запись об успешной оплате звёздами в профиль не попадала вообще (починено
   * там же). Но у покупок, прошедших ДО починки, записи нет и не появится —
   * а деньги получены, и владелец обязан их видеть.
   *
   * Поэтому отчёт больше не опирается на профиль как на единственный источник:
   * заказ в KV — вот где платёж существует на самом деле. Профиль даёт строку,
   * а заказ добирает то, чего в профиле нет. Дублей не будет: заказы, уже
   * учтённые по истории, отсеиваются по orderId.
   */
  for (const o of orders || []) {
    if ((o?.status || '') !== 'fulfilled') continue;
    if (o.orderId && seenOrderIds.has(o.orderId)) continue;
    const method = payMethod(o);
    const usd = Number(o.finalPriceUsd ?? o.priceUsd) || 0;
    const stars = method === 'stars' ? Math.round(Number(o.amount) || 0) : 0;
    if (usd <= 0 && !(method === 'stars' && stars > 0)) continue;
    if (o.orderId) seenOrderIds.add(o.orderId);
    const buyer = usersMap?.[o.userId] || null;
    rows.push({
      userId: o.userId,
      userName: buyer ? displayLordName(buyer) : (o.userId || '—'),
      usd,
      at: Number(o.fulfilledAt || o.confirmedAt || o.createdAt || 0),
      productId: o.productId || null,
      productName: o.productName || null,
      currency: o.currency || null,
      method,
      stars,
      // Признак «строка восстановлена по заказу, в профиле её нет» — по нему
      // видно, у кого история покупок неполна.
      fromOrder: true,
    });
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
/**
 * АУДИТОРИЯ TELEGRAM (2.0.8).
 *
 * Владелец: «надо, чтоб в админ-панели были показаны игроки, которые зашли
 * через телеграм». Метку ставит /api/init при валидной initData (user.tgAuth),
 * поэтому считаем ровно тех, кто реально открывал игру внутри Telegram, а не
 * угадываем по форме userId.
 *
 * Старые профили метки не имеют: человек получит её при следующем входе, и до
 * тех пор попадает в «остальные». Поэтому рядом с числом отдаём и признак
 * «сколько всего игроков» — доля читается честно, без вида полного охвата.
 */
function telegramAudience(usersMap, { now = Date.now(), days = 30, orders = null } = {}) {
  const since = now - days * DAY;
  const week = now - 7 * DAY;
  const players = Object.values(usersMap || {}).filter((u) => u && u.id);
  const spendByUser = new Map();
  for (const p of paidPurchases(usersMap, orders)) {
    const cur = spendByUser.get(p.userId) || { usd: 0, stars: 0, count: 0 };
    cur.usd += p.usd;
    cur.stars += p.stars || 0;
    cur.count += 1;
    spendByUser.set(p.userId, cur);
  }

  const rows = [];
  let newInWindow = 0;
  let activeWeek = 0;
  let payers = 0;
  let usd = 0;
  let stars = 0;
  for (const u of players) {
    const tg = u.tgAuth;
    if (!tg || !tg.id) continue;
    const firstAt = Number(tg.firstAt) || 0;
    const lastAt = Number(tg.lastAt) || 0;
    if (firstAt && firstAt >= since) newInWindow += 1;
    if (lastAt && lastAt >= week) activeWeek += 1;
    const spend = spendByUser.get(u.id);
    if (spend) { payers += 1; usd += spend.usd; stars += spend.stars; }
    rows.push({
      userId: u.id,
      userName: displayLordName(u),
      // Ник в Telegram: по нему владелец узнаёт человека, которого id не назовёт.
      tgUsername: tg.username || null,
      lang: tg.lang || null,
      lordLevel: u.lordLevel ?? u.level ?? 1,
      firstAt: firstAt || null,
      lastAt: lastAt || null,
      usd: Math.round((spend?.usd || 0) * 100) / 100,
      stars: spend?.stars || 0,
      purchases: spend?.count || 0,
    });
  }
  rows.sort((a, b) => (b.lastAt || 0) - (a.lastAt || 0));

  return {
    players: players.length,
    telegram: rows.length,
    sharePct: players.length ? Math.round((rows.length / players.length) * 1000) / 10 : 0,
    newInWindow,
    activeWeek,
    payers,
    usd: Math.round(usd * 100) / 100,
    stars,
    conversionPct: rows.length ? Math.round((payers / rows.length) * 1000) / 10 : 0,
    recent: rows.slice(0, 50),
  };
}

function undeliveredOrders(orders, { now = Date.now(), days = 30 } = {}) {
  const since = now - days * DAY;
  const rows = [];
  for (const o of orders || []) {
    if (!o) continue;
    if (o.status === 'fulfilled') continue;
    // Признак «деньги получены» зависит от способа оплаты: у крипты это подпись
    // транзакции, у Telegram Stars — telegram_payment_charge_id из
    // successful_payment. Без второй половины оплаченный, но не выданный
    // Stars-заказ попадал в «платёж не найден» и выглядел брошенной корзиной,
    // хотя звёзды с игрока уже списаны.
    const paid = !!(o.txSignature || o.transactionSignature
      || o.telegramPaymentChargeId || o.paymentRef);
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
      // Провайдер и списанные звёзды: без них нельзя отделить зависшую оплату
      // Telegram от крипты, а именно эта разница и была не видна.
      provider: o.provider || null,
      // paid — деньги в казне, товар не доехал (чинится восстановлением).
      // disputed — платежа в казне нет, игрок настаивает (нужен хеш от игрока).
      kind: paid ? 'paid' : 'disputed',
      attempts: Number(o.reconcileAttempts) || 0,
      // 2.0.21 (аудит): почему именно выдача не прошла. Код пишется при сбое
      // (BACKPACK_FULL — у игрока нет свободных слотов, STARS_USER_NOT_FOUND —
      // профиль не нашёлся, и т.д.), но в отчёт не попадал: панель показывала
      // «требуют разбора: 5» без единого намёка, что с ними делать.
      errorCode: o.lastReconcileErrorCode || null,
      needsReviewAt: Number(o.needsReviewAt) || 0,
      usd: Number(o.finalPriceUsd ?? o.priceUsd) || 0,
      currency: o.currency || null,
      method: payMethod(o),
      stars: payMethod(o) === 'stars' ? Math.round(Number(o.amount) || 0) : 0,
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
  const purchases = paidPurchases(usersMap, orders);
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

  /**
   * РАЗБИВКА ПО СПОСОБУ ОПЛАТЫ (2.0.8).
   *
   * Владелец: «мы подключили телеграм-ап и оплату за Stars — надо, чтоб в
   * админ-панели было показано». Деньги за Stars в выручку попадали и раньше
   * (у заказа есть priceUsd для аудита), но отличить их было нельзя: сумма
   * одна на всё, а провайдер в истории покупок у ВСЕХ записей стоял 'solana'.
   * Считаем два потока раздельно и отдельно — сумму списанных звёзд, которую
   * доллары не показывают вовсе.
   */
  const byMethod = { stars: emptyMethod(), crypto: emptyMethod() };
  for (const p of purchases) {
    const m = byMethod[p.method] || byMethod.crypto;
    m.count += 1;
    m.usd += p.usd;
    m.stars += p.stars || 0;
    m.payerSet.add(p.userId);
    if (p.at && p.at >= since) {
      m.windowCount += 1;
      m.windowUsd += p.usd;
      m.windowStars += p.stars || 0;
    }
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
    byMethod: {
      stars: methodOut(byMethod.stars, round2),
      crypto: methodOut(byMethod.crypto, round2),
    },
    /**
     * Оплаченные, но НЕ ВЫДАННЫЕ покупки за звёзды (2.0.20).
     *
     * Жалоба владельца: «не отображаются купленные Stars» — при том что в
     * панели рядом висело «5 заказов оплачено, но не выдано». Касса считает
     * только выданное, поэтому живые платежи выглядели нулём: касса ноль,
     * плательщиков ноль, список пуст. Отличить «никто не покупал» от «покупали,
     * но выдача упала» по такому экрану нельзя, а разница между ними —
     * пять человек, у которых списаны звёзды и нет товара.
     */
    starsPending: (undelivered || [])
      .filter((r) => r.kind === 'paid' && String(r.provider || '') === 'telegram_stars')
      .map((r) => ({
        orderId: r.orderId,
        userId: r.userId,
        productId: r.productId,
        stars: r.stars || 0,
        status: r.status,
        // 2.0.21: причина сбоя переносится в список звёздных заказов — иначе
        // добавленный в строки отчёта код до панели не доезжал, и список
        // «оплачено, но не выдано» снова оставался без объяснения.
        errorCode: r.errorCode || null,
        at: r.at || null,
      })),
    // Последние покупки за звёзды: по ним видно, что именно берут в Telegram и
    // кто платит. Полный userId — чтобы поддержка нашла игрока по нему.
    starsRecent: purchases
      .filter((p) => p.method === 'stars')
      .sort((a, b) => (b.at || 0) - (a.at || 0))
      .slice(0, 50)
      .map((p) => ({
        userId: p.userId,
        userName: p.userName,
        productId: p.productId,
        productName: p.productName,
        stars: p.stars,
        usd: round2(p.usd),
        at: p.at || null,
      })),
    telegramAudience: telegramAudience(usersMap, { now, days, orders }),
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
  telegramAudience, payMethod,
  TICKET_COOLDOWN_MS, MAX_TICKETS_PER_USER,
};
