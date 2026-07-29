// Аналитика денег + обращения игроков (1.8.1).
//
// Панель показывала только суммарную выручку — динамики по дням, ARPU/ARPPU,
// конверсии и доли повторных покупок не было, а игроку было некуда написать.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { buildRevenue, addTicket, listTickets, closeTicket, TICKET_COOLDOWN_MS } = require('../admin-revenue');

const DAY = 24 * 3600 * 1000;
const NOW = Date.parse('2026-07-28T12:00:00Z');

const buy = (usd, at, productId = 'crystals_10') => ({ status: 'fulfilled', finalPriceUsd: usd, at, productId });

describe('аналитика денег', () => {
  const users = {
    p1: { id: 'p1', purchaseHistory: [buy(10, NOW - DAY), buy(20, NOW - 2 * DAY)] }, // повторный
    p2: { id: 'p2', purchaseHistory: [buy(30, NOW - DAY, 'pass_gold')] },
    p3: { id: 'p3', purchaseHistory: [] },                                            // не платил
    p4: { id: 'p4', purchaseHistory: [{ status: 'paid', finalPriceUsd: 99, at: NOW }] }, // НЕ выдан
  };
  const r = buildRevenue(users, { days: 30, now: NOW });

  it('считает только реально выданные покупки', () => {
    assert.equal(r.totalUsd, 60, 'оплаченный-но-невыданный заказ в выручку не идёт');
    assert.equal(r.payers, 2);
  });

  it('ARPU и ARPPU считаются от разных знаменателей', () => {
    assert.equal(r.players, 4);
    assert.equal(r.arpu, 15, '60 / 4 игрока');
    assert.equal(r.arppu, 30, '60 / 2 плательщика');
  });

  it('конверсия в платящих — в процентах', () => {
    assert.equal(r.conversionPct, 50, '2 из 4');
  });

  it('повторные покупки видны отдельно', () => {
    assert.equal(r.repeatPayers, 1, 'только p1 покупал дважды');
    assert.equal(r.repeatSharePct, 50);
  });

  it('разбивка по дням покрывает всё окно и суммируется верно', () => {
    assert.equal(r.daily.length, 30, 'дни без покупок тоже присутствуют — иначе график рвётся');
    const sum = r.daily.reduce((s, d) => s + d.usd, 0);
    assert.equal(Math.round(sum), 60);
    const yesterday = r.daily.find((d) => d.date === new Date(NOW - DAY).toISOString().slice(0, 10));
    assert.equal(yesterday.usd, 40, '10 + 30 за вчера');
    assert.equal(yesterday.payers, 2, 'уникальные плательщики за день');
  });

  it('топ товаров отсортирован по выручке', () => {
    assert.equal(r.topProducts[0].productId, 'crystals_10');
    assert.equal(r.topProducts[0].usd, 30);
  });

  it('пустая база не делит на ноль', () => {
    const empty = buildRevenue({}, { days: 7, now: NOW });
    assert.equal(empty.arpu, 0);
    assert.equal(empty.arppu, 0);
    assert.equal(empty.conversionPct, 0);
  });
});

describe('обращения игроков', () => {
  it('создаёт обращение и хранит его в профиле', () => {
    const user = { id: 'u1', firstName: 'Токарь' };
    const res = addTicket(user, { subject: 'Пропали алмазы', body: 'Купил пак, ничего не пришло', now: NOW });
    assert.equal(res.ok, true);
    assert.equal(user.supportTickets.length, 1);
    assert.equal(user.supportTickets[0].status, 'open');
  });

  it('слишком короткое сообщение отклоняется', () => {
    const user = { id: 'u2' };
    assert.equal(addTicket(user, { body: 'ау', now: NOW }).ok, false);
  });

  it('антиспам: не чаще одного обращения в минуту', () => {
    const user = { id: 'u3' };
    assert.equal(addTicket(user, { body: 'первое обращение', now: NOW }).ok, true);
    assert.equal(addTicket(user, { body: 'второе обращение', now: NOW + 1000 }).ok, false);
    assert.equal(addTicket(user, { body: 'третье обращение', now: NOW + TICKET_COOLDOWN_MS + 1 }).ok, true);
  });

  it('список для панели: свежие сверху, с именем и счётчиком открытых', () => {
    const users = {
      a: { id: 'a', firstName: 'Первый', supportTickets: [{ id: 't1', body: 'x', at: NOW - 1000, status: 'open' }] },
      b: { id: 'b', firstName: 'Второй', supportTickets: [{ id: 't2', body: 'y', at: NOW, status: 'answered' }] },
    };
    const list = listTickets(users);
    assert.equal(list.total, 2);
    assert.equal(list.open, 1, 'отвеченные не считаются открытыми');
    assert.equal(list.tickets[0].id, 't2', 'свежее — первым');
    assert.equal(list.tickets[0].userName, 'Второй', 'имя игрока подставлено');
  });

  it('фильтр по статусу', () => {
    const users = {
      a: { id: 'a', supportTickets: [{ id: 't1', at: NOW, status: 'open' }, { id: 't2', at: NOW, status: 'answered' }] },
    };
    assert.equal(listTickets(users, { status: 'open' }).total, 1);
  });

  it('пометка «отвечено» проставляет время', () => {
    const user = { id: 'u4', supportTickets: [{ id: 't9', at: NOW, status: 'open' }] };
    const res = closeTicket(user, 't9', NOW + 5000);
    assert.equal(res.ok, true);
    assert.equal(user.supportTickets[0].status, 'answered');
    assert.equal(user.supportTickets[0].answeredAt, NOW + 5000);
  });

  it('несуществующее обращение — понятная ошибка', () => {
    assert.equal(closeTicket({ id: 'u5', supportTickets: [] }, 'нет').ok, false);
  });
});
