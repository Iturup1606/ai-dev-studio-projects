const test = require('node:test');
const assert = require('node:assert');

const { listPvpOpponents, previewPvpOpponent } = require('../pvp-season');

const hero = (n) => ({ name: `Герой ${n}`, templateId: `t${n}`, level: 10, stars: 3 });

function makeUsers() {
  return {
    me: { id: 'me', firstName: 'Я', arenaRating: 1000, seasonPoints: 200, heroes: [hero(1), hero(2), hero(3)] },
    peer: { id: 'peer', firstName: 'Ровня', arenaRating: 1020, seasonPoints: 210, heroes: [hero(4)] },
    top: { id: 'top', firstName: 'Топ', arenaRating: 1800, seasonPoints: 900, heroes: [hero(5)] },
    weak: { id: 'weak', firstName: 'Слабый', arenaRating: 820, seasonPoints: 10, heroes: [hero(6)] },
    empty: { id: 'empty', firstName: 'Без героев', arenaRating: 1000, heroes: [] },
  };
}

// Сила задаётся тестом напрямую, чтобы не тащить весь расчёт статов.
const POWER = { me: 1000, peer: 1100, top: 5000, weak: 300, empty: 0 };
const powerFn = (u) => POWER[u.id] ?? 0;

test('pvp-список: отсортирован по рейтингу и не содержит самого игрока и безгеройных', () => {
  const { opponents, myRating, myPower } = listPvpOpponents('me', makeUsers(), powerFn);
  assert.equal(myRating, 1000);
  assert.equal(myPower, 1000);
  const ids = opponents.map((o) => o.opponentId);
  assert.deepEqual(ids, ['top', 'peer', 'weak']);
  assert.ok(!ids.includes('me'));
  assert.ok(!ids.includes('empty'));
});

test('pvp-список: показывает силу, лигу и счёт, бить вверх можно', () => {
  const { opponents } = listPvpOpponents('me', makeUsers(), powerFn);
  const top = opponents.find((o) => o.opponentId === 'top');
  assert.equal(top.power, 5000);
  assert.equal(top.canAttack, true, 'сильного бить не запрещаем');
  assert.ok(top.tier, 'лига проставлена');
  assert.equal(typeof top.wins, 'number');
  assert.equal(top.heroes.length, 1);
});

test('pvp-список: атаковать можно ЛЮБОГО из списка (10 выше + 10 ниже), без блока по силе', () => {
  const { opponents } = listPvpOpponents('me', makeUsers(), powerFn);
  const weak = opponents.find((o) => o.opponentId === 'weak');
  assert.equal(weak.canAttack, true);
  assert.ok(!weak.blockedReason);
});

test('pvp-превью: выдаёт цель для разрешённого соперника', () => {
  const preview = previewPvpOpponent('me', 'peer', makeUsers(), powerFn);
  assert.ok(preview);
  assert.equal(preview.opponentId, 'peer');
  assert.equal(preview.power, 1100);
  assert.equal(preview.handpicked, true);
  assert.equal(preview.matchQuality, 'fair');
});

test('pvp-превью: слабого теперь можно, но себе/без героев/несуществующему — отказ', () => {
  const users = makeUsers();
  assert.ok(previewPvpOpponent('me', 'weak', users, powerFn), 'слабого бить можно (блок убран)');
  assert.equal(previewPvpOpponent('me', 'me', users, powerFn), null);
  assert.equal(previewPvpOpponent('me', 'empty', users, powerFn), null);
  assert.equal(previewPvpOpponent('me', 'нет-такого', users, powerFn), null);
});
